/**
 * DQN Agent Tests
 * 
 * Tests for the Deep Q-Network reinforcement learning agent.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DQNAgent, ACTION_SPACE, createDQNAgent } from '../DQNAgent';
import { RewardSystem } from '../RewardSystem';
import { StateEncoder } from '../StateEncoder';
import type { GameState } from '../StateEncoder';
import type { GameEvents } from '../../../config/ai.config';

// Mock TensorFlow.js
vi.mock('@tensorflow/tfjs', () => ({
  tidy: vi.fn((fn) => fn()),
  tensor2d: vi.fn((data) => ({
    dataSync: () => new Float32Array(data.flat()),
    arraySync: () => data,
    dispose: vi.fn(),
  })),
  sequential: vi.fn(() => ({
    add: vi.fn(),
    compile: vi.fn(),
    predict: vi.fn(() => ({
      dataSync: () => new Float32Array([0.5, 0.3, 0.2, 0.1, 0.4, 0.6, 0.2, 0.1, 0.3, 0.5, 0.1, 0.2, 0.3, 0.4]),
      arraySync: () => [[0.5, 0.3, 0.2, 0.1, 0.4, 0.6, 0.2, 0.1, 0.3, 0.5, 0.1, 0.2, 0.3, 0.4]],
    })),
    fit: vi.fn(() => Promise.resolve({ history: { loss: [0.1] } })),
    getWeights: vi.fn(() => []),
    setWeights: vi.fn(),
    dispose: vi.fn(),
  })),
  layers: {
    dense: vi.fn(() => ({})),
  },
  train: {
    adam: vi.fn(() => ({
      dispose: vi.fn(),
    })),
  },
  memory: vi.fn(() => ({
    numTensors: 10,
    numBytes: 1000,
  })),
}));

describe('DQNAgent', () => {
  let agent: DQNAgent;
  
  beforeEach(() => {
    agent = createDQNAgent({
      hiddenLayers: [32, 16],
      learningRate: 0.001,
      batchSize: 4,
      memorySize: 100,
      explorationRate: 0.5,
    });
  });
  
  describe('Initialization', () => {
    it('should create an agent with default config', () => {
      const defaultAgent = createDQNAgent();
      expect(defaultAgent).toBeDefined();
      expect(defaultAgent.getEpisode()).toBe(0);
      expect(defaultAgent.getExplorationRate()).toBeGreaterThan(0);
    });
    
    it('should create an agent with custom config', () => {
      const customAgent = createDQNAgent({
        explorationRate: 0.8,
        batchSize: 32,
      });
      expect(customAgent.getExplorationRate()).toBe(0.8);
    });
  });
  
  describe('Action Selection', () => {
    it('should return valid action index', () => {
      const gameState = createMockGameState();
      const action = agent.selectAction(gameState);
      
      expect(action).toBeGreaterThanOrEqual(0);
      expect(action).toBeLessThan(ACTION_SPACE.length);
    });
    
    it('should return action object for given index', () => {
      const action = agent.getAction(0);
      
      expect(action).toHaveProperty('moveX');
      expect(action).toHaveProperty('moveY');
      expect(action).toHaveProperty('jump');
      expect(action).toHaveProperty('attack');
      expect(action).toHaveProperty('special');
    });
    
    it('should explore with given probability', () => {
      agent.setExplorationRate(1.0); // Always explore
      const gameState = createMockGameState();
      
      const actions = new Set<number>();
      for (let i = 0; i < 100; i++) {
        actions.add(agent.selectAction(gameState));
      }
      
      // With 100% exploration, should see multiple different actions
      expect(actions.size).toBeGreaterThan(1);
    });
  });
  
  describe('Experience Storage', () => {
    it('should store experience in replay buffer', () => {
      const state = createMockGameState();
      const nextState = createMockGameState();
      
      agent.remember(state, 0, 10, nextState, false);
      
      expect(agent.getMemorySize()).toBe(1);
    });
    
    it('should store multiple experiences', () => {
      const state = createMockGameState();
      
      for (let i = 0; i < 10; i++) {
        const nextState = createMockGameState();
        agent.remember(state, i % ACTION_SPACE.length, 1, nextState, false);
      }
      
      expect(agent.getMemorySize()).toBe(10);
    });
  });
  
  describe('Episode Management', () => {
    it('should track episode state', () => {
      agent.startEpisode();
      expect(agent.getEpisode()).toBe(0);
      
      agent.endEpisode(true, 1000);
      expect(agent.getEpisode()).toBe(1);
    });
    
    it('should decay exploration rate after episode', () => {
      const initialRate = agent.getExplorationRate();
      agent.startEpisode();
      agent.endEpisode(true, 1000);
      
      expect(agent.getExplorationRate()).toBeLessThan(initialRate);
    });
    
    it('should track metrics', () => {
      agent.startEpisode();
      
      const state = createMockGameState();
      agent.remember(state, 0, 100, state, false);
      
      agent.endEpisode(true, 500);
      
      const metrics = agent.getMetrics();
      expect(metrics.episode).toBe(1);
      expect(metrics.totalReward).toBeGreaterThan(0);
    });
  });
  
  describe('Callbacks', () => {
    it('should call onEpisodeEnd callback', () => {
      const callback = vi.fn();
      agent.setOnEpisodeEnd(callback);
      
      agent.startEpisode();
      agent.endEpisode(true, 1000);
      
      expect(callback).toHaveBeenCalled();
      expect(callback.mock.calls[0][0]).toHaveProperty('episode');
      expect(callback.mock.calls[0][0]).toHaveProperty('totalReward');
    });
    
    it('should call onMetricsUpdate callback', () => {
      const callback = vi.fn();
      agent.setOnMetricsUpdate(callback);
      
      agent.startEpisode();
      agent.endEpisode(true, 1000);
      
      expect(callback).toHaveBeenCalled();
    });
  });
  
  describe('Model Persistence', () => {
    it('should save model', async () => {
      agent.startEpisode();
      agent.endEpisode(true, 1000);
      
      const saved = await agent.saveModel();
      expect(saved).toBe(true);
    });
    
    it('should load model', async () => {
      // First save
      agent.startEpisode();
      agent.setEpisode(10);
      agent.endEpisode(true, 1000);
      await agent.saveModel();
      
      // Create new agent and load
      const newAgent = createDQNAgent();
      const loaded = await newAgent.loadModel();
      
      // Note: Due to mocking, weights won't actually be restored
      // but we can test the function runs without error
      expect(typeof loaded).toBe('boolean');
    });
  });
  
  describe('Reset', () => {
    it('should reset agent to initial state', () => {
      agent.startEpisode();
      agent.setEpisode(50);
      agent.setExplorationRate(0.1);
      agent.endEpisode(true, 1000);
      
      agent.reset();
      
      expect(agent.getEpisode()).toBe(0);
      expect(agent.getExplorationRate()).toBeGreaterThan(0.1);
      expect(agent.getMemorySize()).toBe(0);
    });
  });
  
  describe('Configuration', () => {
    it('should update configuration', () => {
      agent.updateConfig({ batchSize: 128 });
      
      const config = agent.getConfig();
      expect(config.batchSize).toBe(128);
    });
    
    it('should get configuration', () => {
      const config = agent.getConfig();
      
      expect(config).toHaveProperty('hiddenLayers');
      expect(config).toHaveProperty('learningRate');
      expect(config).toHaveProperty('batchSize');
    });
  });
  
  describe('Performance', () => {
    it('should track inference time', () => {
      const gameState = createMockGameState();
      
      for (let i = 0; i < 10; i++) {
        agent.selectAction(gameState);
      }
      
      const avgTime = agent.getAverageInferenceTime();
      expect(avgTime).toBeGreaterThanOrEqual(0);
    });
  });
});

describe('RewardSystem', () => {
  let rewardSystem: RewardSystem;
  
  beforeEach(() => {
    rewardSystem = new RewardSystem();
  });
  
  it('should calculate reward for enemy kill', () => {
    const previousState = createMockGameState();
    const currentState = createMockGameState();
    const events: GameEvents = { enemyKilled: true };
    
    const { reward, breakdown } = rewardSystem.calculateReward(
      previousState,
      currentState,
      events
    );
    
    expect(reward).toBeGreaterThan(0);
    expect(breakdown.components.some(c => c.name === 'enemy_kill')).toBe(true);
  });
  
  it('should calculate penalty for damage taken', () => {
    const previousState = createMockGameState();
    const currentState = createMockGameState();
    const events: GameEvents = { damageTaken: 20 };
    
    const { reward, breakdown } = rewardSystem.calculateReward(
      previousState,
      currentState,
      events
    );
    
    expect(breakdown.components.some(c => c.name === 'damage_taken')).toBe(true);
  });
  
  it('should calculate penalty for death', () => {
    const previousState = createMockGameState();
    const currentState = createMockGameState();
    const events: GameEvents = { playerDied: true };
    
    const { reward } = rewardSystem.calculateReward(
      previousState,
      currentState,
      events
    );
    
    expect(reward).toBeLessThan(0);
  });
  
  it('should reward exploration', () => {
    const previousState = createMockGameState();
    
    // First position
    const state1 = createMockGameState({ playerX: 100, playerY: 100 });
    rewardSystem.calculateReward(previousState, state1, {});
    
    // New position (should get exploration bonus)
    const state2 = createMockGameState({ playerX: 200, playerY: 200 });
    const { breakdown } = rewardSystem.calculateReward(state1, state2, {});
    
    expect(breakdown.components.some(c => c.name === 'exploration')).toBe(true);
  });
  
  it('should reset state', () => {
    const state = createMockGameState();
    rewardSystem.calculateReward(state, state, { enemyKilled: true });
    
    rewardSystem.reset();
    
    expect(rewardSystem.getExploredPositions()).toBe(0);
    expect(rewardSystem.getLastBreakdown()).toBeNull();
  });
  
  it('should format breakdown', () => {
    const breakdown = {
      total: 100,
      components: [
        { name: 'enemy_kill', value: 100, description: 'Killed enemy' },
        { name: 'survival', value: 0.1, description: 'Survived' },
      ],
    };
    
    const formatted = RewardSystem.formatBreakdown(breakdown);
    
    expect(formatted).toContain('Total Reward: 100.00');
    expect(formatted).toContain('enemy_kill');
  });
});

describe('ACTION_SPACE', () => {
  it('should have all required actions', () => {
    expect(ACTION_SPACE.length).toBeGreaterThan(0);
    
    // Check for key actions
    const hasIdle = ACTION_SPACE.some(a => a.moveX === 0 && a.moveY === 0 && !a.jump && !a.attack);
    const hasAttack = ACTION_SPACE.some(a => a.attack);
    const hasJump = ACTION_SPACE.some(a => a.jump);
    const hasSpecial = ACTION_SPACE.some(a => a.special);
    
    expect(hasIdle).toBe(true);
    expect(hasAttack).toBe(true);
    expect(hasJump).toBe(true);
    expect(hasSpecial).toBe(true);
  });
  
  it('should have valid action properties', () => {
    for (const action of ACTION_SPACE) {
      expect([-1, 0, 1]).toContain(action.moveX);
      expect([-1, 0, 1]).toContain(action.moveY);
      expect(typeof action.jump).toBe('boolean');
      expect(typeof action.attack).toBe('boolean');
      expect(typeof action.special).toBe('boolean');
    }
  });
});

// ============ Helper Functions ============

function createMockGameState(overrides: Partial<GameState> = {}): GameState {
  return {
    playerX: 400,
    playerY: 300,
    playerVelX: 0,
    playerVelY: 0,
    playerHealth: 100,
    playerMaxHealth: 100,
    isGrounded: true,
    isWallSliding: false,
    isAttacking: false,
    facingDirection: 1,
    nearestEnemyX: 500,
    nearestEnemyY: 300,
    nearestEnemyHealth: 50,
    nearestItemX: 600,
    nearestItemY: 300,
    roomCleared: false,
    currentCombo: 0,
    shurikenCooldown: 0,
    dodgeCooldown: 0,
    ...overrides,
  };
}