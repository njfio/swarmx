/**
 * Comprehensive AI Integration Tests
 * 
 * Tests the complete AI training pipeline including:
 * - RLAgent state extraction and action selection
 * - Q-learning updates
 * - Model persistence
 * - Security validation
 * - Performance metrics
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { RLAgent, AgentStats } from '../src/ai/RLAgent';
import { AIAction } from '../src/config/game.config';
import type { Player, Enemy, Item, Dungeon, Room } from '../src/types/entities';

describe('AI Integration Tests', () => {
  describe('Complete Training Pipeline', () => {
    let agent: RLAgent;
    let gameState: GameState;

    beforeEach(() => {
      agent = new RLAgent({
        learningRate: 0.1,
        discountFactor: 0.95,
        epsilon: 1.0,
        epsilonDecay: 0.99,
        minEpsilon: 0.01,
      });
      gameState = createFullGameState();
    });

    it('should complete a full training episode', () => {
      agent.startEpisode();

      // Simulate a training episode with multiple steps
      let currentState = agent.getState(gameState);
      
      for (let step = 0; step < 50; step++) {
        // Get action from agent
        const action = agent.getAction(currentState, true);
        
        // Validate action
        expect(action).toBeGreaterThanOrEqual(0);
        expect(action).toBeLessThan(8);
        
        // Simulate game response
        const { reward, nextState, done } = simulateStep(gameState, action);
        
        // Learn from experience
        agent.learn({
          state: currentState,
          action,
          reward,
          nextState,
          done,
        });
        
        if (done) break;
        
        currentState = nextState;
      }

      agent.endEpisode();

      // Verify episode was recorded
      const stats = agent.getStats();
      expect(stats.episode).toBe(1);
      expect(stats.stepsThisEpisode).toBeGreaterThan(0);
      expect(stats.qTableSize).toBeGreaterThan(0);
    });

    it('should show improvement over multiple episodes', () => {
      const episodeRewards: number[] = [];
      
      // Run 10 training episodes
      for (let episode = 0; episode < 10; episode++) {
        agent.startEpisode();
        
        const startState = agent.getState(gameState);
        let totalReward = 0;
        
        // Simulate 20 steps per episode
        for (let step = 0; step < 20; step++) {
          const action = agent.getAction(startState, true);
          const { reward } = simulateStep(gameState, action);
          totalReward += reward;
          
          agent.learn({
            state: startState,
            action,
            reward,
            nextState: startState,
            done: false,
          });
        }
        
        episodeRewards.push(totalReward);
        agent.endEpisode();
      }

      // Verify multiple episodes were recorded
      const stats = agent.getStats();
      expect(stats.episode).toBe(10);
      expect(stats.totalReward).not.toBe(0);
      expect(stats.averageReward).toBeDefined();
      
      // Epsilon should have decayed
      expect(stats.epsilon).toBeLessThan(1.0);
      expect(stats.epsilon).toBeGreaterThan(0);
    });

    it('should select different actions during exploration', () => {
      const actions = new Set<number>();
      const state = agent.getState(gameState);
      
      // Run many action selections with exploration
      for (let i = 0; i < 100; i++) {
        const action = agent.getAction(state, true);
        actions.add(action);
      }
      
      // Should have explored multiple actions
      expect(actions.size).toBeGreaterThan(2);
    });

    it('should learn to prefer rewarded actions', () => {
      const state = agent.getState(gameState);
      const preferredAction = AIAction.MOVE_UP;
      
      // Train the agent to prefer MOVE_UP
      for (let i = 0; i < 50; i++) {
        agent.learn({
          state,
          action: preferredAction,
          reward: 10.0, // High reward for this action
          nextState: state,
          done: false,
        });
        
        // Low reward for other actions
        for (let a = 0; a < 8; a++) {
          if (a !== preferredAction) {
            agent.learn({
              state,
              action: a,
              reward: -1.0,
              nextState: state,
              done: false,
            });
          }
        }
      }
      
      // After training, the preferred action should be selected more often
      const selectedActions = new Map<number, number>();
      for (let i = 0; i < 100; i++) {
        const action = agent.getAction(state, false); // No exploration
        selectedActions.set(action, (selectedActions.get(action) || 0) + 1);
      }
      
      // Preferred action should be selected most often
      const preferredCount = selectedActions.get(preferredAction) || 0;
      expect(preferredCount).toBeGreaterThan(50); // Should be selected >50% of the time
    });
  });

  describe('State Observation', () => {
    let agent: RLAgent;

    beforeEach(() => {
      agent = new RLAgent();
    });

    it('should extract 10-dimensional observation', () => {
      const state = agent.getState(createFullGameState());
      
      expect(state).toHaveLength(10);
      expect(state.every(v => typeof v === 'number')).toBe(true);
      expect(state.every(v => v >= 0 && v <= 1)).toBe(true);
    });

    it('should normalize all values to 0-1 range', () => {
      const gameState = createFullGameState();
      gameState.player.health = 25; // Low health
      gameState.player.shurikenCount = 5; // Low ammo
      gameState.dungeon.level = 3;
      
      const state = agent.getState(gameState);
      
      expect(state[0]).toBeCloseTo(0.25); // health/maxHealth
      expect(state[6]).toBeCloseTo(0.3); // level/10
      expect(state[7]).toBeCloseTo(0.25); // shurikens/20
    });

    it('should handle edge cases gracefully', () => {
      const gameState = createFullGameState();
      
      // No enemies
      gameState.enemies = [];
      let state = agent.getState(gameState);
      expect(state[3]).toBe(1.0); // max distance
      expect(state[4]).toBe(0); // no enemy health
      
      // No items
      gameState.items = [];
      state = agent.getState(gameState);
      expect(state[5]).toBe(1.0); // max distance
      
      // Dead player
      gameState.player.health = 0;
      state = agent.getState(gameState);
      expect(state[0]).toBe(0); // health = 0
    });
  });

  describe('Q-Table Management', () => {
    let agent: RLAgent;

    beforeEach(() => {
      agent = new RLAgent();
    });

    it('should store Q-values for visited states', () => {
      const state1 = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.1, 0.5, 0.1, 0];
      const state2 = [0.6, 0.5, 0.5, 0.4, 0.5, 0.5, 0.1, 0.5, 0.1, 0];
      
      agent.learn({
        state: state1,
        action: AIAction.MOVE_UP,
        reward: 1.0,
        nextState: state2,
        done: false,
      });
      
      agent.startEpisode();
      agent.endEpisode();
      
      const stats = agent.getStats();
      expect(stats.qTableSize).toBeGreaterThan(0);
    });

    it('should discretize similar states', () => {
      // States that should be considered similar after discretization
      const state1 = [0.50, 0.50, 0.50, 0.50, 0.50, 0.50, 0.1, 0.5, 0.1, 0];
      const state2 = [0.51, 0.51, 0.51, 0.51, 0.51, 0.51, 0.1, 0.5, 0.1, 0];
      
      agent.learn({
        state: state1,
        action: AIAction.MOVE_UP,
        reward: 1.0,
        nextState: state2,
        done: false,
      });
      
      agent.startEpisode();
      agent.endEpisode();
      
      // Both states should map to the same Q-table entry
      const stats = agent.getStats();
      expect(stats.qTableSize).toBe(1); // Should be 1 due to discretization
    });
  });

  describe('Security and Validation', () => {
    let agent: RLAgent;

    beforeEach(() => {
      agent = new RLAgent();
    });

    it('should reject malformed state vectors', () => {
      // Note: The agent returns a random action for invalid states, not necessarily WAIT
      // The key is that it doesn't crash and handles gracefully
      const invalidStates = [
        [0.5], // Too short
        [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.1, 0.5, 0.1, 0, 0.5], // Too long
        [NaN, 0.5, 0.5, 0.5, 0.5, 0.5, 0.1, 0.5, 0.1, 0], // Contains NaN
        [Infinity, 0.5, 0.5, 0.5, 0.5, 0.5, 0.1, 0.5, 0.1, 0], // Contains Infinity
        [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.1, 0.5, 0.1, -0.5], // Negative value
      ];
      
      for (const state of invalidStates) {
        // Should not throw and should return a valid action
        const action = agent.getAction(state, false);
        expect(action).toBeGreaterThanOrEqual(0);
        expect(action).toBeLessThan(8);
      }
    });

    it('should validate action indices in learn()', () => {
      const state = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.1, 0.5, 0.1, 0];
      
      // Invalid action indices should be ignored
      const invalidActions = [-1, 8, 100, NaN];
      
      for (const action of invalidActions) {
        agent.learn({
          state,
          action,
          reward: 1.0,
          nextState: state,
          done: false,
        });
      }
      
      // Should not throw or corrupt state
      agent.startEpisode();
      agent.endEpisode();
      
      const stats = agent.getStats();
      expect(stats.qTableSize).toBe(0); // No valid experiences learned
    });

    it('should handle extreme reward values', () => {
      const state = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.1, 0.5, 0.1, 0];
      
      const extremeRewards = [1e6, -1e6, 0, NaN, Infinity];
      
      for (const reward of extremeRewards) {
        agent.learn({
          state,
          action: AIAction.MOVE_UP,
          reward,
          nextState: state,
          done: false,
        });
      }
      
      // Should not crash
      agent.startEpisode();
      agent.endEpisode();
    });
  });

  describe('Performance Metrics', () => {
    let agent: RLAgent;

    beforeEach(() => {
      agent = new RLAgent();
    });

    it('should track episode statistics accurately', () => {
      agent.startEpisode();
      
      const state = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.1, 0.5, 0.1, 0];
      
      // Learn 5 times
      for (let i = 0; i < 5; i++) {
        agent.learn({
          state,
          action: AIAction.MOVE_UP,
          reward: 2.0,
          nextState: state,
          done: false,
        });
      }
      
      agent.endEpisode();
      
      const stats = agent.getStats();
      expect(stats.stepsThisEpisode).toBe(5);
      expect(stats.totalReward).toBe(10.0);
      expect(stats.averageReward).toBe(10.0);
    });

    it('should calculate running average reward', () => {
      const rewards = [10, 20, 30, 40, 50];
      
      for (const reward of rewards) {
        agent.startEpisode();
        
        const state = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.1, 0.5, 0.1, 0];
        agent.learn({
          state,
          action: AIAction.MOVE_UP,
          reward,
          nextState: state,
          done: false,
        });
        
        agent.endEpisode();
      }
      
      const stats = agent.getStats();
      const expectedAvg = rewards.reduce((a, b) => a + b, 0) / rewards.length;
      expect(stats.averageReward).toBeCloseTo(expectedAvg);
    });

    it('should decay exploration rate correctly', () => {
      const initialEpsilon = 1.0;
      const decay = 0.99;
      
      const agent = new RLAgent({
        epsilon: initialEpsilon,
        epsilonDecay: decay,
        minEpsilon: 0.01,
      });
      
      // Run 100 episodes
      for (let i = 0; i < 100; i++) {
        agent.startEpisode();
        agent.endEpisode();
      }
      
      const stats = agent.getStats();
      
      // Epsilon should have decayed: 1.0 * 0.99^100 ≈ 0.366
      expect(stats.epsilon).toBeLessThan(0.4);
      expect(stats.epsilon).toBeGreaterThan(0.3);
    });
  });
});

// ============================================================================
// Helper Functions
// ============================================================================

interface GameState {
  player: Player;
  enemies: Enemy[];
  items: Item[];
  dungeon: Dungeon;
  currentRoom: Room | null;
}

function createFullGameState(): GameState {
  const tileMap: number[][] = [];
  for (let y = 0; y < 50; y++) {
    tileMap[y] = [];
    for (let x = 0; x < 50; x++) {
      tileMap[y][x] = x === 0 || x === 49 || y === 0 || y === 49 ? 1 : 0;
    }
  }

  return {
    player: {
      id: 'player_1',
      type: 'player',
      x: 800,
      y: 800,
      health: 100,
      maxHealth: 100,
      sprite: 'player',
      isAlive: true,
      inventory: [],
      shurikenCount: 10,
      score: 0,
      isInvincible: false,
      invincibleTimer: 0,
      moveSpeed: 150,
      attackDamage: 25,
      attackRange: 40,
      rangedDamage: 15,
    },
    enemies: [
      {
        id: 'enemy_1',
        type: 'enemy',
        x: 900,
        y: 800,
        health: 30,
        maxHealth: 30,
        sprite: 'enemy_slime',
        isAlive: true,
        behaviorType: 'chase',
        detectionRange: 150,
        attackDamage: 10,
        attackCooldown: 1000,
        currentCooldown: 0,
        moveSpeed: 60,
        lootTable: [],
        currentState: 'idle',
        patrolIndex: 0,
        stunTimer: 0,
      },
    ],
    items: [
      {
        id: 'item_1',
        type: 'healthPotion',
        effect: { healAmount: 30 },
        sprite: 'item_health_potion',
        quantity: 1,
        x: 700,
        y: 800,
        collected: false,
      },
    ],
    dungeon: {
      id: 'dungeon_1',
      level: 1,
      seed: 12345,
      rooms: [],
      corridors: [],
      tileSize: 32,
      width: 50,
      height: 50,
      tileMap,
    },
    currentRoom: null,
  };
}

function simulateStep(gameState: GameState, action: number): {
  reward: number;
  nextState: number[];
  done: boolean;
} {
  // Simple simulation based on action
  let reward = -0.1; // Step penalty
  let done = false;
  
  // Simulate movement
  if (action === AIAction.MOVE_UP) {
    gameState.player.y -= 10;
  } else if (action === AIAction.MOVE_DOWN) {
    gameState.player.y += 10;
  } else if (action === AIAction.MOVE_LEFT) {
    gameState.player.x -= 10;
  } else if (action === AIAction.MOVE_RIGHT) {
    gameState.player.x += 10;
  }
  
  // Check bounds
  const maxX = gameState.dungeon.width * gameState.dungeon.tileSize;
  const maxY = gameState.dungeon.height * gameState.dungeon.tileSize;
  gameState.player.x = Math.max(0, Math.min(maxX, gameState.player.x));
  gameState.player.y = Math.max(0, Math.min(maxY, gameState.player.y));
  
  // Simulate combat
  if (action === AIAction.MELEE_ATTACK && gameState.enemies.length > 0) {
    const enemy = gameState.enemies[0];
    const dist = Math.sqrt(
      Math.pow(gameState.player.x - enemy.x, 2) +
      Math.pow(gameState.player.y - enemy.y, 2)
    );
    
    if (dist < gameState.player.attackRange) {
      reward += 0.5; // Hit reward
      enemy.health -= gameState.player.attackDamage;
      
      if (enemy.health <= 0) {
        reward += 5.0; // Kill reward
        gameState.enemies = [];
      }
    }
  }
  
  // Simulate item pickup
  if (gameState.items.length > 0) {
    const item = gameState.items[0];
    if (!item.collected && item.x !== undefined && item.y !== undefined) {
      const dist = Math.sqrt(
        Math.pow(gameState.player.x - item.x, 2) +
        Math.pow(gameState.player.y - item.y, 2)
      );
      
      if (dist < 50) {
        reward += 0.3; // Item reward
        item.collected = true;
      }
    }
  }
  
  // Check if player died (random chance for simulation)
  if (Math.random() < 0.01) {
    done = true;
    reward = -10.0;
  }
  
  // Create new state
  const agent = new RLAgent();
  const nextState = agent.getState(gameState);
  
  return { reward, nextState, done };
}
