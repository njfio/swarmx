/**
 * ModelStorage - Save and Load Q-Table models to/from localStorage
 * Handles serialization, versioning, and error recovery
 */

const STORAGE_KEY = 'pitfall_bubble_ai_model';
const MODEL_VERSION = '1.0.0';

export class ModelStorage {
  constructor() {
    this.storageAvailable = this.checkStorageAvailability();
  }

  /**
   * Check if localStorage is available
   * @returns {boolean}
   */
  checkStorageAvailability() {
    try {
      const test = '__storage_test__';
      localStorage.setItem(test, test);
      localStorage.removeItem(test);
      return true;
    } catch (e) {
      console.warn('localStorage not available:', e);
      return false;
    }
  }

  /**
   * Save the AI model to localStorage
   * @param {Object} modelData - Model data to save
   * @param {QLearner} modelData.qLearner - The Q-Learner instance
   * @param {Object} modelData.stats - Training statistics
   * @returns {boolean} - Success status
   */
  save(modelData) {
    if (!this.storageAvailable) {
      console.error('Cannot save: localStorage not available');
      return false;
    }

    try {
      const { qLearner, stats } = modelData;
      
      // Create serializable model object
      const model = {
        version: MODEL_VERSION,
        timestamp: Date.now(),
        qTable: qLearner.exportQTable(),
        episodeCount: qLearner.episodeCount,
        explorationRate: qLearner.explorationRate,
        episodeRewards: qLearner.episodeRewards,
        stats: {
          averageReward: stats.averageReward || 0,
          bestReward: stats.bestReward || 0,
          totalTrainingTime: stats.totalTrainingTime || 0
        }
      };

      // Add checksum for integrity
      model.checksum = this.calculateChecksum(model);

      // Convert to JSON and store
      const jsonString = JSON.stringify(model);
      
      // Check size (localStorage typically limited to 5-10MB)
      const sizeInMB = new Blob([jsonString]).size / (1024 * 1024);
      if (sizeInMB > 5) {
        console.warn(`Model size (${sizeInMB.toFixed(2)}MB) exceeds recommended limit`);
        // Prune Q-Table if too large
        this.pruneQTable(qLearner);
        return this.save({ qLearner, stats }); // Retry with pruned table
      }

      localStorage.setItem(STORAGE_KEY, jsonString);
      console.log(`Model saved successfully (${sizeInMB.toFixed(2)}MB, ${qLearner.qTable.size} states)`);
      return true;

    } catch (error) {
      console.error('Failed to save model:', error);
      
      // Handle quota exceeded
      if (error.name === 'QuotaExceededError') {
        console.warn('Storage quota exceeded, attempting to prune model');
        this.clear();
        return false;
      }
      
      return false;
    }
  }

  /**
   * Load the AI model from localStorage
   * @returns {Object|null} - Loaded model data or null if not found/invalid
   */
  load() {
    if (!this.storageAvailable) {
      console.warn('Cannot load: localStorage not available');
      return null;
    }

    try {
      const jsonString = localStorage.getItem(STORAGE_KEY);
      
      if (!jsonString) {
        console.log('No saved model found');
        return null;
      }

      const model = JSON.parse(jsonString);

      // Version check
      if (model.version !== MODEL_VERSION) {
        console.warn(`Model version mismatch: ${model.version} vs ${MODEL_VERSION}`);
        // Could implement migration here
      }

      // Verify checksum
      const expectedChecksum = model.checksum;
      delete model.checksum;
      const actualChecksum = this.calculateChecksum(model);
      
      if (expectedChecksum !== actualChecksum) {
        console.error('Model checksum mismatch - data may be corrupted');
        return null;
      }

      console.log(`Model loaded successfully (${model.episodeCount} episodes trained)`);
      return model;

    } catch (error) {
      console.error('Failed to load model:', error);
      return null;
    }
  }

