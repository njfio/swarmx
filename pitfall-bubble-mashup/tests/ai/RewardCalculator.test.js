import { describe, it, expect, beforeEach } from 'vitest';
import { RewardCalculator } from '../../src/ai/RewardCalculator.js';
import { AI_REWARDS } from '../../src/constants.js';

describe('RewardCalculator', () => {
  let calculator;

  beforeEach(() => {
    calculator = new RewardCalculator();
  });

  describe('Constructor and Initialization', () => {
    it('should initialize with default rewards', () => {
      expect(calculator.rewards).toBe(AI_REWARDS);
    });

    it('should initialize tracking variables', () => {
      expect(calculator.previousScore).toBe(0);
      expect(calculator.previousLives).toBe(3);
      expect(calculator.previousX).toBe(0);
      expect(calculator.stuckFrames).toBe(0);
      expect(calculator.episodeReward).toBe(0);
    });

    it('should initialize reward breakdown', () => {
      expect(calculator.rewardBreakdown).toEqual({
        score: 0,
        enemyDefeated: 0,
        itemCollected: 0,
        progress: 0,
        damage: 0,
        death: 0,
        time: 0,
        stuck: 0,
        vine: 0
      });
    });
  });

  describe('Reset', () => {
    it('should reset all tracking variables', () => {
      calculator.previousScore = 100;
      calculator.previousLives = 1;
      calculator.previousX = 500;
      calculator.stuckFrames = 30;
      calculator.episodeReward = 250;
      calculator.rewardBreakdown.score = 50;

      calculator.reset();

      expect(calculator.previousScore).toBe(0);
      expect(calculator.previousLives).toBe(3);
      expect(calculator.previousX).toBe(0);
      expect(calculator.stuckFrames).toBe(0);
      expect(calculator.episodeReward).toBe(0);
      expect(calculator.rewardBreakdown.score).toBe(0);
    });
  });

  describe('Score-based Rewards', () => {
    it('should give reward for score increase', () => {
      calculator.previousScore = 0;
      const state = {
        score: 100,
        lives: 3,
        playerX: 100,
        playerVelX: 0,
        playerVelY: 0,
        onVine: false,
        isDead: false,
        enemiesDefeated: 0,
        itemsCollected: 0
      };

      const reward = calculator.calculate(state);

      expect(reward).toBeGreaterThan(0);
      expect(calculator.rewardBreakdown.score).toBeGreaterThan(0);
    });

    it('should not give reward when score unchanged', () => {
      calculator.previousScore = 100;
      const state = {
        score: 100,
        lives: 3,
        playerX: 100,
        playerVelX: 0,
        playerVelY: 0,
        onVine: false,
        isDead: false,
        enemiesDefeated: 0,
        itemsCollected: 0
      };

      const reward = calculator.calculate(state);
      expect(calculator.rewardBreakdown.score).toBe(0);
    });
  });

  describe('Enemy Defeated Rewards', () => {
    it('should give reward for defeating enemies', () => {
      const state = {
        score: 0,
        lives: 3,
        playerX: 100,
        playerVelX: 0,
        playerVelY: 0,
        onVine: false,
        isDead: false,
        enemiesDefeated: 2,
        itemsCollected: 0
      };

      const reward = calculator.calculate(state);

      expect(calculator.rewardBreakdown.enemyDefeated).toBe(
        AI_REWARDS.ENEMY_DEFEATED * 2
      );
    });

    it('should reset enemy counter after calculation', () => {
      const state = {
        score: 0,
        lives: 3,
        playerX: 100,
        playerVelX: 0,
        playerVelY: 0,
        onVine: false,
        isDead: false,
        enemiesDefeated: 1,
        itemsCollected: 0
      };

      calculator.calculate(state);
      expect(state.enemiesDefeated).toBe(0);
    });
  });

  describe('Item Collected Rewards', () => {
    it('should give reward for collecting items', () => {
      const state = {
        score: 0,
        lives: 3,
        playerX: 100,
        playerVelX: 0,
        playerVelY: 0,
        onVine: false,
        isDead: false,
        enemiesDefeated: 0,
        itemsCollected: 3
      };

      calculator.calculate(state);

      expect(calculator.rewardBreakdown.itemCollected).toBe(
        AI_REWARDS.ITEM_COLLECTED * 3
      );
    });

    it('should reset item counter after calculation', () => {
      const state = {
        score: 0,
        lives: 3,
        playerX: 100,
        playerVelX: 0,
        playerVelY: 0,
        onVine: false,
        isDead: false,
        enemiesDefeated: 0,
        itemsCollected: 1
      };

      calculator.calculate(state);
      expect(state.itemsCollected).toBe(0);
    });
  });

  describe('Progress Rewards', () => {
    it('should give reward for moving right', () => {
      calculator.previousX = 100;
      const state = {
        score: 0,
        lives: 3,
        playerX: 150,
        playerVelX: 0,
        playerVelY: 0,
        onVine: false,
        isDead: false,
        enemiesDefeated: 0,
        itemsCollected: 0
      };

      calculator.calculate(state);

      expect(calculator.rewardBreakdown.progress).toBe(AI_REWARDS.PROGRESS_RIGHT);
    });

    it('should not give reward for small movements', () => {
      calculator.previousX = 100;
      const state = {
        score: 0,
        lives: 3,
        playerX: 103,
        playerVelX: 0,
        playerVelY: 0,
        onVine: false,
        isDead: false,
        enemiesDefeated: 0,
        itemsCollected: 0
      };

      calculator.calculate(state);

      expect(calculator.rewardBreakdown.progress).toBe(0);
    });

    it('should not give reward for moving left', () => {
      calculator.previousX = 150;
      const state = {
        score: 0,
        lives: 3,
        playerX: 100,
        playerVelX: 0,
        playerVelY: 0,
        onVine: false,
        isDead: false,
        enemiesDefeated: 0,
        itemsCollected: 0
      };

      calculator.calculate(state);

      expect(calculator.rewardBreakdown.progress).toBe(0);
    });
  });

  describe('Damage and Death Penalties', () => {
    it('should apply damage penalty when losing lives', () => {
      calculator.previousLives = 3;
      const state = {
        score: 0,
        lives: 2,
        playerX: 100,
        playerVelX: 0,
        playerVelY: 0,
        onVine: false,
        isDead: false,
        enemiesDefeated: 0,
        itemsCollected: 0
      };

      calculator.calculate(state);

      expect(calculator.rewardBreakdown.damage).toBe(AI_REWARDS.DAMAGE_TAKEN);
    });

    it('should apply death penalty', () => {
      const state = {
        score: 0,
        lives: 0,
        playerX: 100,
        playerVelX: 0,
        playerVelY: 0,
        onVine: false,
        isDead: true,
        enemiesDefeated: 0,
        itemsCollected: 0
      };

      calculator.calculate(state);

      expect(calculator.rewardBreakdown.death).toBe(AI_REWARDS.DEATH);
    });
  });

  describe('Time Penalty', () => {
    it('should always apply time penalty', () => {
      const state = {
        score: 0,
        lives: 3,
        playerX: 100,
        playerVelX: 0,
        playerVelY: 0,
        onVine: false,
        isDead: false,
        enemiesDefeated: 0,
        itemsCollected: 0
      };

      calculator.calculate(state);

      expect(calculator.rewardBreakdown.time).toBe(AI_REWARDS.TIME_PENALTY);
    });

    it('should accumulate time penalty over multiple steps', () => {
      const state = {
        score: 0,
        lives: 3,
        playerX: 100,
        playerVelX: 0,
        playerVelY: 0,
        onVine: false,
        isDead: false,
        enemiesDefeated: 0,
        itemsCollected: 0
      };

      calculator.calculate(state);
      calculator.calculate(state);

      expect(calculator.rewardBreakdown.time).toBe(AI_REWARDS.TIME_PENALTY * 2);
    });
  });

  describe('Stuck Penalty', () => {
    it('should not penalize immediately when stuck', () => {
      const state = {
        score: 0,
        lives: 3,
        playerX: 100,
        playerVelX: 0,
        playerVelY: 0,
        onVine: false,
        isDead: false,
        enemiesDefeated: 0,
        itemsCollected: 0
      };

      calculator.calculate(state);

      expect(calculator.rewardBreakdown.stuck).toBe(0);
    });

    it('should penalize when stuck for too long', () => {
      const state = {
        score: 0,
        lives: 3,
        playerX: 100,
        playerVelX: 0,
        playerVelY: 0,
        onVine: false,
        isDead: false,
        enemiesDefeated: 0,
        itemsCollected: 0
      };

      // Simulate being stuck for more than maxStuckFrames
      for (let i = 0; i <= calculator.maxStuckFrames; i++) {
        calculator.calculate(state);
      }

      expect(calculator.rewardBreakdown.stuck).toBeLessThan(0);
    });

    it('should reset stuck counter when moving', () => {
      const stuckState = {
        score: 0,
        lives: 3,
        playerX: 100,
        playerVelX: 0,
        playerVelY: 0,
        onVine: false,
        isDead: false,
        enemiesDefeated: 0,
        itemsCollected: 0
      };

      // Get stuck
      for (let i = 0; i < 30; i++) {
        calculator.calculate(stuckState);
      }

      // Start moving
      const movingState = {
        ...stuckState,
        playerVelX: 100,
        playerX: 150
      };
      calculator.calculate(movingState);

      expect(calculator.stuckFrames).toBe(0);
    });
  });

  describe('Vine Swing Bonus', () => {
    it('should give bonus when swinging on vine', () => {
      const state = {
        score: 0,
        lives: 3,
        playerX: 100,
        playerVelX: 100,
        playerVelY: 0,
        onVine: true,
        isDead: false,
        enemiesDefeated: 0,
        itemsCollected: 0
      };

      calculator.calculate(state);

      expect(calculator.rewardBreakdown.vine).toBe(AI_REWARDS.VINE_SWING_BONUS);
    });

    it('should not give bonus when on vine but not moving', () => {
      const state = {
        score: 0,
        lives: 3,
        playerX: 100,
        playerVelX: 0,
        playerVelY: 0,
        onVine: true,
        isDead: false,
        enemiesDefeated: 0,
        itemsCollected: 0
      };

      calculator.calculate(state);

      expect(calculator.rewardBreakdown.vine).toBe(0);
    });

    it('should not give bonus when moving but not on vine', () => {
      const state = {
        score: 0,
        lives: 3,
        playerX: 100,
        playerVelX: 100,
        playerVelY: 0,
        onVine: false,
        isDead: false,
        enemiesDefeated: 0,
        itemsCollected: 0
      };

      calculator.calculate(state);

      expect(calculator.rewardBreakdown.vine).toBe(0);
    });
  });

  describe('Episode Tracking', () => {
    it('should track episode reward', () => {
      const state = {
        score: 100,
        lives: 3,
        playerX: 100,
        playerVelX: 0,
        playerVelY: 0,
        onVine: false,
        isDead: false,
        enemiesDefeated: 1,
        itemsCollected: 1
      };

      calculator.calculate(state);

      expect(calculator.getEpisodeReward()).toBe(calculator.episodeReward);
    });

    it('should accumulate rewards across steps', () => {
      const state = {
        score: 100,
        lives: 3,
        playerX: 100,
        playerVelX: 0,
        playerVelY: 0,
        onVine: false,
        isDead: false,
        enemiesDefeated: 1,
        itemsCollected: 0
      };

      calculator.calculate(state);
      const firstReward = calculator.getEpisodeReward();

      state.score = 200;
      state.enemiesDefeated = 1;
      calculator.calculate(state);
      const secondReward = calculator.getEpisodeReward();

      expect(secondReward).toBeGreaterThan(firstReward);
    });
  });

  describe('Reward Breakdown', () => {
    it('should return copy of breakdown', () => {
      const breakdown = calculator.getBreakdown();
      breakdown.score = 999;

      expect(calculator.rewardBreakdown.score).toBe(0);
    });

    it('should track all reward types', () => {
      const state = {
        score: 100,
        lives: 2,
        playerX: 150,
        playerVelX: 0,
        playerVelY: 0,
        onVine: false,
        isDead: false,
        enemiesDefeated: 1,
        itemsCollected: 1
      };

      calculator.calculate(state);
      const breakdown = calculator.getBreakdown();

      expect(breakdown.score).toBeGreaterThan(0);
      expect(breakdown.enemyDefeated).toBeGreaterThan(0);
      expect(breakdown.itemCollected).toBeGreaterThan(0);
      expect(breakdown.progress).toBeGreaterThan(0);
      expect(breakdown.damage).toBeLessThan(0);
      expect(breakdown.time).toBeLessThan(0);
    });
  });

  describe('Custom Rewards', () => {
    it('should add custom reward to breakdown', () => {
      calculator.addCustomReward('score', 50);

      expect(calculator.rewardBreakdown.score).toBe(50);
      expect(calculator.episodeReward).toBe(50);
    });

    it('should accumulate custom rewards', () => {
      calculator.addCustomReward('enemyDefeated', 25);
      calculator.addCustomReward('enemyDefeated', 25);

      expect(calculator.rewardBreakdown.enemyDefeated).toBe(50);
    });
  });

  describe('Total Reward Calculation', () => {
    it('should sum all positive and negative rewards', () => {
      const state = {
        score: 100,
        lives: 2,
        playerX: 150,
        playerVelX: 0,
        playerVelY: 0,
        onVine: false,
        isDead: false,
        enemiesDefeated: 1,
        itemsCollected: 1
      };

      const reward = calculator.calculate(state);
      const breakdown = calculator.getBreakdown();

      const expectedTotal = 
        breakdown.score +
        breakdown.enemyDefeated +
        breakdown.itemCollected +
        breakdown.progress +
        breakdown.damage +
        breakdown.death +
        breakdown.time +
        breakdown.stuck +
        breakdown.vine;

      expect(reward).toBeCloseTo(expectedTotal);
    });

    it('should be negative when penalties outweigh rewards', () => {
      const state = {
        score: 0,
        lives: 0,
        playerX: 100,
        playerVelX: 0,
        playerVelY: 0,
        onVine: false,
        isDead: true,
        enemiesDefeated: 0,
        itemsCollected: 0
      };

      const reward = calculator.calculate(state);

      expect(reward).toBeLessThan(0);
    });
  });

  describe('Edge Cases', () => {
    it('should handle state with no changes', () => {
      calculator.previousScore = 50;
      calculator.previousLives = 3;
      calculator.previousX = 100;

      const state = {
        score: 50,
        lives: 3,
        playerX: 100,
        playerVelX: 0,
        playerVelY: 0,
        onVine: false,
        isDead: false,
        enemiesDefeated: 0,
        itemsCollected: 0
      };

      const reward = calculator.calculate(state);

      // Only time penalty should apply
      expect(reward).toBe(AI_REWARDS.TIME_PENALTY);
    });

    it('should handle simultaneous events', () => {
      const state = {
        score: 100,
        lives: 2,
        playerX: 150,
        playerVelX: 0,
        playerVelY: 0,
        onVine: false,
        isDead: false,
        enemiesDefeated: 2,
        itemsCollected: 3
      };

      const reward = calculator.calculate(state);

      expect(calculator.rewardBreakdown.score).toBeGreaterThan(0);
      expect(calculator.rewardBreakdown.damage).toBeLessThan(0);
      expect(calculator.rewardBreakdown.enemyDefeated).toBeGreaterThan(0);
      expect(calculator.rewardBreakdown.itemCollected).toBeGreaterThan(0);
    });

    it('should handle death with other rewards', () => {
      const state = {
        score: 200,
        lives: 0,
        playerX: 300,
        playerVelX: 0,
        playerVelY: 0,
        onVine: false,
        isDead: true,
        enemiesDefeated: 1,
        itemsCollected: 1
      };

      const reward = calculator.calculate(state);

      // Death penalty should dominate
      expect(reward).toBeLessThan(0);
    });
  });

  describe('Multiple Calculations', () => {
    it('should track previous state between calculations', () => {
      const state1 = {
        score: 100,
        lives: 3,
        playerX: 200,
        playerVelX: 0,
        playerVelY: 0,
        onVine: false,
        isDead: false,
        enemiesDefeated: 0,
        itemsCollected: 0
      };

      calculator.calculate(state1);

      const state2 = {
        score: 150,
        lives: 3,
        playerX: 250,
        playerVelX: 0,
        playerVelY: 0,
        onVine: false,
        isDead: false,
        enemiesDefeated: 0,
        itemsCollected: 0
      };

      calculator.calculate(state2);

      // First calculation: score went from 0 to 100 = 1.0
      // Second calculation: score went from 100 to 150 = 0.5
      // Total = 1.5
      expect(calculator.rewardBreakdown.score).toBeCloseTo(
        100 * AI_REWARDS.SCORE_GAIN + 50 * AI_REWARDS.SCORE_GAIN
      );
    });
  });
});

export default {};
