/**
 * @jest-environment jsdom
 */

import { saveManager } from '../src/utils/SaveManager';

// Create a proper IndexedDB mock
class MockIDBRequest {
  constructor() {
    this.onsuccess = null;
    this.onerror = null;
    this.result = null;
    this.error = null;
  }

  simulateSuccess(result) {
    this.result = result;
    if (this.onsuccess) {
      setTimeout(() => this.onsuccess({ target: this }), 0);
    }
  }

  simulateError(error) {
    this.error = error;
    if (this.onerror) {
      setTimeout(() => this.onerror({ target: this }), 0);
    }
  }
}

class MockIDBObjectStore {
  constructor() {
    this.data = new Map();
  }

  put(value) {
    const request = new MockIDBRequest();
    setTimeout(() => {
      this.data.set(value.id, value);
      request.simulateSuccess(value);
    }, 0);
    return request;
  }

  get(key) {
    const request = new MockIDBRequest();
    setTimeout(() => {
      request.simulateSuccess(this.data.get(key));
    }, 0);
    return request;
  }

  delete(key) {
    const request = new MockIDBRequest();
    setTimeout(() => {
      this.data.delete(key);
      request.simulateSuccess(undefined);
    }, 0);
    return request;
  }

  getAllKeys() {
    const request = new MockIDBRequest();
    setTimeout(() => {
      request.simulateSuccess(Array.from(this.data.keys()));
    }, 0);
    return request;
  }

  clear() {
    const request = new MockIDBRequest();
    setTimeout(() => {
      this.data.clear();
      request.simulateSuccess(undefined);
    }, 0);
    return request;
  }
}

class MockIDBTransaction {
  constructor(stores) {
    this.stores = stores;
  }

  objectStore(name) {
    if (!this.stores[name]) {
      this.stores[name] = new MockIDBObjectStore();
    }
    return this.stores[name];
  }
}

class MockIDBDatabase {
  constructor() {
    this.objectStoreNames = {
      contains: (name) => Object.keys(this.stores).includes(name)
    };
    this.stores = {};
  }

  transaction(names, mode) {
    return new MockIDBTransaction(this.stores);
  }

  createObjectStore(name, options) {
    this.stores[name] = new MockIDBObjectStore();
    return this.stores[name];
  }
}

class MockIDBOpenDBRequest extends MockIDBRequest {
  constructor() {
    super();
    this.onupgradeneeded = null;
    this.result = new MockIDBDatabase();
  }

  simulateUpgrade() {
    if (this.onupgradeneeded) {
      this.onupgradeneeded({ target: this });
    }
  }

  simulateSuccess(result) {
    if (result) {
      this.result = result;
    }
    super.simulateSuccess(this.result);
  }
}

