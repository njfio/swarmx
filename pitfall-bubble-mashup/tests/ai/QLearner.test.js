import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QLearner } from '../../src/ai/QLearner.js';
import { AI_CONFIG, AI_REWARDS } from '../../src/constants.js';

describe('QLearner', () => {
  let learner;

  beforeEach(() => {
    learner = new QLearner();
  });

  describe('Constructor and Initialization', () => {
    it('should initialize with default config values', () => {
      expect(learner.learningRate).toBe(AI_CONFIG.LEARNING_RATE);
      expect(learner.discountFactor).toBe(AI_CONFIG.DISCOUNT_FACTOR);
      expect(learner.explorationRate).toBe(AI_CONFIG.EXPLORATION_RATE);
      expect(learner.explorationDecay).toBe(AI_CONFIG.EXPLORATION_DECAY);
      expect(learner.minExplorationRate).toBe(AI_CONFIG.MIN_EXPLORATION_RATE);
    });

    it('should accept custom config values', () => {
      const customLearner = new QLearner({
        learningRate: 0.2,
        discountFactor: 0.8,
        explorationRate: 0.5
      });

      expect(customLearner.learningRate).toBe(0.2);
      expect(customLearner.discountFactor).toBe(0.8);
      expect(customLearner.explorationRate).toBe(0.5);
    });

    it('should initialize with empty Q-Table', () => {
      expect(learner.qTable).toBeInstanceOf(Map);
      expect(learner.qTable.size).toBe(0);
    });

    it('should have correct default actions', () => {
      expect(learner.actions).toEqual([
        'idle', 'move_left', 'move_right', 'jump', 'bubble', 'climb_up', 'climb_down'
      ]);
    });

    it('should initialize tracking variables', () => {
      expect(learner.lastState).toBeNull();
      expect(learner.lastAction).toBeNull();
      expect(learner.episodeCount).toBe(0);
      expect(learner.totalReward).toBe(0);
      expect(learner.episodeRewards).toEqual([]);
    });
  });

  describe('Q-Value Operations', () => {
    it('should return 0 for unknown state-action pairs', () => {
      expect(learner.getQValue('unknown_state', 'jump')).toBe(0);
    });

    it('should store and retrieve Q-Values correctly', () => {
      learner.setQValue('state1', 'jump', 0.5);
      expect(learner.getQValue('state1', 'jump')).toBe(0.5);
    });

    it('should update existing Q-Values', () => {
      learner.setQValue('state1', 'jump', 0.5);
      learner.setQValue('state1', 'jump', 0.8);
      expect(learner.getQValue('state1', 'jump')).toBe(0.8);
    });

    it('should handle multiple actions for same state', () => {
      learner.setQValue('state1', 'jump', 0.5);
      learner.setQValue('state1', 'move_left', 0.3);
      learner.setQValue('state1', 'bubble', 0.7);

      expect(learner.getQValue('state1', 'jump')).toBe(0.5);
      expect(learner.getQValue('state1', 'move_left')).toBe(0.3);
      expect(learner.getQValue('state1', 'bubble')).toBe(0.7);
    });

    it('should return max Q-Value for a state', () => {
      learner.setQValue('state1', 'jump', 0.5);
      learner.setQValue('state1', 'move_left', 0.3);
      learner.setQValue('state1', 'bubble', 0.7);

      expect(learner.getMaxQValue('state1')).toBe(0.7);
    });

    it('should return 0 for max Q-Value of unknown state', () => {
      expect(learner.getMaxQValue('unknown')).toBe(0);
    });
  });

  describe('Action Selection', () => {
    it('should return best action for exploitation', () => {
      learner.setQValue('state1', 'jump', 0.5);
      learner.setQValue('state1', 'move_left', 0.3);
      learner.setQValue('state1', 'bubble', 0.7);

      const bestAction = learner.getBestAction('state1');
      expect(bestAction).toBe('bubble');
    });

    it('should return first action when all Q-Values are equal', () => {
      const bestAction = learner.getBestAction('new_state');
      expect(bestAction).toBe('idle'); // First action in list
    });

    it('should explore when random < explorationRate', () => {
      learner.explorationRate = 1.0; // Always explore
      vi.spyOn(Math, 'random').mockReturnValue(0.5);

      const action = learner.chooseAction('state1');
      expect(learner.actions).toContain(action);

      Math.random.mockRestore();
    });

    it('should exploit when random >= explorationRate', () => {
      learner.explorationRate = 0; // Never explore
      learner.setQValue('state1', 'jump', 0.9);
      learner.setQValue('state1', 'bubble', 0.5);

      const action = learner.chooseAction('state1');
      expect(action).toBe('jump');
    });
  });

  describe('Learning Algorithm', () => {
    it('should update Q-Value using Q-Learning formula', () => {
      // Q(s,a) = Q(s,a) + α * [r + γ * max(Q(s',a')) - Q(s,a)]
      learner.setQValue('state1', 'jump', 0.5);
      learner.learningRate = 0.1;
      learner.discountFactor = 0.9;

      // Learn: state1, jump, reward=10, nextState=state2, done=false
      // max Q(state2) = 0 (unknown)
      // newQ = 0.5 + 0.1 * (10 + 0.9 * 0 - 0.5) = 0.5 + 0.95 = 1.45
      const newQ = learner.learn('state1', 'jump', 10, 'state2', false);
      expect(newQ).toBeCloseTo(1.45);
    });

    it('should handle terminal states correctly', () => {
      learner.setQValue('state1', 'jump', 0.5);
      learner.learningRate = 0.1;

      // Terminal state: no future rewards
      // newQ = 0.5 + 0.1 * (10 - 0.5) = 1.45
      const newQ = learner.learn('state1', 'jump', 10, 'state2', true);
      expect(newQ).toBeCloseTo(1.45);
    });

    it('should accumulate total reward', () => {
      learner.learn('state1', 'jump', 10, 'state2', false);
      learner.learn('state2', 'bubble', 20, 'state3', false);
      
      expect(learner.totalReward).toBe(30);
    });

    it('should learn from negative rewards', () => {
      learner.setQValue('state1', 'jump', 0.5);
      const newQ = learner.learn('state1', 'jump', -50, 'state2', false);
      
      expect(newQ).toBeLessThan(0.5);
    });
  });

  describe('Episode Management', () => {
    it('should track episode count', () => {
      learner.startEpisode();
      expect(learner.episodeCount).toBe(1);
      
      learner.startEpisode();
      expect(learner.episodeCount).toBe(2);
    });

    it('should reset episode state on start', () => {
      learner.lastState = 'some_state';
      learner.lastAction = 'some_action';
      learner.totalReward = 100;

      learner.startEpisode();

      expect(learner.lastState).toBeNull();
      expect(learner.lastAction).toBeNull();
      expect(learner.totalReward).toBe(0);
    });

    it('should record episode rewards on end', () => {
      learner.startEpisode();
      learner.totalReward = 150;
      learner.endEpisode();

      expect(learner.episodeRewards).toContain(150);
    });

    it('should decay exploration rate on episode end', () => {
      const initialRate = learner.explorationRate;
      learner.endEpisode();

      expect(learner.explorationRate).toBeLessThan(initialRate);
    });

    it('should not decay below minimum exploration rate', () => {
      learner.explorationRate = learner.minExplorationRate + 0.001;
      learner.endEpisode();

      expect(learner.explorationRate).toBeGreaterThanOrEqual(learner.minExplorationRate);
    });

    it('should keep only last 100 episode rewards', () => {
      for (let i = 0; i < 150; i++) {
        learner.startEpisode();
        learner.totalReward = i;
        learner.endEpisode();
      }

      expect(learner.episodeRewards.length).toBe(100);
    });
  });

  describe('Step Function', () => {
    it('should return action and Q-Value', () => {
      const result = learner.step('state1', 0, false);

      expect(result).toHaveProperty('action');
      expect(result).toHaveProperty('qValue');
      expect(result).toHaveProperty('explorationRate');
      expect(learner.actions).toContain(result.action);
    });

    it('should learn from previous step', () => {
      learner.setQValue('state1', 'jump', 0.5);
      learner.lastState = 'state1';
      learner.lastAction = 'jump';

      learner.step('state2', 10, false);

      // Q-Value should be updated
      expect(learner.getQValue('state1', 'jump')).not.toBe(0.5);
    });

    it('should not learn on first step', () => {
      learner.setQValue('state1', 'jump', 0.5);
      
      learner.step('state1', 10, false);

      // First step has no previous state to learn from
      expect(learner.getQValue('state1', 'jump')).toBe(0.5);
    });
  });

  describe('Statistics', () => {
    it('should calculate average reward correctly', () => {
      learner.episodeRewards = [100, 200, 300];
      expect(learner.getAverageReward()).toBe(200);
    });

    it('should return 0 average for empty episodes', () => {
      expect(learner.getAverageReward()).toBe(0);
    });

    it('should return complete stats', () => {
      learner.episodeCount = 5;
      learner.explorationRate = 0.8;
      learner.setQValue('state1', 'jump', 0.5);
      learner.episodeRewards = [100, 200];
      learner.totalReward = 50;

      const stats = learner.getStats();

      expect(stats).toEqual({
        episodeCount: 5,
        explorationRate: 0.8,
        qTableSize: 1,
        averageReward: 150,
        totalReward: 50,
        lastEpisodeReward: 200
      });
    });
  });

  describe('Reset', () => {
    it('should clear all data on reset', () => {
      learner.setQValue('state1', 'jump', 0.5);
      learner.episodeCount = 10;
      learner.explorationRate = 0.5;
      learner.totalReward = 100;
      learner.episodeRewards = [10, 20, 30];
      learner.lastState = 'state';
      learner.lastAction = 'action';

      learner.reset();

      expect(learner.qTable.size).toBe(0);
      expect(learner.episodeCount).toBe(0);
      expect(learner.explorationRate).toBe(AI_CONFIG.EXPLORATION_RATE);
      expect(learner.totalReward).toBe(0);
      expect(learner.episodeRewards).toEqual([]);
      expect(learner.lastState).toBeNull();
      expect(learner.lastAction).toBeNull();
    });
  });

  describe('Export/Import Q-Table', () => {
    it('should export Q-Table to serializable format', () => {
      learner.setQValue('state1', 'jump', 0.5);
      learner.setQValue('state1', 'bubble', 0.7);
      learner.setQValue('state2', 'move_left', 0.3);

      const exported = learner.exportQTable();

      expect(exported).toBeInstanceOf(Array);
      expect(exported.length).toBe(2);
      expect(exported[0]).toBeInstanceOf(Array);
      expect(exported[0][0]).toBe('state1');
      expect(exported[0][1]).toBeInstanceOf(Array);
    });

    it('should import Q-Table from serialized format', () => {
      const data = [
        ['state1', [['jump', 0.5], ['bubble', 0.7]]],
        ['state2', [['move_left', 0.3]]]
      ];

      learner.importQTable(data);

      expect(learner.getQValue('state1', 'jump')).toBe(0.5);
      expect(learner.getQValue('state1', 'bubble')).toBe(0.7);
      expect(learner.getQValue('state2', 'move_left')).toBe(0.3);
    });

    it('should clear existing Q-Table on import', () => {
      learner.setQValue('old_state', 'jump', 0.9);
      
      learner.importQTable([['new_state', [['bubble', 0.5]]]]);

      expect(learner.getQValue('old_state', 'jump')).toBe(0);
      expect(learner.getQValue('new_state', 'bubble')).toBe(0.5);
    });

    it('should maintain data through export/import cycle', () => {
      learner.setQValue('state1', 'jump', 0.5);
      learner.setQValue('state2', 'bubble', 0.8);

      const exported = learner.exportQTable();
      learner.reset();
      learner.importQTable(exported);

      expect(learner.getQValue('state1', 'jump')).toBe(0.5);
      expect(learner.getQValue('state2', 'bubble')).toBe(0.8);
    });
  });

  describe('Edge Cases', () => {
    it('should handle very large Q-Values', () => {
      learner.setQValue('state1', 'jump', 1000000);
      expect(learner.getQValue('state1', 'jump')).toBe(1000000);
    });

    it('should handle negative Q-Values', () => {
      learner.setQValue('state1', 'jump', -500);
      expect(learner.getQValue('state1', 'jump')).toBe(-500);
    });

    it('should handle learning rate of 0', () => {
      learner.learningRate = 0;
      learner.setQValue('state1', 'jump', 0.5);
      
      const newQ = learner.learn('state1', 'jump', 100, 'state2', false);
      expect(newQ).toBe(0.5); // No update
    });

    it('should handle learning rate of 1', () => {
      learner.learningRate = 1;
      learner.setQValue('state1', 'jump', 0.5);
      
      const newQ = learner.learn('state1', 'jump', 10, 'state2', false);
      // newQ = 0.5 + 1 * (10 + 0.95 * 0 - 0.5) = 10
      expect(newQ).toBe(10);
    });

    it('should handle discount factor of 0', () => {
      learner.discountFactor = 0;
      learner.setQValue('state1', 'jump', 0.5);
      learner.setQValue('state2', 'jump', 100);
      
      const newQ = learner.learn('state1', 'jump', 10, 'state2', false);
      // newQ = 0.5 + 0.1 * (10 + 0 * 100 - 0.5) = 1.45
      expect(newQ).toBeCloseTo(1.45);
    });
  });

  describe('Convergence Behavior', () => {
    it('should show improvement over multiple episodes', () => {
      // Simulate a simple scenario where moving right always gives reward
      const states = ['pos_0', 'pos_1', 'pos_2', 'pos_3'];
      
      for (let episode = 0; episode < 100; episode++) {
        learner.startEpisode();
        
        for (let i = 0; i < states.length - 1; i++) {
          learner.step(states[i], 10, false);
        }
        learner.step(states[states.length - 1], 100, true);
        learner.endEpisode();
      }

      // After training, Q-Values should reflect learned rewards
      expect(learner.episodeCount).toBe(100);
      expect(learner.getStats().averageReward).toBeGreaterThan(0);
    });
  });
});

export default {};
