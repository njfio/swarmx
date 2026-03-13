/**
 * SaveManager - Centralized persistence manager for game data
 * 
 * Handles saving/loading of:
 * - AI model weights (IndexedDB)
 * - Experience replay buffer (IndexedDB)
 * - High scores and statistics (LocalStorage)
 * - Game configuration preferences (LocalStorage)
 * 
 * Features:
 * - Versioning for data migration
 * - Validation of loaded data
 * - Backup slots for save data
 * - Export/import of trained models
 */

const SAVE_VERSION = '1.0.0';

// IndexedDB configuration
const DB_NAME = 'NinjaGaidenRoguelikeDB';
const DB_VERSION = 1;
const STORES = {
  MODELS: 'models',
  EXPERIENCE: 'experience'
};

// LocalStorage keys
const STORAGE_KEYS = {
  HIGH_SCORES: 'ninja_gaiden_high_scores',
  STATISTICS: 'ninja_gaiden_statistics',
  PREFERENCES: 'ninja_gaiden_preferences',
  BACKUP_PREFIX: 'ninja_gaiden_backup_'
};

class SaveManager {
  constructor() {
    this.db = null;
    this.isInitialized = false;
  }

  /**
   * Initialize IndexedDB connection
   */
  async init() {
    if (this.isInitialized) return;

    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onerror = () => {
        console.error('Failed to open IndexedDB:', request.error);
        reject(request.error);
      };

      request.onsuccess = () => {
        this.db = request.result;
        this.isInitialized = true;
        console.log('SaveManager: IndexedDB initialized');
        resolve();
      };

      request.onupgradeneeded = (event) => {
        const db = event.target.result;

        // Create object stores if they don't exist
        if (!db.objectStoreNames.contains(STORES.MODELS)) {
          db.createObjectStore(STORES.MODELS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORES.EXPERIENCE)) {
          db.createObjectStore(STORES.EXPERIENCE, { keyPath: 'id' });
        }
      };
    });
  }

  /**
   * Ensure database is initialized before operations
   */
  async ensureInit() {
    if (!this.isInitialized) {
      try {
        await this.init();
      } catch (error) {
        console.warn('SaveManager: IndexedDB not available, falling back to LocalStorage only');
        this.isInitialized = true; // Mark as initialized to prevent retry loops
        this.db = null;
      }
    }
  }

  // ============================================
  // IndexedDB Operations (Large Data)
  // ============================================

  /**
   * Save AI model data to IndexedDB
   * @param {string} modelId - Unique identifier for the model
   * @param {Object} modelData - Model weights and metadata
   */
  async saveModel(modelId, modelData) {
    await this.ensureInit();

    const data = {
      id: modelId,
      version: SAVE_VERSION,
      timestamp: Date.now(),
      weights: modelData.weights,
      metadata: {
        epsilon: modelData.epsilon,
        trainStep: modelData.trainStep,
        episodeCount: modelData.episodeCount,
        architecture: modelData.architecture
      }
    };

    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([STORES.MODELS], 'readwrite');
      const store = transaction.objectStore(STORES.MODELS);
      const request = store.put(data);

      request.onsuccess = () => resolve(true);
      request.onerror = () => {
        console.error('Failed to save model:', request.error);
        reject(request.error);
      };
    });
  }

  /**
   * Load AI model data from IndexedDB
   * @param {string} modelId - Model identifier
   * @returns {Object|null} Model data or null if not found
   */
  async loadModel(modelId) {
    await this.ensureInit();

    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([STORES.MODELS], 'readonly');
      const store = transaction.objectStore(STORES.MODELS);
      const request = store.get(modelId);

      request.onsuccess = () => {
        const data = request.result;
        if (!data) {
          resolve(null);
          return;
        }

        // Validate version
        if (data.version !== SAVE_VERSION) {
          console.warn(`Model version mismatch: ${data.version} vs ${SAVE_VERSION}`);
          // Could implement migration logic here
        }

        resolve(data);
      };

      request.onerror = () => {
        console.error('Failed to load model:', request.error);
        reject(request.error);
      };
    });
  }

  /**
   * Delete a saved model
   * @param {string} modelId - Model identifier
   */
  async deleteModel(modelId) {
    await this.ensureInit();

    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([STORES.MODELS], 'readwrite');
      const store = transaction.objectStore(STORES.MODELS);
      const request = store.delete(modelId);

      request.onsuccess = () => resolve(true);
      request.onerror = () => {
        console.error('Failed to delete model:', request.error);
        reject(request.error);
      };
    });
  }

  /**
   * List all saved models
   * @returns {Array} List of model metadata
   */
  async listModels() {
    await this.ensureInit();

    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([STORES.MODELS], 'readonly');
      const store = transaction.objectStore(STORES.MODELS);
      const request = store.getAllKeys();

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        console.error('Failed to list models:', request.error);
        reject(request.error);
      };
    });
  }

  /**
   * Save experience replay buffer
   * @param {string} bufferId - Buffer identifier
   * @param {Array} experiences - Array of experience tuples
   */
  async saveExperienceBuffer(bufferId, experiences) {
    await this.ensureInit();

    // Limit buffer size to prevent quota issues
    const maxExperiences = 10000;
    const trimmedExperiences = experiences.slice(-maxExperiences);

    const data = {
      id: bufferId,
      version: SAVE_VERSION,
      timestamp: Date.now(),
      size: trimmedExperiences.length,
      experiences: trimmedExperiences
    };

    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([STORES.EXPERIENCE], 'readwrite');
      const store = transaction.objectStore(STORES.EXPERIENCE);
      const request = store.put(data);

      request.onsuccess = () => resolve(true);
      request.onerror = () => {
        console.error('Failed to save experience buffer:', request.error);
        reject(request.error);
      };
    });
  }

  /**
   * Load experience replay buffer
   * @param {string} bufferId - Buffer identifier
   * @returns {Array|null} Experience array or null
   */
  async loadExperienceBuffer(bufferId) {
    await this.ensureInit();

    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([STORES.EXPERIENCE], 'readonly');
      const store = transaction.objectStore(STORES.EXPERIENCE);
      const request = store.get(bufferId);

      request.onsuccess = () => {
        const data = request.result;
        resolve(data ? data.experiences : null);
      };

      request.onerror = () => {
        console.error('Failed to load experience buffer:', request.error);
        reject(request.error);
      };
    });
  }

  // ============================================
  // LocalStorage Operations (Small Data)
  // ============================================

  /**
   * Save high scores
   * @param {Array} scores - Array of score entries
   */
  saveHighScores(scores) {
    try {
      const data = {
        version: SAVE_VERSION,
        timestamp: Date.now(),
        scores: scores.slice(0, 10) // Keep top 10
      };
      localStorage.setItem(STORAGE_KEYS.HIGH_SCORES, JSON.stringify(data));
      return true;
    } catch (error) {
      console.error('Failed to save high scores:', error);
      return false;
    }
  }

  /**
   * Load high scores
   * @returns {Array} Array of score entries
   */
  loadHighScores() {
    try {
      const dataStr = localStorage.getItem(STORAGE_KEYS.HIGH_SCORES);
      if (!dataStr) return [];

      const data = JSON.parse(dataStr);
      return this.validateHighScores(data) ? data.scores : [];
    } catch (error) {
      console.error('Failed to load high scores:', error);
      return [];
    }
  }

  /**
   * Add a new high score entry
   * @param {number} score - Score value
   * @param {number} level - Level reached
   * @param {string} mode - Game mode (manual/ai)
   */
  addHighScore(score, level, mode = 'manual') {
    const scores = this.loadHighScores();
    
    scores.push({
      score,
      level,
      mode,
      timestamp: Date.now()
    });

    // Sort by score descending
    scores.sort((a, b) => b.score - a.score);

    // Keep top 10
    return this.saveHighScores(scores.slice(0, 10));
  }

  /**
   * Save game statistics
   * @param {Object} stats - Statistics object
   */
  saveStatistics(stats) {
    try {
      const data = {
        version: SAVE_VERSION,
        timestamp: Date.now(),
        stats: {
          totalPlayTime: stats.totalPlayTime || 0,
          gamesPlayed: stats.gamesPlayed || 0,
          totalEnemiesKilled: stats.totalEnemiesKilled || 0,
          totalItemsCollected: stats.totalItemsCollected || 0,
          maxLevelReached: stats.maxLevelReached || 1,
          bossesDefeated: stats.bossesDefeated || 0,
          aiTrainingEpisodes: stats.aiTrainingEpisodes || 0,
          aiAverageScore: stats.aiAverageScore || 0
        }
      };
      localStorage.setItem(STORAGE_KEYS.STATISTICS, JSON.stringify(data));
      return true;
    } catch (error) {
      console.error('Failed to save statistics:', error);
      return false;
    }
  }

  /**
   * Load game statistics
   * @returns {Object} Statistics object
   */
  loadStatistics() {
    try {
      const dataStr = localStorage.getItem(STORAGE_KEYS.STATISTICS);
      if (!dataStr) return this.getDefaultStatistics();

      const data = JSON.parse(dataStr);
      return this.validateStatistics(data) ? data.stats : this.getDefaultStatistics();
    } catch (error) {
      console.error('Failed to load statistics:', error);
      return this.getDefaultStatistics();
    }
  }

  /**
   * Update a single statistic
   * @param {string} key - Statistic key
   * @param {number} value - New value (or delta if increment=true)
   * @param {boolean} increment - Whether to add to existing value
   */
  updateStatistic(key, value, increment = false) {
    const stats = this.loadStatistics();
    
    if (increment) {
      stats[key] = (stats[key] || 0) + value;
    } else {
      stats[key] = value;
    }

    return this.saveStatistics(stats);
  }

  /**
   * Save user preferences
   * @param {Object} preferences - Preferences object
   */
  savePreferences(preferences) {
    try {
      const data = {
        version: SAVE_VERSION,
        timestamp: Date.now(),
        preferences: {
          soundEnabled: preferences.soundEnabled ?? true,
          musicEnabled: preferences.musicEnabled ?? true,
          showFPS: preferences.showFPS ?? false,
          pixelPerfect: preferences.pixelPerfect ?? true,
          controlScheme: preferences.controlScheme ?? 'keyboard'
        }
      };
      localStorage.setItem(STORAGE_KEYS.PREFERENCES, JSON.stringify(data));
      return true;
    } catch (error) {
      console.error('Failed to save preferences:', error);
      return false;
    }
  }

  /**
   * Load user preferences
   * @returns {Object} Preferences object
   */
  loadPreferences() {
    try {
      const dataStr = localStorage.getItem(STORAGE_KEYS.PREFERENCES);
      if (!dataStr) return this.getDefaultPreferences();

      const data = JSON.parse(dataStr);
      return data.preferences || this.getDefaultPreferences();
    } catch (error) {
      console.error('Failed to load preferences:', error);
      return this.getDefaultPreferences();
    }
  }

  // ============================================
  // Backup Operations
  // ============================================

  /**
   * Create a backup of all save data
   * @param {string} slot - Backup slot name (default: 'auto')
   */
  async createBackup(slot = 'auto') {
    const backup = {
      version: SAVE_VERSION,
      timestamp: Date.now(),
      slot,
      highScores: this.loadHighScores(),
      statistics: this.loadStatistics(),
      preferences: this.loadPreferences()
    };

    // Save model metadata (weights are too large for backup)
    const modelIds = await this.listModels();
    backup.models = modelIds.map(id => ({ id }));

    try {
      const key = STORAGE_KEYS.BACKUP_PREFIX + slot;
      localStorage.setItem(key, JSON.stringify(backup));
      console.log(`Backup created: ${slot}`);
      return true;
    } catch (error) {
      console.error('Failed to create backup:', error);
      return false;
    }
  }

  /**
   * Restore from a backup
   * @param {string} slot - Backup slot name
   */
  async restoreBackup(slot = 'auto') {
    try {
      const key = STORAGE_KEYS.BACKUP_PREFIX + slot;
      const backupStr = localStorage.getItem(key);
      
      if (!backupStr) {
        console.warn(`No backup found in slot: ${slot}`);
        return false;
      }

      const backup = JSON.parse(backupStr);
      
      // Validate backup version
      if (backup.version !== SAVE_VERSION) {
        console.warn(`Backup version mismatch: ${backup.version}`);
      }

      // Restore data
      if (backup.highScores) {
        this.saveHighScores(backup.highScores);
      }
      if (backup.statistics) {
        this.saveStatistics(backup.statistics);
      }
      if (backup.preferences) {
        this.savePreferences(backup.preferences);
      }

      console.log(`Backup restored: ${slot}`);
      return true;
    } catch (error) {
      console.error('Failed to restore backup:', error);
      return false;
    }
  }

  /**
   * List available backup slots
   * @returns {Array} List of backup slot names and timestamps
   */
  listBackups() {
    const backups = [];
    
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key.startsWith(STORAGE_KEYS.BACKUP_PREFIX)) {
        try {
          const data = JSON.parse(localStorage.getItem(key));
          backups.push({
            slot: key.replace(STORAGE_KEYS.BACKUP_PREFIX, ''),
            timestamp: data.timestamp,
            version: data.version
          });
        } catch (e) {
          // Skip invalid backups
        }
      }
    }

    return backups.sort((a, b) => b.timestamp - a.timestamp);
  }

  /**
   * Delete a backup
   * @param {string} slot - Backup slot name
   */
  deleteBackup(slot) {
    const key = STORAGE_KEYS.BACKUP_PREFIX + slot;
    localStorage.removeItem(key);
  }

  // ============================================
  // Export/Import Operations
  // ============================================

  /**
   * Export trained AI model as JSON
   * @param {string} modelId - Model identifier
   * @returns {string} JSON string of model data
   */
  async exportModel(modelId) {
    const modelData = await this.loadModel(modelId);
    if (!modelData) {
      throw new Error(`Model not found: ${modelId}`);
    }

    const exportData = {
      type: 'ninja_gaiden_ai_model',
      version: SAVE_VERSION,
      exportDate: Date.now(),
      model: modelData
    };

    return JSON.stringify(exportData);
  }

  /**
   * Import trained AI model from JSON
   * @param {string} jsonString - JSON string of model data
   * @param {string} targetId - Target model ID (optional)
   * @returns {boolean} Success status
   */
  async importModel(jsonString, targetId = null) {
    try {
      const importData = JSON.parse(jsonString);

      // Validate import data
      if (importData.type !== 'ninja_gaiden_ai_model') {
        throw new Error('Invalid model data format');
      }

      if (!importData.model || !importData.model.weights) {
        throw new Error('Model data is missing weights');
      }

      // Use provided ID or original ID
      const modelId = targetId || importData.model.id || 'imported_model';

      // Save imported model
      await this.saveModel(modelId, {
        weights: importData.model.weights,
        epsilon: importData.model.metadata?.epsilon || 0.01,
        trainStep: importData.model.metadata?.trainStep || 0,
        episodeCount: importData.model.metadata?.episodeCount || 0,
        architecture: importData.model.metadata?.architecture
      });

      console.log(`Model imported: ${modelId}`);
      return true;
    } catch (error) {
      console.error('Failed to import model:', error);
      throw error;
    }
  }

  /**
   * Export all game data as JSON
   * @returns {string} JSON string of all data
   */
  async exportAllData() {
    const modelIds = await this.listModels();
    const models = {};
    
    for (const id of modelIds) {
      models[id] = await this.loadModel(id);
    }

    const exportData = {
      type: 'ninja_gaiden_full_save',
      version: SAVE_VERSION,
      exportDate: Date.now(),
      highScores: this.loadHighScores(),
      statistics: this.loadStatistics(),
      preferences: this.loadPreferences(),
      models
    };

    return JSON.stringify(exportData);
  }

  /**
   * Import all game data from JSON
   * @param {string} jsonString - JSON string of all data
   * @returns {boolean} Success status
   */
  async importAllData(jsonString) {
    try {
      const importData = JSON.parse(jsonString);

      if (importData.type !== 'ninja_gaiden_full_save') {
        throw new Error('Invalid save data format');
      }

      // Create backup before import
      await this.createBackup('pre_import');

      // Import data
      if (importData.highScores) {
        this.saveHighScores(importData.highScores);
      }
      if (importData.statistics) {
        this.saveStatistics(importData.statistics);
      }
      if (importData.preferences) {
        this.savePreferences(importData.preferences);
      }
      if (importData.models) {
        for (const [id, modelData] of Object.entries(importData.models)) {
          await this.saveModel(id, {
            weights: modelData.weights,
            epsilon: modelData.metadata?.epsilon || 0.01,
            trainStep: modelData.metadata?.trainStep || 0,
            episodeCount: modelData.metadata?.episodeCount || 0,
            architecture: modelData.metadata?.architecture
          });
        }
      }

      console.log('All data imported successfully');
      return true;
    } catch (error) {
      console.error('Failed to import data:', error);
      throw error;
    }
  }

  // ============================================
  // Validation Methods
  // ============================================

  validateHighScores(data) {
    if (!data.version || !data.scores) return false;
    if (!Array.isArray(data.scores)) return false;
    
    return data.scores.every(score => 
      typeof score.score === 'number' &&
      typeof score.level === 'number' &&
      typeof score.timestamp === 'number'
    );
  }

  validateStatistics(data) {
    if (!data.version || !data.stats) return false;
    
    const stats = data.stats;
    const requiredKeys = [
      'totalPlayTime', 'gamesPlayed', 'totalEnemiesKilled',
      'totalItemsCollected', 'maxLevelReached'
    ];

    return requiredKeys.every(key => typeof stats[key] === 'number');
  }

  // ============================================
  // Default Data Generators
  // ============================================

  getDefaultStatistics() {
    return {
      totalPlayTime: 0,
      gamesPlayed: 0,
      totalEnemiesKilled: 0,
      totalItemsCollected: 0,
      maxLevelReached: 1,
      bossesDefeated: 0,
      aiTrainingEpisodes: 0,
      aiAverageScore: 0
    };
  }

  getDefaultPreferences() {
    return {
      soundEnabled: true,
      musicEnabled: true,
      showFPS: false,
      pixelPerfect: true,
      controlScheme: 'keyboard'
    };
  }

  // ============================================
  // Utility Methods
  // ============================================

  /**
   * Clear all save data (with confirmation)
   * @param {boolean} confirm - Must be true to proceed
   */
  async clearAllData(confirm = false) {
    if (!confirm) {
      console.warn('clearAllData requires confirmation');
      return false;
    }

    // Create emergency backup
    await this.createBackup('emergency_clear');

    // Clear LocalStorage
    Object.values(STORAGE_KEYS).forEach(key => {
      if (key.includes('BACKUP_PREFIX')) {
        // Clear all backups
        for (let i = 0; i < localStorage.length; i++) {
          const storageKey = localStorage.key(i);
          if (storageKey.startsWith(key)) {
            localStorage.removeItem(storageKey);
          }
        }
      } else {
        localStorage.removeItem(key);
      }
    });

    // Clear IndexedDB
    await this.ensureInit();
    const stores = [STORES.MODELS, STORES.EXPERIENCE];
    
    for (const storeName of stores) {
      await new Promise((resolve, reject) => {
        const transaction = this.db.transaction([storeName], 'readwrite');
        const store = transaction.objectStore(storeName);
        const request = store.clear();
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
      });
    }

    console.log('All save data cleared');
    return true;
  }

  /**
   * Get storage usage estimate
   * @returns {Object} Storage usage information
   */
  async getStorageUsage() {
    let localStorageSize = 0;
    
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key.startsWith('ninja_gaiden')) {
        localStorageSize += localStorage.getItem(key).length * 2; // UTF-16
      }
    }

    let indexedDBSize = 0;
    if (navigator.storage && navigator.storage.estimate) {
      const estimate = await navigator.storage.estimate();
      indexedDBSize = estimate.usage || 0;
    }

    return {
      localStorage: Math.round(localStorageSize / 1024) + ' KB',
      indexedDB: Math.round(indexedDBSize / 1024 / 1024) + ' MB',
      localStorageBytes: localStorageSize,
      indexedDBBytes: indexedDBSize
    };
  }

  /**
   * Download data as file
   * @param {string} data - Data to download
   * @param {string} filename - File name
   * @param {string} type - MIME type
   */
  downloadFile(data, filename, type = 'application/json') {
    const blob = new Blob([data], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
}

// Export singleton instance
export const saveManager = new SaveManager();
export default SaveManager;
