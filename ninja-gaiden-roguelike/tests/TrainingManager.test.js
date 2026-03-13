/**
 * TrainingManager.test.js
 * Unit tests for the TrainingManager class
 */

import { TrainingManager, TrainingMode, TrainingState, getTrainingManager, resetTrainingManager } from '../src/ai/TrainingManager';
import { DQNAgent } from '../src/ai/DQNAgent';
import { StateEncoder } from '../src/ai/StateEncoder';
import { RewardFunction } from '../src/ai/RewardFunction';
import { saveManager } from '../src/utils/SaveManager';

// Mock dependencies
jest.mock('../src/ai/DQNAgent');
jest.mock('../src/ai/StateEncoder');
jest.mock('../src/ai/RewardFunction');
jest.mock('../src/utils/SaveManager');
jest.mock('../src/game/config', () => ({
  GameConfig: {
    ai: {
      stateSize: 20,
      actionSize: 5,
      batchSize: 32,
      frameSkip: 4
    },
    width: 800,
    height: 600
  }
}));

describe('TrainingManager', () => {
  let trainingManager;
  let mockAgent;
  let mockStateEncoder;
  let mockRewardFunction;
  let mockGameScene;

  beforeEach(() => {
    // Reset singleton
    resetTrainingManager();
    
    // Create mocks
    mockAgent = {
      selectAction: jest.fn().mockReturnValue(1),
      remember: jest.fn(),
      train: jest.fn().mockReturnValue(0.5),
      save: jest.fn().mockResolvedValue(true),
      load: jest.fn().mockResolvedValue(true),
      reset: jest.fn(),
      dispose: jest.fn(),
      memory: [],
      batchSize: 32,
      epsilon: 0.5,
      lastLoss: 0.1,
      getStats: jest.fn().mockReturnValue({
        epsilon: 0.5,
        memorySize: 100,
        trainStep: 50,
        episodeCount: 10,
        lastLoss: 0.1
      })
    };
    
    mockStateEncoder = {
      encode: jest.fn().mockReturnValue(new Float32Array(20))
    };
    
    mockRewardFunction = {
      calculate: jest.fn().mockReturnValue(1.5),
      reset: jest.fn(),
      getEpisodeStats: jest.fn().mockReturnValue({
        totalReward: 100,
        frames: 500,
        scoreGained: 50
      })
    };
    
    mockGameScene = {
      getGameState: jest.fn().mockReturnValue({
        player: { x: 100, y: 200, hp: 80 },
        enemies: [],
        items: [],
        score: 100,
        currentLevel: 1
      }),
      applyAIAction: jest.fn(),
      resetEpisode: jest.fn(),
      isEpisodeDone: jest.fn().mockReturnValue(false),
      getEpisodeStats: jest.fn().mockReturnValue({
        score: 100,
        level: 1,
        playerHP: 80,
        enemiesAlive: 0
      }),
      onEpisodeEnd: jest.fn(),
      onStepComplete: jest.fn(),
      disableRendering: jest.fn(),
      enableFastMode: jest.fn(),
      enableFullRendering: jest.fn()
    };
    
    // Setup constructor mocks
    DQNAgent.mockImplementation(() => mockAgent);
    StateEncoder.mockImplementation(() => mockStateEncoder);
    RewardFunction.mockImplementation(() => mockRewardFunction);
    
    // Mock saveManager
    saveManager.saveModel = jest.fn().mockResolvedValue(true);
    saveManager.loadModel = jest.fn().mockResolvedValue(null);
    saveManager.saveTrainingMetrics = jest.fn().mockResolvedValue(true);
    saveManager.loadTrainingMetrics = jest.fn().mockResolvedValue(null);
    saveManager.saveExperienceBuffer = jest.fn().mockResolvedValue(true);
    saveManager.loadExperienceBuffer = jest.fn().mockResolvedValue(null);
  });

  afterEach(() => {
    if (trainingManager) {
      trainingManager.dispose();
    }
    jest.clearAllMocks();
  });

  describe('Initialization', () => {
    test('should initialize with default config', () => {
      trainingManager = new TrainingManager();
      
      expect(trainingManager.config.maxEpisodes).toBe(1000);
      expect(trainingManager.config.frameSkip).toBe(4);
      expect(trainingManager.state).toBe(TrainingState.IDLE);
    });

    test('should initialize with custom config', () => {
      const config = {
        maxEpisodes: 500,
        frameSkip: 2,
        saveInterval: 50
      };
      
      trainingManager = new TrainingManager(config);
      
      expect(trainingManager.config.maxEpisodes).toBe(500);
      expect(trainingManager.config.frameSkip).toBe(2);
      expect(trainingManager.config.saveInterval).toBe(50);
    });

    test('should create AI components on initialize', async () => {
      trainingManager = new TrainingManager();
      await trainingManager.initialize();
      
      expect(DQNAgent).toHaveBeenCalled();
      expect(StateEncoder).toHaveBeenCalled();
      expect(RewardFunction).toHaveBeenCalled();
      expect(trainingManager.agent).toBe(mockAgent);
      expect(trainingManager.stateEncoder).toBe(mockStateEncoder);
      expect(trainingManager.rewardFunction).toBe(mockRewardFunction);
    });

    test('should try to load existing model on initialize', async () => {
      trainingManager = new TrainingManager({ modelName: 'test_model' });
      await trainingManager.initialize();
      
      expect(mockAgent.load).toHaveBeenCalledWith('test_model');
    });
  });

  describe('Training Lifecycle', () => {
    test('should start training', async () => {
      trainingManager = new TrainingManager();
      await trainingManager.initialize();
      trainingManager.connectToGameScene(mockGameScene);
      
      await trainingManager.startTraining();
      
      expect(trainingManager.state).toBe(TrainingState.RUNNING);
      expect(trainingManager.currentEpisode).toBe(1);
      expect(mockGameScene.resetEpisode).toHaveBeenCalled();
    });

    test('should not start training without GameScene', async () => {
      trainingManager = new TrainingManager();
      await trainingManager.initialize();
      
      await expect(trainingManager.startTraining()).rejects.toThrow('No GameScene connected');
    });

    test('should stop training', async () => {
      trainingManager = new TrainingManager();
      await trainingManager.initialize();
      trainingManager.connectToGameScene(mockGameScene);
      
      await trainingManager.startTraining();
      await trainingManager.stopTraining();
      
      expect(trainingManager.state).toBe(TrainingState.IDLE);
      expect(mockAgent.save).toHaveBeenCalled();
    });

    test('should pause and resume training', async () => {
      trainingManager = new TrainingManager();
      await trainingManager.initialize();
      trainingManager.connectToGameScene(mockGameScene);
      
      await trainingManager.startTraining();
      trainingManager.pauseTraining();
      
      expect(trainingManager.state).toBe(TrainingState.PAUSED);
      
      trainingManager.resumeTraining();
      
      expect(trainingManager.state).toBe(TrainingState.RUNNING);
    });
  });

  describe('Update Loop', () => {
    test('should process update when training is running', async () => {
      trainingManager = new TrainingManager({ frameSkip: 1 });
      await trainingManager.initialize();
      trainingManager.connectToGameScene(mockGameScene);
      
      await trainingManager.startTraining();
      
      // Mock getCurrentState
      trainingManager.getCurrentState = jest.fn().mockReturnValue(new Float32Array(20));
      
      trainingManager.update(16);
      
      expect(mockStateEncoder.encode).toHaveBeenCalledWith(mockGameScene);
      expect(mockAgent.selectAction).toHaveBeenCalled();
      expect(mockGameScene.applyAIAction).toHaveBeenCalled();
      expect(mockRewardFunction.calculate).toHaveBeenCalled();
    });

    test('should skip update when not running', () => {
      trainingManager = new TrainingManager();
      trainingManager.state = TrainingState.IDLE;
      
      trainingManager.update(16);
      
      expect(mockStateEncoder.encode).not.toHaveBeenCalled();
    });

    test('should handle frame skipping', async () => {
      trainingManager = new TrainingManager({ frameSkip: 3 });
      await trainingManager.initialize();
      trainingManager.connectToGameScene(mockGameScene);
      
      await trainingManager.startTraining();
      trainingManager.getCurrentState = jest.fn().mockReturnValue(new Float32Array(20));
      
      // First update - should not select action (frame skip counter = 1)
      trainingManager.update(16);
      expect(mockAgent.selectAction).not.toHaveBeenCalled();
      
      // Second update - should not select action (frame skip counter = 2)
      trainingManager.update(16);
      expect(mockAgent.selectAction).not.toHaveBeenCalled();
      
      // Third update - should select action (frame skip counter = 3)
      trainingManager.update(16);
      expect(mockAgent.selectAction).toHaveBeenCalled();
    });
  });

  describe('Episode Management', () => {
    test('should end episode when done', async () => {
      trainingManager = new TrainingManager({ maxEpisodes: 2 });
      await trainingManager.initialize();
      trainingManager.connectToGameScene(mockGameScene);
      
      await trainingManager.startTraining();
      
      // Mock episode done
      mockGameScene.isEpisodeDone.mockReturnValue(true);
      
      trainingManager.update(16);
      
      // Should have ended episode and started new one
      expect(mockGameScene.resetEpisode).toHaveBeenCalledTimes(2);
    });

    test('should track episode metrics', async () => {
      trainingManager = new TrainingManager();
      await trainingManager.initialize();
      trainingManager.connectToGameScene(mockGameScene);
      
      await trainingManager.startTraining();
      
      // Simulate some steps
      trainingManager.episodeReward = 50;
      trainingManager.episodeSteps = 100;
      
      trainingManager.endEpisode();
      
      expect(trainingManager.metrics.episodeRewards).toContain(50);
      expect(trainingManager.metrics.episodeLengths).toContain(100);
      expect(trainingManager.metrics.episodeScores).toContain(100);
    });

    test('should update best performance', async () => {
      trainingManager = new TrainingManager();
      await trainingManager.initialize();
      trainingManager.connectToGameScene(mockGameScene);
      
      await trainingManager.startTraining();
      
      trainingManager.episodeReward = 200;
      trainingManager.endEpisode();
      
      expect(trainingManager.metrics.bestReward).toBe(200);
    });
  });

  describe('State and Action', () => {
    test('should encode game state', async () => {
      trainingManager = new TrainingManager();
      await trainingManager.initialize();
      trainingManager.connectToGameScene(mockGameScene);
      
      const state = trainingManager.getCurrentState();
      
      expect(mockStateEncoder.encode).toHaveBeenCalledWith(mockGameScene);
      expect(state).toBeInstanceOf(Float32Array);
    });

    test('should select action using agent', async () => {
      trainingManager = new TrainingManager();
      await trainingManager.initialize();
      
      const state = new Float32Array(20);
      const action = trainingManager.selectAction(state);
      
      expect(mockAgent.selectAction).toHaveBeenCalledWith(state);
      expect(action).toBe(1);
    });

    test('should apply action to game scene', async () => {
      trainingManager = new TrainingManager();
      await trainingManager.initialize();
      trainingManager.connectToGameScene(mockGameScene);
      
      trainingManager.applyAction(1); // MOVE_LEFT
      
      expect(mockGameScene.applyAIAction).toHaveBeenCalledWith({
        moveLeft: true,
        moveRight: false,
        jump: false,
        attack: false,
        useAbility: false
      });
    });
  });

  describe('Persistence', () => {
    test('should save model', async () => {
      trainingManager = new TrainingManager({ modelName: 'test_save' });
      await trainingManager.initialize();
      
      const result = await trainingManager.saveModel();
      
      expect(mockAgent.save).toHaveBeenCalledWith('test_save');
      expect(saveManager.saveTrainingMetrics).toHaveBeenCalled();
      expect(result).toBe(true);
    });

    test('should load model', async () => {
      trainingManager = new TrainingManager({ modelName: 'test_load' });
      await trainingManager.initialize();
      
      const result = await trainingManager.loadModel();
      
      expect(mockAgent.load).toHaveBeenCalledWith('test_load');
      expect(result).toBe(true);
    });

    test('should export model as JSON', async () => {
      mockAgent.model = {
        getWeights: jest.fn().mockReturnValue([
          { arraySync: jest.fn().mockReturnValue([[1, 2], [3, 4]]) }
        ])
      };
      
      trainingManager = new TrainingManager();
      await trainingManager.initialize();
      
      const json = await trainingManager.exportModel();
      const parsed = JSON.parse(json);
      
      expect(parsed.weights).toBeDefined();
      expect(parsed.config).toBeDefined();
      expect(parsed.trainingState).toBeDefined();
    });
  });

  describe('Metrics', () => {
    test('should return current metrics', async () => {
      trainingManager = new TrainingManager();
      await trainingManager.initialize();
      trainingManager.connectToGameScene(mockGameScene);
      
      await trainingManager.startTraining();
      
      trainingManager.currentEpisode = 5;
      trainingManager.totalSteps = 1000;
      trainingManager.episodeReward = 25;
      
      const metrics = trainingManager.getMetrics();
      
      expect(metrics.currentEpisode).toBe(5);
      expect(metrics.totalSteps).toBe(1000);
      expect(metrics.episodeReward).toBe(25);
      expect(metrics.epsilon).toBe(0.5);
    });

    test('should reset metrics', async () => {
      trainingManager = new TrainingManager();
      await trainingManager.initialize();
      
      trainingManager.metrics.episodeRewards = [10, 20, 30];
      trainingManager.metrics.bestReward = 30;
      
      trainingManager.resetMetrics();
      
      expect(trainingManager.metrics.episodeRewards).toHaveLength(0);
      expect(trainingManager.metrics.bestReward).toBe(-Infinity);
    });
  });

  describe('Training Modes', () => {
    test('should set training mode', async () => {
      trainingManager = new TrainingManager();
      await trainingManager.initialize();
      trainingManager.connectToGameScene(mockGameScene);
      
      trainingManager.setMode(TrainingMode.HEADLESS);
      
      expect(trainingManager.config.mode).toBe(TrainingMode.HEADLESS);
      expect(mockGameScene.disableRendering).toHaveBeenCalled();
    });

    test('should switch between modes', async () => {
      trainingManager = new TrainingManager();
      await trainingManager.initialize();
      trainingManager.connectToGameScene(mockGameScene);
      
      trainingManager.setMode(TrainingMode.FAST);
      expect(mockGameScene.enableFastMode).toHaveBeenCalled();
      
      trainingManager.setMode(TrainingMode.VISUAL);
      expect(mockGameScene.enableFullRendering).toHaveBeenCalled();
    });
  });

  describe('Singleton Pattern', () => {
    test('should return same instance', () => {
      const instance1 = getTrainingManager();
      const instance2 = getTrainingManager();
      
      expect(instance1).toBe(instance2);
    });

    test('should reset singleton', () => {
      const instance1 = getTrainingManager();
      resetTrainingManager();
      const instance2 = getTrainingManager();
      
      expect(instance1).not.toBe(instance2);
    });
  });

  describe('Cleanup', () => {
    test('should dispose resources', async () => {
      trainingManager = new TrainingManager();
      await trainingManager.initialize();
      
      trainingManager.dispose();
      
      expect(mockAgent.dispose).toHaveBeenCalled();
      expect(trainingManager.agent).toBeNull();
      expect(trainingManager.stateEncoder).toBeNull();
      expect(trainingManager.rewardFunction).toBeNull();
    });
  });
});
