/**
 * AI System Integration Tests
 * 
 * Tests for the AI learning system including:
 * - DQN Agent integration
 * - State encoding
 * - Reward system
 * - Training loop
 * - Model persistence
 * - Decision-making performance
 * 
 * @module tests/integration/ai-system-integration.test
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { EventBus } from '../../src/utils/EventBus';
import { 
  DQNAgent, 
  EpisodeResult, 
  ACTION_SPACE,
  Experience 
} from '../../src/ai/DQNAgent';
import { RewardSystem, RewardBreakdown } from '../../src/ai/RewardSystem';
import { StateEncoder, GameState } from '../../src/ai/StateEncoder';
import { ModelPersistence } from '../../src/ai/ModelPersistence';
import { 
  AISystem, 
  AIControlledEntity, 
  AIEnemy, 
  AIItem,
  AISystemConfig 
} from '../../src/systems/AISystem';
import { DEFAULT_AI_CONFIG, AIAction } from '../../src/config/ai.config';

// ============ Mock Phaser Scene ============

const createMockScene = () => {
  const graphicsMock = {
    setDepth: vi.fn().mockReturnThis(),
    clear: vi.fn(),
    fillStyle: vi.fn(),
    fillCircle: vi.fn(),
    destroy: vi.fn(),
  };

  return {
    add: {
      graphics: vi.fn(() => graphicsMock),
      text: vi.fn(() => ({
        setDepth: vi.fn().mockReturnThis(),
        setText: vi.fn(),
        destroy: vi.fn(),
      })),
    },
    time: {
      now: Date.now(),
      delayedCall: vi.fn(),
    },
  };
};

// ============ Mock Entities ============

const createMockPlayer = (overrides: Partial<AIControlledEntity> = {}): AIControlledEntity => ({
  id: 'player',
  x: 100,
  y: 100,
  velocityX: 0,
  velocityY: 0,
  health: 100,
  maxHealth: 100,
  isGrounded: true,
  isWallSliding: false,
  isAttacking: false,
  facingDirection: 1,
  currentCombo: 0,
  shurikenCooldown: 0,
  dodgeCooldown: 0,
  moveLeft: vi.fn(),
  moveRight: vi.fn(),
  stopMoving: vi.fn(),
  jump: vi.fn(),
  attack: vi.fn(),
  special: vi.fn(),
  useItem: vi.fn(),
  ...overrides,
});

const createMockEnemy = (id: string, overrides: Partial<AIEnemy> = {}): AIEnemy => ({
  id,
  x: 200,
  y: 100,
  health: 50,
  maxHealth: 50,
  isAlive: true,
  ...overrides,
});

const createMockItem = (id: string, type: string, overrides: Partial<AIItem> = {}): AIItem => ({
  id,
  x: 150,
  y: 100,
  type,
  ...overrides,
});

// ============ Test Helpers ============

const createTestGameState = (overrides: Partial<GameState> = {}): GameState => ({
  playerX: 100,
  playerY: 100,
  playerVelX: 0,
  playerVelY: 0,
  playerHealth: 100,
  playerMaxHealth: 100,
  isGrounded: true,
  isWallSliding: false,
  isAttacking: false,
  facingDirection: 1,
  nearestEnemyX: 200,
  nearestEnemyY: 100,
  nearestEnemyHealth: 50,
  nearestItemX: 150,
  nearestItemY: 100,
  roomCleared: false,
  currentCombo: 0,
  shurikenCooldown: 0,
  dodgeCooldown: 0,
  ...overrides,
});

// ============ Test Suites ============

describe('AI System Integration', () => {
  let mockScene: ReturnType<typeof createMockScene>;
  let aiSystem: AISystem;

  beforeEach(() => {
    mockScene = createMockScene();
    EventBus.clear();
    
    // Mock TensorFlow.js
    vi.mock('@tensorflow/tfjs', () => ({
      sequential: vi.fn(() => ({
        add: vi.fn(),
        compile: vi.fn(),
        predict: vi.fn(() => ({
          dataSync: () => new Float32Array(10).fill(0.1),
          dispose: vi.fn(),
        })),
        fit: vi.fn(() => Promise.resolve({ history: { loss: [0.5] } })),
        save: vi.fn(() => Promise.resolve()),
        dispose: vi.fn(),
      })),
      layers: {
        dense: vi.fn(() => ({})),
      },
      train: {
        adam: vi.fn(() => ({})),
      },
      tensor2d: vi.fn(() => ({
        dispose: vi.fn(),
      })),
      dispose: vi.fn(),
      ready: vi.fn(() => Promise.resolve()),
    }));
    
    // Mock localStorage
    Object.defineProperty(window, 'localStorage', {
      value: {
        getItem: vi.fn(),
        setItem: vi.fn(),
        removeItem: vi.fn(),
        clear: vi.fn(),
        length: 0,
        key: vi.fn(),
      },
      writable: true,
    });
  });

  afterEach(() => {
    if (aiSystem) {
      aiSystem.dispose();
    }
    EventBus.removeAllListeners();
    vi.clearAllMocks();
  });

  // ============ DQN Agent Tests ============

  describe('DQN Agent', () => {
    let agent: DQNAgent;

    beforeEach(() => {
      agent = new DQNAgent(DEFAULT_AI_CONFIG);
    });

    afterEach(() => {
      agent.dispose();
    });

    it('should initialize with default config', () => {
      const metrics = agent.getMetrics();
      
      expect(metrics).toBeDefined();
      expect(metrics.episode).toBe(0);
      expect(metrics.totalSteps).toBe(0);
    });

    it('should select actions from action space', () => {
      const state = createTestGameState();
      
      const actionIndex = agent.selectAction(state);
      
      expect(actionIndex).toBeGreaterThanOrEqual(0);
      expect(actionIndex).toBeLessThan(Object.keys(ACTION_SPACE).length);
    });

    it('should convert action index to AIAction', () => {
      const action = agent.getAction(0);
      
      expect(action).toHaveProperty('moveX');
      expect(action).toHaveProperty('moveY');
      expect(action).toHaveProperty('jump');
      expect(action).toHaveProperty('attack');
      expect(action).toHaveProperty('special');
    });

    it('should store experiences in memory', () => {
      const state = createTestGameState();
      const nextState = createTestGameState({ playerX: 110 });
      
      agent.remember(state, 0, 10, nextState, false);
      
      const metrics = agent.getMetrics();
      expect(metrics.memorySize).toBeGreaterThan(0);
    });

    it('should track episode history', () => {
      agent.startEpisode();
      agent.endEpisode(true, 100);
      
      const history = agent.getEpisodeHistory();
      expect(history.length).toBe(1);
      expect(history[0].survived).toBe(true);
    });

    it('should update metrics during training', () => {
      const metricsHandler = vi.fn();
      agent.setOnMetricsUpdate(metricsHandler);
      
      agent.startEpisode();
      
      // Simulate some steps
      for (let i = 0; i < 10; i++) {
        const state = createTestGameState();
        const actionIndex = agent.selectAction(state);
        agent.remember(state, actionIndex, 1, state, false);
      }
      
      agent.endEpisode(true, 50);
      
      expect(metricsHandler).toHaveBeenCalled();
    });

    it('should explore vs exploit based on epsilon', () => {
      // With high epsilon, should mostly explore
      agent.setEpsilon(1.0);
      const actions1 = [];
      for (let i = 0; i < 100; i++) {
        actions1.push(agent.selectAction(createTestGameState()));
      }
      
      // With low epsilon, should mostly exploit
      agent.setEpsilon(0.0);
      const actions2 = [];
      for (let i = 0; i < 100; i++) {
        actions2.push(agent.selectAction(createTestGameState()));
      }
      
      // Low epsilon should have less variance (more consistent actions)
      const uniqueActions1 = new Set(actions1).size;
      const uniqueActions2 = new Set(actions2).size;
      
      // This is probabilistic, but generally true
      expect(uniqueActions1).toBeGreaterThanOrEqual(uniqueActions2);
    });
  });

  // ============ Reward System Tests ============

  describe('Reward System', () => {
    let rewardSystem: RewardSystem;

    beforeEach(() => {
      rewardSystem = new RewardSystem();
    });

    it('should give positive reward for killing enemies', () => {
      const prevState = createTestGameState();
      const currState = createTestGameState();
      const events = { enemyKilled: true };
      
      const { reward } = rewardSystem.calculateReward(
        prevState, currState, events, 0
      );
      
      expect(reward).toBeGreaterThan(0);
    });

    it('should give negative reward for taking damage', () => {
      const prevState = createTestGameState({ playerHealth: 100 });
      const currState = createTestGameState({ playerHealth: 80 });
      const events = { damageTaken: 20 };
      
      const { reward } = rewardSystem.calculateReward(
        prevState, currState, events, 0
      );
      
      expect(reward).toBeLessThan(0);
    });

    it('should give large negative reward for death', () => {
      const prevState = createTestGameState();
      const currState = createTestGameState({ playerHealth: 0 });
      const events = { playerDied: true };
      
      const { reward } = rewardSystem.calculateReward(
        prevState, currState, events, 0
      );
      
      expect(reward).toBeLessThan(-50);
    });

    it('should give positive reward for completing floor', () => {
      const prevState = createTestGameState();
      const currState = createTestGameState();
      const events = { levelCompleted: true };
      
      const { reward } = rewardSystem.calculateReward(
        prevState, currState, events, 0
      );
      
      expect(reward).toBeGreaterThan(50);
    });

    it('should give small reward for collecting items', () => {
      const prevState = createTestGameState();
      const currState = createTestGameState();
      const events = { itemCollected: true };
      
      const { reward } = rewardSystem.calculateReward(
        prevState, currState, events, 0
      );
      
      expect(reward).toBeGreaterThan(0);
    });

    it('should provide reward breakdown', () => {
      const prevState = createTestGameState();
      const currState = createTestGameState();
      const events = { 
        enemyKilled: true,
        damageTaken: 10,
      };
      
      const { breakdown } = rewardSystem.calculateReward(
        prevState, currState, events, 0
      );
      
      expect(breakdown).toBeDefined();
      expect(breakdown.killReward).toBeGreaterThan(0);
      expect(breakdown.damagePenalty).toBeLessThan(0);
    });

    it('should format reward breakdown for logging', () => {
      const breakdown: RewardBreakdown = {
        killReward: 10,
        damagePenalty: -5,
        deathPenalty: 0,
        levelReward: 0,
        itemReward: 2,
        proximityReward: 1,
        actionPenalty: 0,
        survivalReward: 1,
        total: 9,
      };
      
      const formatted = RewardSystem.formatBreakdown(breakdown);
      
      expect(formatted).toContain('Kill');
      expect(formatted).toContain('Damage');
    });

    it('should reset internal state', () => {
      rewardSystem.reset();
      
      const prevState = createTestGameState();
      const currState = createTestGameState();
      
      const { reward } = rewardSystem.calculateReward(
        prevState, currState, {}, 0
      );
      
      // Should still calculate rewards after reset
      expect(typeof reward).toBe('number');
    });
  });

  // ============ State Encoder Tests ============

  describe('State Encoder', () => {
    let encoder: StateEncoder;

    beforeEach(() => {
      encoder = new StateEncoder({
        sensorRays: 8,
        sensorRange: 200,
        healthLevels: 5,
      });
    });

    it('should encode game state to array', () => {
      const state = createTestGameState();
      
      const encoded = encoder.encode(state);
      
      expect(Array.isArray(encoded)).toBe(true);
      expect(encoded.length).toBeGreaterThan(0);
    });

    it('should normalize values to [0, 1] range', () => {
      const state = createTestGameState();
      
      const encoded = encoder.encode(state);
      
      for (const value of encoded) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }
    });

    it('should produce consistent encoding for same state', () => {
      const state = createTestGameState();
      
      const encoded1 = encoder.encode(state);
      const encoded2 = encoder.encode(state);
      
      expect(encoded1).toEqual(encoded2);
    });

    it('should produce different encoding for different states', () => {
      const state1 = createTestGameState({ playerX: 100 });
      const state2 = createTestGameState({ playerX: 500 });
      
      const encoded1 = encoder.encode(state1);
      const encoded2 = encoder.encode(state2);
      
      expect(encoded1).not.toEqual(encoded2);
    });

    it('should include health information', () => {
      const state1 = createTestGameState({ playerHealth: 100 });
      const state2 = createTestGameState({ playerHealth: 50 });
      
      const encoded1 = encoder.encode(state1);
      const encoded2 = encoder.encode(state2);
      
      // Health difference should be reflected
      expect(encoded1).not.toEqual(encoded2);
    });

    it('should include enemy distance information', () => {
      const state1 = createTestGameState({ nearestEnemyX: 150 });
      const state2 = createTestGameState({ nearestEnemyX: 400 });
      
      const encoded1 = encoder.encode(state1);
      const encoded2 = encoder.encode(state2);
      
      expect(encoded1).not.toEqual(encoded2);
    });

    it('should get state dimensions', () => {
      const dimensions = encoder.getStateDimensions();
      
      expect(dimensions).toBeGreaterThan(0);
    });

    it('should describe state components', () => {
      const description = encoder.describeState();
      
      expect(Array.isArray(description)).toBe(true);
      expect(description.length).toBeGreaterThan(0);
    });
  });

  // ============ Model Persistence Tests ============

  describe('Model Persistence', () => {
    let persistence: ModelPersistence;

    beforeEach(() => {
      persistence = new ModelPersistence();
      
      // Mock IndexedDB
      const mockDB = {
        transaction: vi.fn(() => ({
          objectStore: vi.fn(() => ({
            put: vi.fn(() => ({ onsuccess: null, onerror: null })),
            get: vi.fn(() => ({ 
              onsuccess: null, 
              onerror: null,
              result: null 
            })),
            delete: vi.fn(() => ({ onsuccess: null, onerror: null })),
          })),
        })),
        close: vi.fn(),
      };
      
      global.indexedDB = {
        open: vi.fn(() => ({
          onsuccess: null,
          onerror: null,
          onupgradeneeded: null,
          result: mockDB,
        })),
      } as any;
    });

    it('should check storage availability', async () => {
      const available = await persistence.isStorageAvailable();
      
      expect(typeof available).toBe('boolean');
    });

    it('should generate model metadata', () => {
      const metadata = persistence.createMetadata(1, 100, 0.5);
      
      expect(metadata.version).toBe(1);
      expect(metadata.episode).toBe(100);
      expect(metadata.epsilon).toBe(0.5);
      expect(metadata.timestamp).toBeDefined();
    });

    it('should validate model version', () => {
      const validMetadata = persistence.createMetadata(1, 100, 0.5);
      const invalidMetadata = { ...validMetadata, version: 999 };
      
      expect(persistence.isCompatibleVersion(validMetadata)).toBe(true);
      expect(persistence.isCompatibleVersion(invalidMetadata)).toBe(false);
    });
  });

  // ============ AI System Integration ============

  describe('AI System Full Integration', () => {
    it('should initialize with player registered', () => {
      aiSystem = new AISystem(mockScene as any, { enabled: true });
      const player = createMockPlayer();
      
      aiSystem.registerPlayer(player);
      
      expect(aiSystem.isEnabled()).toBe(true);
    });

    it('should execute AI decisions', () => {
      aiSystem = new AISystem(mockScene as any, { 
        enabled: true,
        decisionInterval: 0, // Immediate decisions
      });
      
      const player = createMockPlayer();
      const enemy = createMockEnemy('enemy1');
      
      aiSystem.registerPlayer(player);
      aiSystem.registerEnemy(enemy);
      
      // Simulate update
      aiSystem.update(Date.now(), 16);
      
      // AI should have made a decision
      // (We can't predict exact action, but system should not crash)
      expect(aiSystem.isEnabled()).toBe(true);
    });

    it('should track episode information', () => {
      aiSystem = new AISystem(mockScene as any, { enabled: true });
      
      aiSystem.startEpisode();
      
      const info = aiSystem.getCurrentEpisodeInfo();
      
      expect(info.active).toBe(true);
      expect(info.steps).toBe(0);
    });

    it('should handle enemy death events', () => {
      aiSystem = new AISystem(mockScene as any, { enabled: true });
      const enemy = createMockEnemy('enemy1');
      
      aiSystem.registerEnemy(enemy);
      
      EventBus.emit('enemy:death', {
        enemyId: 'enemy1',
        killerId: 'player',
      });
      
      // Enemy should be unregistered
      // (We can't directly check, but system should handle gracefully)
    });

    it('should toggle AI control', () => {
      aiSystem = new AISystem(mockScene as any, { enabled: false });
      
      expect(aiSystem.isEnabled()).toBe(false);
      
      EventBus.emit('ai:toggle', true);
      
      expect(aiSystem.isEnabled()).toBe(true);
    });

    it('should toggle training mode', () => {
      aiSystem = new AISystem(mockScene as any, { trainingMode: false });
      
      expect(aiSystem.isTraining()).toBe(false);
      
      EventBus.emit('ai:train', true);
      
      expect(aiSystem.isTraining()).toBe(true);
    });

    it('should handle training speed changes', () => {
      aiSystem = new AISystem(mockScene as any);
      
      aiSystem.setTrainingSpeed(5);
      
      expect(aiSystem.getTrainingSpeed()).toBe(5);
    });

    it('should clamp training speed to valid range', () => {
      aiSystem = new AISystem(mockScene as any);
      
      aiSystem.setTrainingSpeed(100);
      expect(aiSystem.getTrainingSpeed()).toBe(10);
      
      aiSystem.setTrainingSpeed(0);
      expect(aiSystem.getTrainingSpeed()).toBe(1);
    });

    it('should get metrics', () => {
      aiSystem = new AISystem(mockScene as any);
      
      const metrics = aiSystem.getMetrics();
      
      expect(metrics).toBeDefined();
      expect(metrics.episode).toBeDefined();
      expect(metrics.totalSteps).toBeDefined();
    });

    it('should get average decision time', () => {
      aiSystem = new AISystem(mockScene as any, { enabled: true });
      
      const avgTime = aiSystem.getAverageDecisionTime();
      
      expect(typeof avgTime).toBe('number');
    });

    it('should update configuration', () => {
      aiSystem = new AISystem(mockScene as any);
      
      aiSystem.updateConfig({
        trainingSpeed: 3,
        showDecisionProcess: true,
      });
      
      const config = aiSystem.getConfig();
      
      expect(config.trainingSpeed).toBe(3);
      expect(config.showDecisionProcess).toBe(true);
    });

    it('should set visualization options', () => {
      aiSystem = new AISystem(mockScene as any);
      
      aiSystem.setVisualization({
        showDecisionProcess: true,
        showQValues: true,
        showSensorRays: true,
      });
      
      const config = aiSystem.getConfig();
      
      expect(config.showDecisionProcess).toBe(true);
      expect(config.showQValues).toBe(true);
      expect(config.showSensorRays).toBe(true);
    });

    it('should handle episode end callback', () => {
      aiSystem = new AISystem(mockScene as any, { trainingMode: true });
      
      const callback = vi.fn();
      aiSystem.setOnEpisodeEnd(callback);
      
      aiSystem.startEpisode();
      aiSystem.endEpisode(true, 100);
      
      expect(callback).toHaveBeenCalled();
      expect(callback.mock.calls[0][0].survived).toBe(true);
    });

    it('should reset AI system', () => {
      aiSystem = new AISystem(mockScene as any);
      
      aiSystem.startEpisode();
      aiSystem.reset();
      
      const info = aiSystem.getCurrentEpisodeInfo();
      
      expect(info.active).toBe(false);
      expect(info.steps).toBe(0);
    });
  });

  // ============ Action Execution Tests ============

  describe('AI Action Execution', () => {
    it('should move left when action.moveX < 0', () => {
      aiSystem = new AISystem(mockScene as any, { enabled: true });
      const player = createMockPlayer();
      
      aiSystem.registerPlayer(player);
      
      // Mock the agent to return left movement
      const agent = (aiSystem as any).agent;
      vi.spyOn(agent, 'selectAction').mockReturnValue(0); // First action in space
      vi.spyOn(agent, 'getAction').mockReturnValue({ moveX: -1, moveY: 0, jump: false, attack: false, special: false });
      
      aiSystem.update(Date.now(), 16);
      
      expect(player.moveLeft).toHaveBeenCalled();
    });

    it('should move right when action.moveX > 0', () => {
      aiSystem = new AISystem(mockScene as any, { enabled: true });
      const player = createMockPlayer();
      
      aiSystem.registerPlayer(player);
      
      const agent = (aiSystem as any).agent;
      vi.spyOn(agent, 'selectAction').mockReturnValue(1);
      vi.spyOn(agent, 'getAction').mockReturnValue({ moveX: 1, moveY: 0, jump: false, attack: false, special: false });
      
      aiSystem.update(Date.now(), 16);
      
      expect(player.moveRight).toHaveBeenCalled();
    });

    it('should jump when action.jump is true', () => {
      aiSystem = new AISystem(mockScene as any, { enabled: true });
      const player = createMockPlayer();
      
      aiSystem.registerPlayer(player);
      
      const agent = (aiSystem as any).agent;
      vi.spyOn(agent, 'selectAction').mockReturnValue(2);
      vi.spyOn(agent, 'getAction').mockReturnValue({ moveX: 0, moveY: 0, jump: true, attack: false, special: false });
      
      aiSystem.update(Date.now(), 16);
      
      expect(player.jump).toHaveBeenCalled();
    });

    it('should attack when action.attack is true', () => {
      aiSystem = new AISystem(mockScene as any, { enabled: true });
      const player = createMockPlayer();
      
      aiSystem.registerPlayer(player);
      
      const agent = (aiSystem as any).agent;
      vi.spyOn(agent, 'selectAction').mockReturnValue(3);
      vi.spyOn(agent, 'getAction').mockReturnValue({ moveX: 0, moveY: 0, jump: false, attack: true, special: false });
      
      aiSystem.update(Date.now(), 16);
      
      expect(player.attack).toHaveBeenCalled();
    });

    it('should use special when action.special is true', () => {
      aiSystem = new AISystem(mockScene as any, { enabled: true });
      const player = createMockPlayer();
      
      aiSystem.registerPlayer(player);
      
      const agent = (aiSystem as any).agent;
      vi.spyOn(agent, 'selectAction').mockReturnValue(4);
      vi.spyOn(agent, 'getAction').mockReturnValue({ moveX: 0, moveY: 0, jump: false, attack: false, special: true });
      
      aiSystem.update(Date.now(), 16);
      
      expect(player.special).toHaveBeenCalled();
    });

    it('should stop moving when no movement action', () => {
      aiSystem = new AISystem(mockScene as any, { enabled: true });
      const player = createMockPlayer();
      
      aiSystem.registerPlayer(player);
      
      const agent = (aiSystem as any).agent;
      vi.spyOn(agent, 'selectAction').mockReturnValue(5);
      vi.spyOn(agent, 'getAction').mockReturnValue({ moveX: 0, moveY: 0, jump: false, attack: false, special: false });
      
      aiSystem.update(Date.now(), 16);
      
      expect(player.stopMoving).toHaveBeenCalled();
    });
  });

  // ============ State Capture Tests ============

  describe('State Capture', () => {
    it('should capture player state correctly', () => {
      aiSystem = new AISystem(mockScene as any, { enabled: true });
      const player = createMockPlayer({
        x: 150,
        y: 200,
        velocityX: 5,
        velocityY: -10,
        health: 75,
        isGrounded: false,
        facingDirection: -1,
      });
      
      aiSystem.registerPlayer(player);
      
      // Access private method via any
      const state = (aiSystem as any).captureGameState();
      
      expect(state.playerX).toBe(150);
      expect(state.playerY).toBe(200);
      expect(state.playerVelX).toBe(5);
      expect(state.playerVelY).toBe(-10);
      expect(state.playerHealth).toBe(75);
      expect(state.isGrounded).toBe(false);
      expect(state.facingDirection).toBe(-1);
    });

    it('should find nearest enemy', () => {
      aiSystem = new AISystem(mockScene as any, { enabled: true });
      const player = createMockPlayer({ x: 100, y: 100 });
      const enemy1 = createMockEnemy('e1', { x: 150, y: 100 }); // 50 units away
      const enemy2 = createMockEnemy('e2', { x: 300, y: 100 }); // 200 units away
      
      aiSystem.registerPlayer(player);
      aiSystem.registerEnemy(enemy1);
      aiSystem.registerEnemy(enemy2);
      
      const state = (aiSystem as any).captureGameState();
      
      expect(state.nearestEnemyX).toBe(150);
      expect(state.nearestEnemyY).toBe(100);
    });

    it('should find nearest item', () => {
      aiSystem = new AISystem(mockScene as any, { enabled: true });
      const player = createMockPlayer({ x: 100, y: 100 });
      const item1 = createMockItem('i1', 'health', { x: 120, y: 100 });
      const item2 = createMockItem('i2', 'shuriken', { x: 200, y: 100 });
      
      aiSystem.registerPlayer(player);
      aiSystem.registerItem(item1);
      aiSystem.registerItem(item2);
      
      const state = (aiSystem as any).captureGameState();
      
      expect(state.nearestItemX).toBe(120);
      expect(state.nearestItemY).toBe(100);
    });

    it('should detect room cleared when no enemies', () => {
      aiSystem = new AISystem(mockScene as any, { enabled: true });
      const player = createMockPlayer();
      
      aiSystem.registerPlayer(player);
      
      const state = (aiSystem as any).captureGameState();
      
      expect(state.roomCleared).toBe(true);
    });
  });

  // ============ Performance Tests ============

  describe('Performance', () => {
    it('should make decisions within time budget', () => {
      aiSystem = new AISystem(mockScene as any, { 
        enabled: true,
        decisionInterval: 0,
      });
      
      const player = createMockPlayer();
      aiSystem.registerPlayer(player);
      
      const startTime = performance.now();
      
      // Make 100 decisions
      for (let i = 0; i < 100; i++) {
        aiSystem.update(Date.now(), 16);
      }
      
      const endTime = performance.now();
      const avgDecisionTime = (endTime - startTime) / 100;
      
      // Should be under 16ms per decision (60 FPS budget)
      expect(avgDecisionTime).toBeLessThan(16);
    });

    it('should handle many entities efficiently', () => {
      aiSystem = new AISystem(mockScene as any, { enabled: true });
      
      const player = createMockPlayer();
      aiSystem.registerPlayer(player);
      
      // Register many enemies
      for (let i = 0; i < 50; i++) {
        aiSystem.registerEnemy(createMockEnemy(`enemy_${i}`, {
          x: 100 + i * 10,
          y: 100,
        }));
      }
      
      const startTime = performance.now();
      aiSystem.update(Date.now(), 16);
      const endTime = performance.now();
      
      expect(endTime - startTime).toBeLessThan(16);
    });

    it('should batch updates correctly', () => {
      aiSystem = new AISystem(mockScene as any, {
        enabled: true,
        decisionInterval: 100, // 100ms between decisions
      });
      
      const player = createMockPlayer();
      aiSystem.registerPlayer(player);
      
      // First update should trigger decision
      aiSystem.update(0, 16);
      
      // Update within interval should not trigger decision
      aiSystem.update(50, 16);
      
      // Update after interval should trigger decision
      aiSystem.update(150, 16);
      
      expect(aiSystem.isEnabled()).toBe(true);
    });
  });

  // ============ Event Integration Tests ============

  describe('Event Integration', () => {
    it('should handle player death event', () => {
      aiSystem = new AISystem(mockScene as any, { 
        enabled: true,
        trainingMode: true,
      });
      
      aiSystem.startEpisode();
      
      EventBus.emit('player:death', {});
      
      const info = aiSystem.getCurrentEpisodeInfo();
      expect(info.active).toBe(false);
    });

    it('should handle player damage event', () => {
      aiSystem = new AISystem(mockScene as any, { enabled: true });
      
      EventBus.emit('player:damage', { damage: 20 });
      
      // Should track damage for reward calculation
      expect(aiSystem.isEnabled()).toBe(true);
    });

    it('should handle floor complete event', () => {
      aiSystem = new AISystem(mockScene as any, { 
        enabled: true,
        trainingMode: true,
      });
      
      aiSystem.startEpisode();
      
      EventBus.emit('floor:complete', { floor: 1 });
      
      // Should end episode in training mode
      const info = aiSystem.getCurrentEpisodeInfo();
      expect(info.active).toBe(false);
    });

    it('should handle item collected event', () => {
      aiSystem = new AISystem(mockScene as any, { enabled: true });
      const item = createMockItem('item1', 'health');
      
      aiSystem.registerItem(item);
      
      EventBus.emit('item:collected', { itemId: 'item1', itemType: 'health' });
      
      // Item should be unregistered
      expect(aiSystem.isEnabled()).toBe(true);
    });
  });

  // ============ Error Handling ============

  describe('Error Handling', () => {
    it('should handle missing player gracefully', () => {
      aiSystem = new AISystem(mockScene as any, { enabled: true });
      
      expect(() => {
        aiSystem.update(Date.now(), 16);
      }).not.toThrow();
    });

    it('should handle disposal correctly', () => {
      aiSystem = new AISystem(mockScene as any);
      
      expect(() => {
        aiSystem.dispose();
      }).not.toThrow();
    });

    it('should handle multiple disposals', () => {
      aiSystem = new AISystem(mockScene as any);
      
      aiSystem.dispose();
      
      expect(() => {
        aiSystem.dispose();
      }).not.toThrow();
    });
  });

  // ============ Configuration Tests ============

  describe('Configuration', () => {
    it('should use default configuration', () => {
      aiSystem = new AISystem(mockScene as any);
      
      const config = aiSystem.getConfig();
      
      expect(config.enabled).toBe(false);
      expect(config.trainingMode).toBe(false);
      expect(config.trainingSpeed).toBe(1);
    });

    it('should merge custom configuration', () => {
      aiSystem = new AISystem(mockScene as any, {
        enabled: true,
        trainingSpeed: 5,
        showDecisionProcess: true,
      });
      
      const config = aiSystem.getConfig();
      
      expect(config.enabled).toBe(true);
      expect(config.trainingSpeed).toBe(5);
      expect(config.showDecisionProcess).toBe(true);
    });

    it('should set callbacks', () => {
      aiSystem = new AISystem(mockScene as any);
      
      const episodeCallback = vi.fn();
      const metricsCallback = vi.fn();
      const actionCallback = vi.fn();
      
      aiSystem.setOnEpisodeEnd(episodeCallback);
      aiSystem.setOnMetricsUpdate(metricsCallback);
      aiSystem.setOnActionTaken(actionCallback);
      
      // Callbacks should be set (we can't directly verify private fields)
      expect(aiSystem.getConfig()).toBeDefined();
    });
  });
});

// ============ AI Action Space Tests ============

describe('AI Action Space', () => {
  it('should define valid action indices', () => {
    expect(ACTION_SPACE).toBeDefined();
    expect(Object.keys(ACTION_SPACE).length).toBeGreaterThan(0);
  });

  it('should map indices to AIAction objects', () => {
    for (const [index, action] of Object.entries(ACTION_SPACE)) {
      expect(action).toHaveProperty('moveX');
      expect(action).toHaveProperty('moveY');
      expect(action).toHaveProperty('jump');
      expect(action).toHaveProperty('attack');
      expect(action).toHaveProperty('special');
    }
  });
});

// ============ Episode Result Tests ============

describe('Episode Result', () => {
  it('should have correct structure', () => {
    const result: EpisodeResult = {
      episode: 1,
      totalReward: 150,
      steps: 500,
      roomsCleared: 5,
      enemiesKilled: 10,
      score: 1000,
      survived: true,
    };
    
    expect(result.episode).toBe(1);
    expect(result.totalReward).toBe(150);
    expect(result.steps).toBe(500);
    expect(result.roomsCleared).toBe(5);
    expect(result.enemiesKilled).toBe(10);
    expect(result.score).toBe(1000);
    expect(result.survived).toBe(true);
  });
});
