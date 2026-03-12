/**
 * RewardFunction.test.js
 * Unit tests for the RewardFunction class
 */

import { RewardFunction } from '../src/ai/RewardFunction';
import { GameConfig } from '../src/game/config';

// Mock GameScene
const createMockGameScene = (overrides = {}) => ({
  player: {
    x: 100,
    y: 400,
    hp: 100,
    energy: 100,
    body: {
      velocity: { x: 0, y: 0 },
      touching: { down: true }
    },
    isAttacking: false,
    ...overrides.player
  },
  score: 0,
  currentLevel: 1,
  isGameOver: false,
  enemyManager: {
    getActiveCount: () => 5
  },
  exitPosition: { x: 1800, y: 400 },
  combatSystem: {
    damageDealtThisFrame: 0,
    damageReceivedThisFrame: 0,
    enemiesKilledThisFrame: 0,
    ...overrides.combatSystem
  },
  itemManager: {
    itemsCollectedThisFrame: 0,
    ...overrides.itemManager
  },
  ...overrides
});

describe('RewardFunction', () => {
  let rewardFunction;
  
  beforeEach(() => {
    rewardFunction = new RewardFunction();
  });
  
  afterEach(() => {
    rewardFunction = null;
  });
  
  describe('constructor', () => {
    test('should initialize with default weights', () => {
      expect(rewardFunction.weights.survival).toBe(0.01);
      expect(rewardFunction.weights.enemyKill).toBe(10.0);
      expect(rewardFunction.weights.death).toBe(-100.0);
    });
    
    test('should accept custom weights', () => {
      const customReward = new RewardFunction({
        enemyKillWeight: 20.0,
        deathWeight: -50.0
      });
      
      expect(customReward.weights.enemyKill).toBe(20.0);
      expect(customReward.weights.death).toBe(-50.0);
    });
    
    test('should initialize episode stats', () => {
      expect(rewardFunction.episodeStats).toBeDefined();
      expect(rewardFunction.episodeStats.totalReward).toBe(0);
      expect(rewardFunction.episodeStats.enemiesKilled).toBe(0);
    });
  });
  
  describe('calculate', () => {
    test('should return survival reward by default', () => {
      const gameScene = createMockGameScene();
      const reward = rewardFunction.calculate(gameScene);
      
      expect(reward).toBeGreaterThan(0);
      expect(reward).toBeLessThanOrEqual(rewardFunction.rewardClipMax);
    });
    
    test('should reward enemy kills', () => {
      const gameScene = createMockGameScene({
        combatSystem: { enemiesKilledThisFrame: 1 }
      });
      
      const reward = rewardFunction.calculate(gameScene);
      
      expect(reward).toBeGreaterThan(0.01); // More than just survival
    });
    
    test('should penalize damage received', () => {
      const gameScene = createMockGameScene({
        combatSystem: { damageReceivedThisFrame: 20 }
      });
      
      const reward = rewardFunction.calculate(gameScene);
      
      expect(reward).toBeLessThan(0.01); // Less than just survival
    });
    
    test('should clip rewards to prevent extreme values', () => {
      const gameScene = createMockGameScene({
        combatSystem: {
          enemiesKilledThisFrame: 100,
          damageDealtThisFrame: 1000
        }
      });
      
      const reward = rewardFunction.calculate(gameScene);
      
      expect(reward).toBeLessThanOrEqual(rewardFunction.rewardClipMax);
      expect(reward).toBeGreaterThanOrEqual(rewardFunction.rewardClipMin);
    });
    
    test('should track episode statistics', () => {
      const gameScene = createMockGameScene({
        combatSystem: { enemiesKilledThisFrame: 2 }
      });
      
      rewardFunction.calculate(gameScene);
      
      expect(rewardFunction.episodeStats.enemiesKilled).toBe(2);
      expect(rewardFunction.episodeStats.frames).toBe(1);
    });
  });
  
  describe('exploration bonus', () => {
    test('should reward visiting new positions', () => {
      const gameScene1 = createMockGameScene({
        player: { x: 100, y: 400 }
      });
      const gameScene2 = createMockGameScene({
        player: { x: 200, y: 400 }
      });
      
      rewardFunction.calculate(gameScene1);
      const reward1 = rewardFunction.calculate(gameScene2);
      
      // Should include exploration bonus for new position
      expect(rewardFunction.episodeStats.uniquePositionsVisited).toBeGreaterThan(0);
    });
    
    test('should not reward revisiting same position', () => {
      const gameScene = createMockGameScene({
        player: { x: 100, y: 400 }
      });
      
      rewardFunction.calculate(gameScene);
      const reward1 = rewardFunction.calculate(gameScene);
      
      // Second visit to same position should not give exploration bonus
      expect(rewardFunction.visitedPositions.size).toBe(1);
    });
  });
  
  describe('idle penalty', () => {
    test('should detect idle state', () => {
      const idleAction = {
        moveLeft: false,
        moveRight: false,
        jump: false,
        attack: false,
        useAbility: false
      };
      
      expect(rewardFunction.isIdle(idleAction)).toBe(true);
    });
    
    test('should detect active state', () => {
      const activeAction = {
        moveLeft: true,
        moveRight: false,
        jump: false,
        attack: false,
        useAbility: false
      };
      
      expect(rewardFunction.isIdle(activeAction)).toBe(false);
    });
    
    test('should apply penalty after prolonged idle', () => {
      const gameScene = createMockGameScene();
      const idleAction = {
        moveLeft: false,
        moveRight: false,
        jump: false,
        attack: false,
        useAbility: false
      };
      
      // Simulate many idle frames
      for (let i = 0; i < 150; i++) {
        rewardFunction.calculate(gameScene, idleAction);
      }
      
      // Should have applied idle penalty
      expect(rewardFunction.idleFrames).toBeGreaterThan(rewardFunction.maxIdleFrames);
    });
  });
  
  describe('stuck detection', () => {
    test('should detect when player is stuck', () => {
      const gameScene = createMockGameScene({
        player: { x: 100, y: 400 }
      });
      
      // Simulate many frames at same position
      for (let i = 0; i < 35; i++) {
        rewardFunction.calculate(gameScene);
      }
      
      expect(rewardFunction.isStuck(rewardFunction.extractState(gameScene))).toBe(true);
    });
    
    test('should not detect stuck when player moves', () => {
      const gameScene = createMockGameScene();
      
      // Simulate movement
      for (let i = 0; i < 35; i++) {
        gameScene.player.x += 10;
        rewardFunction.calculate(gameScene);
      }
      
      expect(rewardFunction.isStuck(rewardFunction.extractState(gameScene))).toBe(false);
    });
  });
  
  describe('repetitive action detection', () => {
    test('should detect repetitive actions', () => {
      const sameAction = {
        moveLeft: true,
        moveRight: false,
        jump: false,
        attack: false,
        useAbility: false
      };
      
      // Repeat same action many times
      for (let i = 0; i < 25; i++) {
        rewardFunction.isRepetitive(sameAction);
      }
      
      expect(rewardFunction.isRepetitive(sameAction)).toBe(true);
    });
  });
  
  describe('episode management', () => {
    test('should reset state properly', () => {
      const gameScene = createMockGameScene();
      
      rewardFunction.calculate(gameScene);
      rewardFunction.calculate(gameScene);
      
      rewardFunction.reset();
      
      expect(rewardFunction.previousState).toBeNull();
      expect(rewardFunction.frameCount).toBe(0);
      expect(rewardFunction.visitedPositions.size).toBe(0);
    });
    
    test('should return episode stats on end', () => {
      const gameScene = createMockGameScene();
      
      rewardFunction.calculate(gameScene);
      const stats = rewardFunction.endEpisode();
      
      expect(stats).toHaveProperty('totalReward');
      expect(stats).toHaveProperty('frames');
      expect(stats).toHaveProperty('enemiesKilled');
    });
  });
  
  describe('event rewards', () => {
    test('should calculate enemy kill reward', () => {
      const reward = rewardFunction.calculateEventReward('enemyKilled');
      expect(reward).toBe(rewardFunction.weights.enemyKill);
    });
    
    test('should calculate boss kill reward', () => {
      const reward = rewardFunction.calculateEventReward('enemyKilled', { isBoss: true });
      expect(reward).toBe(rewardFunction.weights.enemyKill * 10);
    });
    
    test('should calculate damage dealt reward', () => {
      const reward = rewardFunction.calculateEventReward('damageDealt', { amount: 25 });
      expect(reward).toBe(25 * rewardFunction.weights.damageDealt);
    });
    
    test('should return 0 for unknown events', () => {
      const reward = rewardFunction.calculateEventReward('unknownEvent');
      expect(reward).toBe(0);
    });
  });
  
  describe('configuration', () => {
    test('should update weights', () => {
      rewardFunction.updateConfig({ enemyKill: 15.0 });
      expect(rewardFunction.weights.enemyKill).toBe(15.0);
    });
    
    test('should get current config', () => {
      const config = rewardFunction.getConfig();
      expect(config).toHaveProperty('survival');
      expect(config).toHaveProperty('enemyKill');
    });
  });
  
  describe('immediate rewards', () => {
    test('should accumulate immediate rewards', () => {
      rewardFunction.addImmediateReward(10);
      rewardFunction.addImmediateReward(5);
      
      expect(rewardFunction.pendingImmediateReward).toBe(15);
    });
  });
  
  describe('state extraction', () => {
    test('should extract state from game scene', () => {
      const gameScene = createMockGameScene();
      const state = rewardFunction.extractState(gameScene);
      
      expect(state).toHaveProperty('playerX');
      expect(state).toHaveProperty('playerY');
      expect(state).toHaveProperty('playerHP');
      expect(state).toHaveProperty('score');
      expect(state).toHaveProperty('exitDistance');
    });
    
    test('should calculate exit distance', () => {
      const gameScene = createMockGameScene({
        player: { x: 100, y: 400 }
      });
      
      const state = rewardFunction.extractState(gameScene);
      
      expect(state.exitDistance).toBeGreaterThan(0);
      expect(state.exitDistance).toBe(1700); // 1800 - 100
    });
  });
});