describe('SaveManager Tests', () => {
  let saveMgr;
  let mockDB;

  beforeEach(() => {
    // Reset mocks
    jest.clearAllMocks();
    localStorage.clear();
    
    // Create fresh mock database
    mockDB = new MockIDBDatabase();
    
    // Setup IndexedDB mock
    global.indexedDB = {
      open: jest.fn(() => {
        const request = new MockIDBOpenDBRequest();
        request.result = mockDB;
        // Simulate async open
        setTimeout(() => {
          request.simulateUpgrade();
          request.simulateSuccess(mockDB);
        }, 0);
        return request;
      })
    };
    
    // Create fresh instance
    saveMgr = saveManager;
    saveMgr.isInitialized = false;
    saveMgr.db = null;
  });

  afterEach(() => {
    // Clean up
    if (saveMgr && saveMgr.isInitialized) {
      saveMgr.isInitialized = false;
      saveMgr.db = null;
    }
  });

  describe('Initialization', () => {
    test('initializes IndexedDB successfully', async () => {
      await saveMgr.init();
      
      expect(saveMgr.isInitialized).toBe(true);
      expect(saveMgr.db).toBeDefined();
      expect(global.indexedDB.open).toHaveBeenCalledWith('NinjaGaidenRoguelikeDB', 1);
    });

    test('handles IndexedDB initialization failure', async () => {
      // Override mock to fail
      global.indexedDB = {
        open: jest.fn(() => {
          const request = new MockIDBRequest();
          setTimeout(() => {
            request.simulateError(new Error('DB error'));
          }, 0);
          return request;
        })
      };

      // Create new instance with failing mock
      const failingMgr = Object.create(Object.getPrototypeOf(saveMgr));
      Object.assign(failingMgr, saveMgr);
      failingMgr.isInitialized = false;
      failingMgr.db = null;

      await expect(failingMgr.init()).rejects.toThrow('DB error');
    });
  });

  describe('High Scores (LocalStorage)', () => {
    test('saves and loads high scores', () => {
      const scores = [
        { score: 1000, level: 5, mode: 'manual', timestamp: Date.now() },
        { score: 500, level: 3, mode: 'ai', timestamp: Date.now() }
      ];

      const saveResult = saveMgr.saveHighScores(scores);
      expect(saveResult).toBe(true);

      const loaded = saveMgr.loadHighScores();
      expect(loaded).toHaveLength(2);
      expect(loaded[0].score).toBe(1000);
    });

    test('adds high score and maintains top 10', () => {
      // Add 12 scores
      for (let i = 0; i < 12; i++) {
        saveMgr.addHighScore(i * 100, i + 1, 'manual');
      }

      const scores = saveMgr.loadHighScores();
      expect(scores).toHaveLength(10);
      expect(scores[0].score).toBe(1100); // Highest
    });

    test('returns empty array for missing scores', () => {
      const scores = saveMgr.loadHighScores();
      expect(scores).toEqual([]);
    });

    test('validates high score data', () => {
      // Save invalid data
      localStorage.setItem('ninja_gaiden_high_scores', JSON.stringify({
        version: '1.0.0',
        scores: 'not an array'
      }));

      const scores = saveMgr.loadHighScores();
      expect(scores).toEqual([]);
    });
  });

  describe('Statistics (LocalStorage)', () => {
    test('saves and loads statistics', () => {
      const stats = {
        totalPlayTime: 3600,
        gamesPlayed: 10,
        totalEnemiesKilled: 150,
        totalItemsCollected: 50,
        maxLevelReached: 15,
        bossesDefeated: 3,
        aiTrainingEpisodes: 100,
        aiAverageScore: 500
      };

      const saveResult = saveMgr.saveStatistics(stats);
      expect(saveResult).toBe(true);

      const loaded = saveMgr.loadStatistics();
      expect(loaded.gamesPlayed).toBe(10);
      expect(loaded.totalEnemiesKilled).toBe(150);
    });

    test('updates single statistic', () => {
      saveMgr.saveStatistics({ gamesPlayed: 5, totalEnemiesKilled: 50 });

      saveMgr.updateStatistic('gamesPlayed', 1, true);
      saveMgr.updateStatistic('totalEnemiesKilled', 10, true);

      const stats = saveMgr.loadStatistics();
      expect(stats.gamesPlayed).toBe(6);
      expect(stats.totalEnemiesKilled).toBe(60);
    });

    test('returns defaults for missing statistics', () => {
      const stats = saveMgr.loadStatistics();
      expect(stats.gamesPlayed).toBe(0);
      expect(stats.maxLevelReached).toBe(1);
    });
  });

  describe('Preferences (LocalStorage)', () => {
    test('saves and loads preferences', () => {
      const prefs = {
        soundEnabled: false,
        musicEnabled: false,
        showFPS: true,
        pixelPerfect: true,
        controlScheme: 'gamepad'
      };

      saveMgr.savePreferences(prefs);

      const loaded = saveMgr.loadPreferences();
      expect(loaded.soundEnabled).toBe(false);
      expect(loaded.showFPS).toBe(true);
      expect(loaded.controlScheme).toBe('gamepad');
    });

    test('returns defaults for missing preferences', () => {
      const prefs = saveMgr.loadPreferences();
      expect(prefs.soundEnabled).toBe(true);
      expect(prefs.musicEnabled).toBe(true);
      expect(prefs.controlScheme).toBe('keyboard');
    });
  });

  describe('Backup System', () => {
    test('creates and restores backup', async () => {
      // Setup initial data
      saveMgr.addHighScore(500, 3, 'manual');
      saveMgr.saveStatistics({ gamesPlayed: 5, totalPlayTime: 300 });
      saveMgr.savePreferences({ soundEnabled: false });

      // Create backup
      const backupResult = await saveMgr.createBackup('test_slot');
      expect(backupResult).toBe(true);

      // Clear data
      localStorage.removeItem('ninja_gaiden_high_scores');
      localStorage.removeItem('ninja_gaiden_statistics');
      localStorage.removeItem('ninja_gaiden_preferences');

      // Verify cleared
      expect(saveMgr.loadHighScores()).toEqual([]);

      // Restore backup
      const restoreResult = await saveMgr.restoreBackup('test_slot');
      expect(restoreResult).toBe(true);

      // Verify restored
      const scores = saveMgr.loadHighScores();
      expect(scores[0].score).toBe(500);
    }, 10000); // Increase timeout

    test('lists backups', async () => {
      await saveMgr.createBackup('slot1');
      await saveMgr.createBackup('slot2');

      const backups = saveMgr.listBackups();
      expect(backups).toHaveLength(2);
      expect(backups[0].slot).toBeDefined();
      expect(backups[0].timestamp).toBeDefined();
    }, 10000);

    test('deletes backup', async () => {
      await saveMgr.createBackup('to_delete');
      
      saveMgr.deleteBackup('to_delete');
      
      const result = await saveMgr.restoreBackup('to_delete');
      expect(result).toBe(false);
    }, 10000);

    test('returns false for non-existent backup', async () => {
      const result = await saveMgr.restoreBackup('nonexistent');
      expect(result).toBe(false);
    });
  });

  describe('Export/Import', () => {
    test('exports high scores as JSON', async () => {
      saveMgr.addHighScore(1000, 5, 'manual');
      
      const exportData = await saveMgr.exportAllData();
      const parsed = JSON.parse(exportData);
      
      expect(parsed.type).toBe('ninja_gaiden_full_save');
      expect(parsed.highScores).toBeDefined();
      expect(parsed.highScores[0].score).toBe(1000);
    }, 10000);

    test('imports all data from JSON', async () => {
      const importData = {
        type: 'ninja_gaiden_full_save',
        version: '1.0.0',
        highScores: [{ score: 2000, level: 10, mode: 'ai', timestamp: Date.now() }],
        statistics: { gamesPlayed: 20, totalPlayTime: 7200 },
        preferences: { soundEnabled: false, showFPS: true },
        models: {}
      };

      const result = await saveMgr.importAllData(JSON.stringify(importData));
      expect(result).toBe(true);

      const scores = saveMgr.loadHighScores();
      expect(scores[0].score).toBe(2000);
    }, 10000);

    test('rejects invalid import data', async () => {
      const invalidData = {
        type: 'invalid_type',
        data: {}
      };

      await expect(
        saveMgr.importAllData(JSON.stringify(invalidData))
      ).rejects.toThrow('Invalid save data format');
    });

    test('creates backup before import', async () => {
      saveMgr.addHighScore(500, 3, 'manual');

      const importData = {
        type: 'ninja_gaiden_full_save',
        version: '1.0.0',
        highScores: [{ score: 1000, level: 5, mode: 'ai', timestamp: Date.now() }],
        statistics: {},
        preferences: {},
        models: {}
      };

      await saveMgr.importAllData(JSON.stringify(importData));

      // Check that pre-import backup exists
      const backups = saveMgr.listBackups();
      const preImportBackup = backups.find(b => b.slot === 'pre_import');
      expect(preImportBackup).toBeDefined();
    }, 10000);
  });

  describe('Validation', () => {
    test('validates high scores structure', () => {
      expect(saveMgr.validateHighScores({
        version: '1.0.0',
        scores: [{ score: 100, level: 1, timestamp: Date.now() }]
      })).toBe(true);

      expect(saveMgr.validateHighScores({
        version: '1.0.0',
        scores: 'invalid'
      })).toBe(false);

      expect(saveMgr.validateHighScores({
        version: '1.0.0',
        scores: [{ score: 'invalid' }]
      })).toBe(false);
    });

    test('validates statistics structure', () => {
      expect(saveMgr.validateStatistics({
        version: '1.0.0',
        stats: {
          totalPlayTime: 0,
          gamesPlayed: 0,
          totalEnemiesKilled: 0,
          totalItemsCollected: 0,
          maxLevelReached: 1
        }
      })).toBe(true);

      expect(saveMgr.validateStatistics({
        version: '1.0.0',
        stats: { gamesPlayed: 'invalid' }
      })).toBe(false);
    });
  });

  describe('Clear Data', () => {
    test('requires confirmation to clear', async () => {
      saveMgr.addHighScore(1000, 5, 'manual');

      const result = await saveMgr.clearAllData(false);
      expect(result).toBe(false);

      // Data should still exist
      const scores = saveMgr.loadHighScores();
      expect(scores).toHaveLength(1);
    });

    test('clears all data with confirmation', async () => {
      saveMgr.addHighScore(1000, 5, 'manual');
      saveMgr.saveStatistics({ gamesPlayed: 10 });

      const result = await saveMgr.clearAllData(true);
      expect(result).toBe(true);

      // Data should be cleared
      const scores = saveMgr.loadHighScores();
      expect(scores).toEqual([]);
    }, 10000);

    test('creates emergency backup before clearing', async () => {
      saveMgr.addHighScore(1000, 5, 'manual');

      await saveMgr.clearAllData(true);

      const backups = saveMgr.listBackups();
      const emergencyBackup = backups.find(b => b.slot === 'emergency_clear');
      expect(emergencyBackup).toBeDefined();
    }, 10000);
  });

  describe('Default Data Generators', () => {
    test('getDefaultStatistics returns valid object', () => {
      const defaults = saveMgr.getDefaultStatistics();
      
      expect(defaults.totalPlayTime).toBe(0);
      expect(defaults.gamesPlayed).toBe(0);
      expect(defaults.maxLevelReached).toBe(1);
      expect(typeof defaults).toBe('object');
    });

    test('getDefaultPreferences returns valid object', () => {
      const defaults = saveMgr.getDefaultPreferences();
      
      expect(defaults.soundEnabled).toBe(true);
      expect(defaults.musicEnabled).toBe(true);
      expect(defaults.controlScheme).toBe('keyboard');
      expect(typeof defaults).toBe('object');
    });
  });

  describe('File Download', () => {
    test('creates download link', () => {
      const mockClick = jest.fn();
      const mockCreateElement = jest.fn(() => ({
        href: '',
        download: '',
        click: mockClick
      }));
      
      const mockAppendChild = jest.fn();
      const mockRemoveChild = jest.fn();
      const mockCreateObjectURL = jest.fn(() => 'blob:test');
      const mockRevokeObjectURL = jest.fn();

      global.document.createElement = mockCreateElement;
      global.document.body.appendChild = mockAppendChild;
      global.document.body.removeChild = mockRemoveChild;
      global.URL.createObjectURL = mockCreateObjectURL;
      global.URL.revokeObjectURL = mockRevokeObjectURL;

      saveMgr.downloadFile('{"test": true}', 'test.json');

      expect(mockCreateElement).toHaveBeenCalledWith('a');
      expect(mockCreateObjectURL).toHaveBeenCalled();
      expect(mockAppendChild).toHaveBeenCalled();
      expect(mockClick).toHaveBeenCalled();
      expect(mockRemoveChild).toHaveBeenCalled();
      expect(mockRevokeObjectURL).toHaveBeenCalled();
    });
  });

  describe('Storage Usage', () => {
    test('returns storage usage information', async () => {
      // Mock navigator.storage.estimate
      global.navigator = {
        storage: {
          estimate: jest.fn(() => Promise.resolve({ usage: 1024 * 1024 }))
        }
      };

      const usage = await saveMgr.getStorageUsage();
      
      expect(usage.localStorage).toBeDefined();
      expect(usage.indexedDB).toBeDefined();
      expect(usage.localStorageBytes).toBeDefined();
      expect(usage.indexedDBBytes).toBeDefined();
    });
  });

  describe('Model Operations', () => {
    test('saves and loads AI model', async () => {
      await saveMgr.init();

      const modelData = {
        weights: [[1, 2, 3], [4, 5, 6]],
        epsilon: 0.5,
        trainStep: 100,
        episodeCount: 50,
        architecture: 'DQN'
      };

      await saveMgr.saveModel('test_model', modelData);

      const loaded = await saveMgr.loadModel('test_model');
      expect(loaded).toBeDefined();
      expect(loaded.metadata.epsilon).toBe(0.5);
      expect(loaded.metadata.trainStep).toBe(100);
    }, 10000);

    test('returns null for non-existent model', async () => {
      await saveMgr.init();

      const loaded = await saveMgr.loadModel('nonexistent');
      expect(loaded).toBeNull();
    }, 10000);

    test('deletes model', async () => {
      await saveMgr.init();

      const modelData = {
        weights: [[1, 2, 3]],
        epsilon: 0.5,
        trainStep: 100,
        episodeCount: 50
      };

      await saveMgr.saveModel('to_delete', modelData);
      await saveMgr.deleteModel('to_delete');

      const loaded = await saveMgr.loadModel('to_delete');
      expect(loaded).toBeNull();
    }, 10000);
  });

  describe('Experience Buffer Operations', () => {
    test('saves and loads experience buffer', async () => {
      await saveMgr.init();

      const experiences = [
        { state: [1, 2, 3], action: 1, reward: 10, nextState: [2, 3, 4], done: false },
        { state: [2, 3, 4], action: 2, reward: -5, nextState: [3, 4, 5], done: true }
      ];

      await saveMgr.saveExperienceBuffer('test_buffer', experiences);

      const loaded = await saveMgr.loadExperienceBuffer('test_buffer');
      expect(loaded).toHaveLength(2);
      expect(loaded[0].action).toBe(1);
    }, 10000);

    test('limits buffer size to 10000', async () => {
      await saveMgr.init();

      const experiences = [];
      for (let i = 0; i < 15000; i++) {
        experiences.push({ state: [i], action: i % 5, reward: 1, nextState: [i + 1], done: false });
      }

      await saveMgr.saveExperienceBuffer('large_buffer', experiences);

      const loaded = await saveMgr.loadExperienceBuffer('large_buffer');
      expect(loaded.length).toBeLessThanOrEqual(10000);
    }, 10000);
  });
});