  /**
   * Clear the saved model
   * @returns {boolean}
   */
  clear() {
    if (!this.storageAvailable) {
      return false;
    }

    try {
      localStorage.removeItem(STORAGE_KEY);
      console.log('Saved model cleared');
      return true;
    } catch (error) {
      console.error('Failed to clear model:', error);
      return false;
    }
  }

  /**
   * Check if a saved model exists
   * @returns {boolean}
   */
  exists() {
    if (!this.storageAvailable) {
      return false;
    }
    return localStorage.getItem(STORAGE_KEY) !== null;
  }

  /**
   * Get information about the saved model without loading it fully
   * @returns {Object|null}
   */
  getInfo() {
    if (!this.storageAvailable || !this.exists()) {
      return null;
    }

    try {
      const jsonString = localStorage.getItem(STORAGE_KEY);
      const model = JSON.parse(jsonString);
      
      return {
        version: model.version,
        timestamp: model.timestamp,
        episodeCount: model.episodeCount,
        explorationRate: model.explorationRate,
        qTableSize: model.qTable ? model.qTable.length : 0,
        stats: model.stats
      };
    } catch (error) {
      console.error('Failed to get model info:', error);
      return null;
    }
  }

  /**
   * Calculate a simple checksum for data integrity
   * @param {Object} model - Model object
   * @returns {string}
   */
  calculateChecksum(model) {
    // Simple hash based on key values
    const str = JSON.stringify({
      v: model.version,
      e: model.episodeCount,
      q: model.qTable ? model.qTable.length : 0,
      t: model.timestamp
    });
    
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash;
    }
    
    return hash.toString(16);
  }

  /**
   * Prune Q-Table to reduce size
   * Removes least-used or lowest-value state-action pairs
   * @param {QLearner} qLearner - Q-Learner to prune
   */
  pruneQTable(qLearner) {
    const entries = Array.from(qLearner.qTable.entries());
    
    // Sort by sum of absolute Q-values (keep most significant states)
    entries.sort((a, b) => {
      const sumA = Array.from(a[1].values()).reduce((s, v) => s + Math.abs(v), 0);
      const sumB = Array.from(b[1].values()).reduce((s, v) => s + Math.abs(v), 0);
      return sumB - sumA;
    });

    // Keep only top 50%
    const keepCount = Math.floor(entries.length * 0.5);
    const prunedEntries = entries.slice(0, keepCount);

    // Rebuild Q-Table
    qLearner.qTable.clear();
    for (const [stateKey, actions] of prunedEntries) {
      qLearner.qTable.set(stateKey, actions);
    }

    console.log(`Q-Table pruned: ${entries.length} -> ${keepCount} states`);
  }

  /**
   * Export model as downloadable JSON file
   * @param {Object} modelData - Model data to export
   */
  exportToFile(modelData) {
    const { qLearner, stats } = modelData;
    
    const model = {
      version: MODEL_VERSION,
      timestamp: Date.now(),
      qTable: qLearner.exportQTable(),
      episodeCount: qLearner.episodeCount,
      explorationRate: qLearner.explorationRate,
      episodeRewards: qLearner.episodeRewards,
      stats
    };

    const jsonString = JSON.stringify(model, null, 2);
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    
    const a = document.createElement('a');
    a.href = url;
    a.download = `ai_model_episode_${qLearner.episodeCount}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  /**
   * Import model from a JSON file
   * @param {File} file - JSON file to import
   * @returns {Promise<Object|null>}
   */
  importFromFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      
      reader.onload = (event) => {
        try {
          const model = JSON.parse(event.target.result);
          
          // Validate structure
          if (!model.qTable || !model.version) {
            reject(new Error('Invalid model file format'));
            return;
          }

          resolve(model);
        } catch (error) {
          reject(new Error('Failed to parse model file: ' + error.message));
        }
      };

      reader.onerror = () => {
        reject(new Error('Failed to read file'));
      };

      reader.readAsText(file);
    });
  }
}

export default ModelStorage;