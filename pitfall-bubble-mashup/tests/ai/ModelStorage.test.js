import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ModelStorage } from '../../src/ai/ModelStorage.js';

// Mock localStorage for Node environment
const localStorageMock = {
  store: {},
  getItem: vi.fn((key) => localStorageMock.store[key] || null),
  setItem: vi.fn((key, value) => {
    localStorageMock.store[key] = value;
  }),
  removeItem: vi.fn((key) => {
    delete localStorageMock.store[key];
  }),
  clear: vi.fn(() => {
    localStorageMock.store = {};
  })
};

Object.defineProperty(global, 'localStorage', {
  value: localStorageMock,
  writable: true
});

// Mock Blob and URL for exportToFile tests
global.Blob = class Blob {
  constructor(parts, options) {
    this.parts = parts;
    this.options = options;
    this.size = parts.join('').length;
  }
};

global.URL.createObjectURL = vi.fn(() => 'blob:mock-url');
global.URL.revokeObjectURL = vi.fn();

// Mock document for exportToFile tests
global.document = {
  createElement: vi.fn(() => ({
    href: '',
    download: '',
    click: vi.fn()
  })),
  body: {
    appendChild: vi.fn(),
    removeChild: vi.fn()
  }
};

describe('ModelStorage', () => {
  let modelStorage;
  let mockQLearner;
  let mockStats;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorageMock.store = {};
    localStorageMock.getItem.mockClear();
    localStorageMock.setItem.mockClear();
    localStorageMock.removeItem.mockClear();
    localStorageMock.clear.mockClear();

    modelStorage = new ModelStorage();

    // Mock QLearner
    mockQLearner = {
      exportQTable: vi.fn(() => [
        ['state1', [['jump', 0.5], ['bubble', 0.7]]],
        ['state2', [['move_left', 0.3]]]
      ]),
      qTable: new Map([
        ['state1', new Map([['jump', 0.5], ['bubble', 0.7]])],
        ['state2', new Map([['move_left', 0.3]])]
      ]),
      episodeCount: 100,
      explorationRate: 0.5,
      episodeRewards: [100, 200, 300]
    };

    mockStats = {
      averageReward: 150,
      bestReward: 300,
      totalTrainingTime: 60000
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('Constructor and Initialization', () => {
    it('should check storage availability', () => {
      expect(modelStorage.storageAvailable).toBe(true);
    });

    it('should detect unavailable storage', () => {
      // Temporarily make localStorage throw
      const originalSetItem = localStorageMock.setItem;
      localStorageMock.setItem = vi.fn(() => {
        throw new Error('Quota exceeded');
      });

      const storage = new ModelStorage();
      expect(storage.storageAvailable).toBe(false);

      localStorageMock.setItem = originalSetItem;
    });
  });

  describe('Save', () => {
    it('should save model to localStorage', () => {
      const result = modelStorage.save({ qLearner: mockQLearner, stats: mockStats });
      
      expect(result).toBe(true);
      expect(localStorageMock.setItem).toHaveBeenCalledTimes(1);
      expect(localStorageMock.setItem).toHaveBeenCalledWith(
        'pitfall_bubble_ai_model',
        expect.any(String)
      );
    });

    it('should return false when storage not available', () => {
      modelStorage.storageAvailable = false;
      const result = modelStorage.save({ qLearner: mockQLearner, stats: mockStats });
      
      expect(result).toBe(false);
      expect(localStorageMock.setItem).not.toHaveBeenCalled();
    });

    it('should include version in saved model', () => {
      modelStorage.save({ qLearner: mockQLearner, stats: mockStats });
      
      const savedData = JSON.parse(localStorageMock.setItem.mock.calls[0][1]);
      expect(savedData.version).toBe('1.0.0');
    });

    it('should include timestamp in saved model', () => {
      const mockDate = 1234567890;
      vi.spyOn(Date, 'now').mockReturnValue(mockDate);
      
      modelStorage.save({ qLearner: mockQLearner, stats: mockStats });
      
      const savedData = JSON.parse(localStorageMock.setItem.mock.calls[0][1]);
      expect(savedData.timestamp).toBe(mockDate);
    });

    it('should include Q-Table in saved model', () => {
      modelStorage.save({ qLearner: mockQLearner, stats: mockStats });
      
      const savedData = JSON.parse(localStorageMock.setItem.mock.calls[0][1]);
      expect(savedData.qTable).toEqual([
        ['state1', [['jump', 0.5], ['bubble', 0.7]]],
        ['state2', [['move_left', 0.3]]]
      ]);
    });

    it('should include episode count in saved model', () => {
      modelStorage.save({ qLearner: mockQLearner, stats: mockStats });
      
      const savedData = JSON.parse(localStorageMock.setItem.mock.calls[0][1]);
      expect(savedData.episodeCount).toBe(100);
    });

    it('should include exploration rate in saved model', () => {
      modelStorage.save({ qLearner: mockQLearner, stats: mockStats });
      
      const savedData = JSON.parse(localStorageMock.setItem.mock.calls[0][1]);
      expect(savedData.explorationRate).toBe(0.5);
    });

    it('should include episode rewards in saved model', () => {
      modelStorage.save({ qLearner: mockQLearner, stats: mockStats });
      
      const savedData = JSON.parse(localStorageMock.setItem.mock.calls[0][1]);
      expect(savedData.episodeRewards).toEqual([100, 200, 300]);
    });

    it('should include stats in saved model', () => {
      modelStorage.save({ qLearner: mockQLearner, stats: mockStats });
      
      const savedData = JSON.parse(localStorageMock.setItem.mock.calls[0][1]);
      expect(savedData.stats).toEqual({
        averageReward: 150,
        bestReward: 300,
        totalTrainingTime: 60000
      });
    });

    it('should include checksum in saved model', () => {
      modelStorage.save({ qLearner: mockQLearner, stats: mockStats });
      
      const savedData = JSON.parse(localStorageMock.setItem.mock.calls[0][1]);
      expect(savedData.checksum).toBeDefined();
      expect(typeof savedData.checksum).toBe('string');
    });

    it('should handle save error', () => {
      localStorageMock.setItem.mockImplementation(() => {
        throw new Error('Storage error');
      });
      
      const result = modelStorage.save({ qLearner: mockQLearner, stats: mockStats });
      
      expect(result).toBe(false);
    });

    it('should handle quota exceeded error', () => {
      localStorageMock.setItem.mockImplementation(() => {
        const error = new Error('Quota exceeded');
        error.name = 'QuotaExceededError';
        throw error;
      });
      
      const clearSpy = vi.spyOn(modelStorage, 'clear');
      const result = modelStorage.save({ qLearner: mockQLearner, stats: mockStats });
      
      expect(clearSpy).toHaveBeenCalled();
      expect(result).toBe(false);
    });
  });

  describe('Load', () => {
    beforeEach(() => {
      // Pre-save a model
      modelStorage.save({ qLearner: mockQLearner, stats: mockStats });
      vi.clearAllMocks();
    });

    it('should load model from localStorage', () => {
      const model = modelStorage.load();
      
      expect(model).not.toBeNull();
      expect(localStorageMock.getItem).toHaveBeenCalledWith('pitfall_bubble_ai_model');
    });

    it('should return null when storage not available', () => {
      modelStorage.storageAvailable = false;
      const model = modelStorage.load();
      
      expect(model).toBeNull();
      expect(localStorageMock.getItem).not.toHaveBeenCalled();
    });

    it('should return null when no saved model', () => {
      localStorageMock.store = {};
      const model = modelStorage.load();
      
      expect(model).toBeNull();
    });

    it('should verify checksum on load', () => {
      // Corrupt the stored data
      const stored = JSON.parse(localStorageMock.store['pitfall_bubble_ai_model']);
      stored.checksum = 'invalid';
      localStorageMock.store['pitfall_bubble_ai_model'] = JSON.stringify(stored);
      
      const model = modelStorage.load();
      
      expect(model).toBeNull();
    });

    it('should handle invalid JSON', () => {
      localStorageMock.store['pitfall_bubble_ai_model'] = 'invalid json';
      
      const model = modelStorage.load();
      
      expect(model).toBeNull();
    });

    it('should load version correctly', () => {
      const model = modelStorage.load();
      
      expect(model.version).toBe('1.0.0');
    });

    it('should load timestamp correctly', () => {
      const model = modelStorage.load();
      
      expect(model.timestamp).toBeGreaterThan(0);
    });

    it('should load Q-Table correctly', () => {
      const model = modelStorage.load();
      
      expect(model.qTable).toEqual([
        ['state1', [['jump', 0.5], ['bubble', 0.7]]],
        ['state2', [['move_left', 0.3]]]
      ]);
    });

    it('should load episode count correctly', () => {
      const model = modelStorage.load();
      
      expect(model.episodeCount).toBe(100);
    });

    it('should load exploration rate correctly', () => {
      const model = modelStorage.load();
      
      expect(model.explorationRate).toBe(0.5);
    });

    it('should load episode rewards correctly', () => {
      const model = modelStorage.load();
      
      expect(model.episodeRewards).toEqual([100, 200, 300]);
    });

    it('should load stats correctly', () => {
      const model = modelStorage.load();
      
      expect(model.stats).toEqual({
        averageReward: 150,
        bestReward: 300,
        totalTrainingTime: 60000
      });
    });

    it('should handle version mismatch with warning', () => {
      const stored = JSON.parse(localStorageMock.store['pitfall_bubble_ai_model']);
      stored.version = '0.9.0';
      localStorageMock.store['pitfall_bubble_ai_model'] = JSON.stringify(stored);
      
      // Recalculate checksum for valid data
      const modelData = { ...stored };
      delete modelData.checksum;
      stored.checksum = modelStorage.calculateChecksum(modelData);
      localStorageMock.store['pitfall_bubble_ai_model'] = JSON.stringify(stored);
      
      const consoleSpy = vi.spyOn(console, 'warn');
      const model = modelStorage.load();
      
      expect(model).not.toBeNull();
      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('version mismatch'));
    });
  });

  describe('Clear', () => {
    it('should clear saved model', () => {
      // Save a model first
      modelStorage.save({ qLearner: mockQLearner, stats: mockStats });
      
      const result = modelStorage.clear();
      
      expect(result).toBe(true);
      expect(localStorageMock.removeItem).toHaveBeenCalledWith('pitfall_bubble_ai_model');
    });

    it('should return false when storage not available', () => {
      modelStorage.storageAvailable = false;
      const result = modelStorage.clear();
      
      expect(result).toBe(false);
      expect(localStorageMock.removeItem).not.toHaveBeenCalled();
    });

    it('should handle clear error', () => {
      localStorageMock.removeItem.mockImplementation(() => {
        throw new Error('Remove error');
      });
      
      const result = modelStorage.clear();
      
      expect(result).toBe(false);
    });
  });

  describe('Exists', () => {
    it('should return true when model exists', () => {
      localStorageMock.store['pitfall_bubble_ai_model'] = '{}';
      
      const result = modelStorage.exists();
      
      expect(result).toBe(true);
    });

    it('should return false when model does not exist', () => {
      const result = modelStorage.exists();
      
      expect(result).toBe(false);
    });

    it('should return false when storage not available', () => {
      modelStorage.storageAvailable = false;
      const result = modelStorage.exists();
      
      expect(result).toBe(false);
    });
  });

  describe('GetInfo', () => {
    beforeEach(() => {
      modelStorage.save({ qLearner: mockQLearner, stats: mockStats });
    });

    it('should return model info', () => {
      const info = modelStorage.getInfo();
      
      expect(info).not.toBeNull();
      expect(info.version).toBe('1.0.0');
      expect(info.episodeCount).toBe(100);
      expect(info.explorationRate).toBe(0.5);
      expect(info.qTableSize).toBe(2);
      expect(info.stats).toEqual({
        averageReward: 150,
        bestReward: 300,
        totalTrainingTime: 60000
      });
    });

    it('should return null when storage not available', () => {
      modelStorage.storageAvailable = false;
      const info = modelStorage.getInfo();
      
      expect(info).toBeNull();
    });

    it('should return null when no model exists', () => {
      localStorageMock.store = {};
      const info = modelStorage.getInfo();
      
      expect(info).toBeNull();
    });

    it('should handle parse error', () => {
      localStorageMock.store['pitfall_bubble_ai_model'] = 'invalid';
      const info = modelStorage.getInfo();
      
      expect(info).toBeNull();
    });
  });

  describe('CalculateChecksum', () => {
    it('should calculate consistent checksum', () => {
      const model = {
        version: '1.0.0',
        episodeCount: 100,
        qTable: [['state1', [['jump', 0.5]]]],
        timestamp: 1234567890
      };
      
      const checksum1 = modelStorage.calculateChecksum(model);
      const checksum2 = modelStorage.calculateChecksum(model);
      
      expect(checksum1).toBe(checksum2);
    });

    it('should produce different checksums for different data', () => {
      const model1 = {
        version: '1.0.0',
        episodeCount: 100,
        qTable: [['state1', [['jump', 0.5]]]],
        timestamp: 1234567890
      };
      
      const model2 = {
        version: '1.0.0',
        episodeCount: 101,
        qTable: [['state1', [['jump', 0.5]]]],
        timestamp: 1234567890
      };
      
      const checksum1 = modelStorage.calculateChecksum(model1);
      const checksum2 = modelStorage.calculateChecksum(model2);
      
      expect(checksum1).not.toBe(checksum2);
    });

    it('should handle null qTable', () => {
      const model = {
        version: '1.0.0',
        episodeCount: 100,
        qTable: null,
        timestamp: 1234567890
      };
      
      const checksum = modelStorage.calculateChecksum(model);
      
      expect(checksum).toBeDefined();
      expect(typeof checksum).toBe('string');
    });
  });

  describe('PruneQTable', () => {
    it('should prune Q-Table when too large', () => {
      // Create a large Q-Table
      const largeQLearner = {
        qTable: new Map(),
        exportQTable: vi.fn()
      };
      
      // Add 1000 entries
      for (let i = 0; i < 1000; i++) {
        const actions = new Map();
        for (let j = 0; j < 7; j++) {
          actions.set(`action_${j}`, Math.random() * 10);
        }
        largeQLearner.qTable.set(`state_${i}`, actions);
      }
      
      modelStorage.pruneQTable(largeQLearner);
      
      // Should keep only top 50%
      expect(largeQLearner.qTable.size).toBe(500);
    });

    it('should keep states with highest absolute Q-values', () => {
      const qLearner = {
        qTable: new Map(),
        exportQTable: vi.fn()
      };
      
      // Add 3 states with different Q-value magnitudes
      qLearner.qTable.set('low', new Map([['jump', 0.1], ['bubble', 0.2]]));
      qLearner.qTable.set('high', new Map([['jump', 10.0], ['bubble', 20.0]]));
      qLearner.qTable.set('medium', new Map([['jump', 5.0], ['bubble', 6.0]]));
      
      modelStorage.pruneQTable(qLearner);
      
      // Should keep high and medium (top 66%)
      expect(qLearner.qTable.has('high')).toBe(true);
      expect(qLearner.qTable.has('medium')).toBe(true);
      expect(qLearner.qTable.has('low')).toBe(false);
    });

    it('should handle empty Q-Table', () => {
      const qLearner = {
        qTable: new Map(),
        exportQTable: vi.fn()
      };
      
      modelStorage.pruneQTable(qLearner);
      
      expect(qLearner.qTable.size).toBe(0);
    });
  });

  describe('ExportToFile', () => {
    it('should create download link', () => {
      const mockLink = {
        href: '',
        download: '',
        click: vi.fn()
      };
      document.createElement.mockReturnValue(mockLink);
      
      modelStorage.exportToFile({ qLearner: mockQLearner, stats: mockStats });
      
      expect(document.createElement).toHaveBeenCalledWith('a');
      expect(mockLink.click).toHaveBeenCalled();
      expect(URL.createObjectURL).toHaveBeenCalled();
      expect(URL.revokeObjectURL).toHaveBeenCalled();
    });

    it('should set correct filename', () => {
      const mockLink = {
        href: '',
        download: '',
        click: vi.fn()
      };
      document.createElement.mockReturnValue(mockLink);
      
      modelStorage.exportToFile({ qLearner: mockQLearner, stats: mockStats });
      
      expect(mockLink.download).toBe('ai_model_episode_100.json');
    });
  });

  describe('ImportFromFile', () => {
    it('should import valid model file', async () => {
      const mockModel = {
        version: '1.0.0',
        qTable: [['state1', [['jump', 0.5]]]],
        episodeCount: 50,
        explorationRate: 0.3
      };
      
      const mockFile = new Blob([JSON.stringify(mockModel)], { type: 'application/json' });
      mockFile.text = () => Promise.resolve(JSON.stringify(mockModel));
      
      // Mock FileReader
      const mockReader = {
        readAsText: vi.fn(function() {
          this.onload({ target: { result: JSON.stringify(mockModel) } });
        })
      };
      global.FileReader = vi.fn(() => mockReader);
      
      const result = await modelStorage.importFromFile(mockFile);
      
      expect(result).toEqual(mockModel);
    });

    it('should reject invalid model file', async () => {
      const mockFile = new Blob(['invalid'], { type: 'application/json' });
      mockFile.text = () => Promise.resolve('invalid');
      
      const mockReader = {
        readAsText: vi.fn(function() {
          this.onload({ target: { result: 'invalid' } });
        })
      };
      global.FileReader = vi.fn(() => mockReader);
      
      await expect(modelStorage.importFromFile(mockFile)).rejects.toThrow('Failed to parse model file');
    });

    it('should reject file with missing qTable', async () => {
      const mockModel = {
        version: '1.0.0',
        episodeCount: 50
      };
      
      const mockFile = new Blob([JSON.stringify(mockModel)], { type: 'application/json' });
      
      const mockReader = {
        readAsText: vi.fn(function() {
          this.onload({ target: { result: JSON.stringify(mockModel) } });
        })
      };
      global.FileReader = vi.fn(() => mockReader);
      
      await expect(modelStorage.importFromFile(mockFile)).rejects.toThrow('Invalid model file format');
    });
  });

  describe('Integration', () => {
    it('should save and load model correctly', () => {
      // Save model
      const saveResult = modelStorage.save({ qLearner: mockQLearner, stats: mockStats });
      expect(saveResult).toBe(true);
      
      // Clear mocks
      vi.clearAllMocks();
      
      // Load model
      const loadedModel = modelStorage.load();
      expect(loadedModel).not.toBeNull();
      expect(loadedModel.version).toBe('1.0.0');
      expect(loadedModel.episodeCount).toBe(100);
      expect(loadedModel.explorationRate).toBe(0.5);
      expect(loadedModel.qTable).toEqual([
        ['state1', [['jump', 0.5], ['bubble', 0.7]]],
        ['state2', [['move_left', 0.3]]]
      ]);
    });

    it('should handle save-load-save cycle', () => {
      // Save initial model
      modelStorage.save({ qLearner: mockQLearner, stats: mockStats });
      
      // Load and modify
      const loaded = modelStorage.load();
      loaded.episodeCount = 200;
      
      // Save modified model (simulating continuation of training)
      const modifiedQLearner = {
        ...mockQLearner,
        episodeCount: 200,
        exportQTable: vi.fn(() => loaded.qTable)
      };
      
      const result = modelStorage.save({ qLearner: modifiedQLearner, stats: mockStats });
      expect(result).toBe(true);
      
      // Load again
      const reloaded = modelStorage.load();
      expect(reloaded.episodeCount).toBe(200);
    });
  });

  describe('Edge Cases', () => {
    it('should handle extremely large episode rewards array', () => {
      // Create QLearner with many episode rewards
      const largeRewardsQLearner = {
        ...mockQLearner,
        episodeRewards: Array.from({ length: 1000 }, (_, i) => i)
      };
      
      const result = modelStorage.save({ qLearner: largeRewardsQLearner, stats: mockStats });
      expect(result).toBe(true);
    });

    it('should handle empty stats', () => {
      const result = modelStorage.save({ qLearner: mockQLearner, stats: {} });
      expect(result).toBe(true);
      
      const loaded = modelStorage.load();
      expect(loaded.stats).toEqual({
        averageReward: 0,
        bestReward: 0,
        totalTrainingTime: 0
      });
    });

    it('should handle negative Q-values', () => {
      const negativeQLearner = {
        ...mockQLearner,
        qTable: new Map([
          ['state1', new Map([['jump', -10.5], ['bubble', -5.2]])]
        ]),
        exportQTable: vi.fn(() => [
          ['state1', [['jump', -10.5], ['bubble', -5.2]]]
        ])
      };
      
      const result = modelStorage.save({ qLearner: negativeQLearner, stats: mockStats });
      expect(result).toBe(true);
      
      const loaded = modelStorage.load();
      expect(loaded.qTable[0][1][0][1]).toBe(-10.5);
    });

    it('should handle special characters in state keys', () => {
      const specialQLearner = {
        ...mockQLearner,
        qTable: new Map([
          ['state_with_spaces', new Map([['jump', 0.5]])],
          ['state_with_特殊字符', new Map([['jump', 0.5]])],
          ['state.with.dots', new Map([['jump', 0.5]])]
        ]),
        exportQTable: vi.fn(() => [
          ['state_with_spaces', [['jump', 0.5]]],
          ['state_with_特殊字符', [['jump', 0.5]]],
          ['state.with.dots', [['jump', 0.5]]]
        ])
      };
      
      const result = modelStorage.save({ qLearner: specialQLearner, stats: mockStats });
      expect(result).toBe(true);
      
      const loaded = modelStorage.load();
      expect(loaded.qTable.length).toBe(3);
    });
  });
});

export default {};