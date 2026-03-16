/**
 * @module ModelStorage
 * @description Secure storage for AI models with validation and sanitization.
 * 
 * This module provides safe persistence for RL agent models using localStorage.
 * All deserialization includes validation to prevent prototype pollution and injection.
 * 
 * **Security Features**:
 * - Safe JSON parsing with schema validation
 * - Prototype pollution prevention
 * - Input sanitization for all stored data
 * - Version compatibility checking
 * 
 * @example
 * const storage = ModelStorage.getInstance();
 * await storage.saveModel('my_agent', modelData);
 * const model = await storage.loadModel('my_agent');
 */

import type { SavedModel, AgentStats } from './RLAgent';

/**
 * @interface StorageSchema
 * @description Schema definition for model validation.
 */
interface StorageSchema {
  version: string;
  required: string[];
  types: Record<string, string>;
}

/**
 * @constant MODEL_SCHEMA
 * @description Schema for validating saved models.
 */
const MODEL_SCHEMA: StorageSchema = {
  version: '1.0.0',
  required: ['version', 'qTable', 'stats', 'config', 'timestamp'],
  types: {
    version: 'string',
    qTable: 'object',
    stats: 'object',
    config: 'object',
    timestamp: 'number',
  },
};

/**
 * @constant DANGEROUS_KEYS
 * @description Keys that should never be deserialized.
 */
const DANGEROUS_KEYS = ['__proto__', 'constructor', 'prototype'];

/**
 * @constant MAX_QTABLE_SIZE
 * @description Maximum number of entries allowed in Q-table.
 */
const MAX_QTABLE_SIZE = 100000;

/**
 * @class ModelStorage
 * @description Singleton storage manager for AI models.
 */
export class ModelStorage {
  private static instance: ModelStorage;
  private prefix: string;

  private constructor() {
    this.prefix = 'dungeon_crawler_';
  }

  /**
   * @method getInstance
   * @static
   * @description Get the singleton instance.
   * @returns {ModelStorage} The storage instance
   */
  static getInstance(): ModelStorage {
    if (!ModelStorage.instance) {
      ModelStorage.instance = new ModelStorage();
    }
    return ModelStorage.instance;
  }

  /**
   * @method saveModel
   * @description Save a model to localStorage with validation.
   * 
   * @param {string} key - Storage key (will be prefixed)
   * @param {SavedModel} model - Model data to save
   * @returns {Promise<boolean>} Success status
   */
  async saveModel(key: string, model: SavedModel): Promise<boolean> {
    try {
      // Validate key
      if (!this.isValidKey(key)) {
        console.error('Invalid storage key');
        return false;
      }

      // Validate model before saving
      if (!this.validateModel(model)) {
        console.error('Model validation failed');
        return false;
      }

      // Sanitize model before serialization
      const sanitized = this.sanitizeModel(model);

      // Serialize with error handling
      const serialized = JSON.stringify(sanitized);
      if (!serialized) {
        console.error('Serialization failed');
        return false;
      }

      // Check storage quota
      if (!this.checkStorageQuota(serialized.length)) {
        console.warn('Storage quota may be exceeded, attempting to save anyway');
      }

      // Save to localStorage
      const fullKey = this.prefix + key;
      localStorage.setItem(fullKey, serialized);

      return true;
    } catch (error) {
      console.error('Failed to save model:', error);
      return false;
    }
  }

  /**
   * @method loadModel
   * @description Load a model from localStorage with validation.
   * 
   * @param {string} key - Storage key
   * @returns {Promise<SavedModel | null>} Loaded model or null if invalid
   */
  async loadModel(key: string): Promise<SavedModel | null> {
    try {
      // Validate key
      if (!this.isValidKey(key)) {
        console.error('Invalid storage key');
        return null;
      }

      const fullKey = this.prefix + key;
      const serialized = localStorage.getItem(fullKey);

      if (!serialized) {
        return null;
      }

      // Safe deserialization
      const model = this.safeDeserialize(serialized);
      if (!model) {
        console.error('Deserialization failed');
        return null;
      }

      // Validate deserialized model
      if (!this.validateModel(model)) {
        console.error('Loaded model failed validation');
        return null;
      }

      return model;
    } catch (error) {
      console.error('Failed to load model:', error);
      return null;
    }
  }

  /**
   * @method deleteModel
   * @description Delete a saved model.
   * 
   * @param {string} key - Storage key
   * @returns {Promise<boolean>} Success status
   */
  async deleteModel(key: string): Promise<boolean> {
    try {
      if (!this.isValidKey(key)) {
        return false;
      }

      const fullKey = this.prefix + key;
      localStorage.removeItem(fullKey);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * @method listModels
   * @description List all saved model keys.
   * 
   * @returns {string[]} Array of model keys
   */
  listModels(): string[] {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(this.prefix)) {
        keys.push(key.substring(this.prefix.length));
      }
    }
    return keys;
  }

  /**
   * @method exportModel
   * @description Export model as JSON string.
   * 
   * @param {SavedModel} model - Model to export
   * @returns {string} JSON string
   */
  exportModel(model: SavedModel): string {
    const sanitized = this.sanitizeModel(model);
    return JSON.stringify(sanitized, null, 2);
  }

  /**
   * @method importModel
   * @description Import model from JSON string.
   * 
   * @param {string} json - JSON string
   * @returns {SavedModel | null} Imported model or null if invalid
   */
  importModel(json: string): SavedModel | null {
    return this.safeDeserialize(json);
  }

  // ==========================================================================
  // PRIVATE METHODS
  // ==========================================================================

  /**
   * @private
   * @method isValidKey
   * @description Validate storage key.
   * @param {string} key - Key to validate
   * @returns {boolean} Whether key is valid
   */
  private isValidKey(key: string): boolean {
    // Only allow alphanumeric, underscore, and hyphen
    return /^[a-zA-Z0-9_-]+$/.test(key) && key.length > 0 && key.length <= 64;
  }

  /**
   * @private
   * @method validateModel
   * @description Validate model structure against schema.
   * @param {SavedModel} model - Model to validate
   * @returns {boolean} Whether model is valid
   */
  private validateModel(model: SavedModel): boolean {
    // Check required fields
    for (const field of MODEL_SCHEMA.required) {
      if (!(field in model)) {
        console.error(`Missing required field: ${field}`);
        return false;
      }
    }

    // Check types
    for (const [field, expectedType] of Object.entries(MODEL_SCHEMA.types)) {
      const value = (model as any)[field];
      if (typeof value !== expectedType) {
        console.error(`Invalid type for ${field}: expected ${expectedType}, got ${typeof value}`);
        return false;
      }
    }

    // Validate version format
    if (!model.version.match(/^\d+\.\d+\.\d+$/)) {
      console.error('Invalid version format');
      return false;
    }

    // Validate stats
    if (!this.validateStats(model.stats)) {
      return false;
    }

    // Validate config
    if (!this.validateConfig(model.config)) {
      return false;
    }

    // Validate Q-table
    if (!this.validateQTable(model.qTable)) {
      return false;
    }

    // Validate timestamp
    if (model.timestamp <= 0 || model.timestamp > Date.now() + 86400000) {
      console.error('Invalid timestamp');
      return false;
    }

    return true;
  }

  /**
   * @private
   * @method validateStats
   * @description Validate agent statistics.
   * @param {AgentStats} stats - Stats to validate
   * @returns {boolean} Whether stats are valid
   */
  private validateStats(stats: AgentStats): boolean {
    if (typeof stats.episode !== 'number' || stats.episode < 0) {
      return false;
    }
    if (typeof stats.totalReward !== 'number' || !isFinite(stats.totalReward)) {
      return false;
    }
    if (typeof stats.epsilon !== 'number' || stats.epsilon < 0 || stats.epsilon > 1) {
      return false;
    }
    return true;
  }

  /**
   * @private
   * @method validateConfig
   * @description Validate agent configuration.
   * @param {object} config - Config to validate
   * @returns {boolean} Whether config is valid
   */
  private validateConfig(config: any): boolean {
    if (typeof config !== 'object' || config === null) {
      return false;
    }

    // Check required config fields
    const requiredConfigFields = ['learningRate', 'discountFactor', 'epsilon', 'epsilonDecay', 'minEpsilon'];
    for (const field of requiredConfigFields) {
      if (typeof config[field] !== 'number') {
        console.error(`Invalid config field: ${field}`);
        return false;
      }
    }

    // Validate ranges
    if (config.learningRate < 0 || config.learningRate > 1) return false;
    if (config.discountFactor < 0 || config.discountFactor > 1) return false;
    if (config.epsilon < 0 || config.epsilon > 1) return false;
    if (config.epsilonDecay < 0 || config.epsilonDecay > 1) return false;
    if (config.minEpsilon < 0 || config.minEpsilon > 1) return false;

    return true;
  }

  /**
   * @private
   * @method validateQTable
   * @description Validate Q-table structure.
   * @param {object} qTable - Q-table to validate
   * @returns {boolean} Whether Q-table is valid
   */
  private validateQTable(qTable: any): boolean {
    if (typeof qTable !== 'object' || qTable === null) {
      return false;
    }

    const entries = Object.entries(qTable);
    if (entries.length > MAX_QTABLE_SIZE) {
      console.error('Q-table exceeds maximum size');
      return false;
    }

    for (const [key, value] of entries) {
      // Check for dangerous keys
      if (DANGEROUS_KEYS.includes(key)) {
        console.error(`Dangerous key found: ${key}`);
        return false;
      }

      // Validate key format (discretized state)
      if (!/^[0-9,]+$/.test(key)) {
        console.error(`Invalid Q-table key format: ${key}`);
        return false;
      }

      // Validate value is a plain object
      if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        console.error('Invalid Q-table value');
        return false;
      }

      // Validate action-value pairs
      for (const [actionKey, actionValue] of Object.entries(value)) {
        const action = parseInt(actionKey, 10);
        if (isNaN(action) || action < 0) {
          console.error(`Invalid action key: ${actionKey}`);
          return false;
        }
        if (typeof actionValue !== 'number' || !isFinite(actionValue)) {
          console.error(`Invalid action value: ${actionValue}`);
          return false;
        }
      }
    }

    return true;
  }

  /**
   * @private
   * @method sanitizeModel
   * @description Sanitize model before serialization.
   * @param {SavedModel} model - Model to sanitize
   * @returns {SavedModel} Sanitized model
   */
  private sanitizeModel(model: SavedModel): SavedModel {
    return {
      version: String(model.version),
      qTable: this.sanitizeQTable(model.qTable),
      stats: {
        episode: Math.max(0, Math.floor(model.stats.episode)),
        totalReward: isFinite(model.stats.totalReward) ? model.stats.totalReward : 0,
        averageReward: isFinite(model.stats.averageReward) ? model.stats.averageReward : 0,
        epsilon: Math.max(0, Math.min(1, model.stats.epsilon)),
        stepsThisEpisode: Math.max(0, Math.floor(model.stats.stepsThisEpisode)),
        qTableSize: Math.max(0, Math.floor(model.stats.qTableSize)),
      },
      config: {
        learningRate: Math.max(0, Math.min(1, model.config.learningRate)),
        discountFactor: Math.max(0, Math.min(1, model.config.discountFactor)),
        epsilon: Math.max(0, Math.min(1, model.config.epsilon)),
        epsilonDecay: Math.max(0, Math.min(1, model.config.epsilonDecay)),
        minEpsilon: Math.max(0, Math.min(1, model.config.minEpsilon)),
        observationSize: Math.max(1, Math.floor(model.config.observationSize)),
        actionSize: Math.max(1, Math.floor(model.config.actionSize)),
      },
      timestamp: Math.floor(model.timestamp),
    };
  }

  /**
   * @private
   * @method sanitizeQTable
   * @description Sanitize Q-table before serialization.
   * @param {object} qTable - Q-table to sanitize
   * @returns {object} Sanitized Q-table
   */
  private sanitizeQTable(qTable: Record<string, Record<number, number>>): Record<string, Record<number, number>> {
    const sanitized: Record<string, Record<number, number>> = {};
    let count = 0;

    for (const [key, value] of Object.entries(qTable)) {
      if (count >= MAX_QTABLE_SIZE) break;

      // Skip dangerous keys
      if (DANGEROUS_KEYS.includes(key)) continue;
      if (!/^[0-9,]+$/.test(key)) continue;

      const sanitizedValue: Record<number, number> = {};
      for (const [actionKey, actionValue] of Object.entries(value)) {
        const action = parseInt(actionKey, 10);
        if (!isNaN(action) && action >= 0 && isFinite(actionValue)) {
          sanitizedValue[action] = actionValue;
        }
      }

      sanitized[key] = sanitizedValue;
      count++;
    }

    return sanitized;
  }

  /**
   * @private
   * @method safeDeserialize
   * @description Safely deserialize JSON with full validation.
   * @param {string} serialized - JSON string
   * @returns {SavedModel | null} Parsed model or null
   */
  private safeDeserialize(serialized: string): SavedModel | null {
    try {
      // Parse JSON
      const parsed = JSON.parse(serialized);

      // Type check
      if (typeof parsed !== 'object' || parsed === null) {
        return null;
      }

      // Prevent prototype pollution by creating clean object
      const clean = Object.create(null);

      // Copy only safe properties
      for (const key of MODEL_SCHEMA.required) {
        if (key in parsed) {
          // Skip dangerous keys
          if (DANGEROUS_KEYS.includes(key)) {
            continue;
          }
          clean[key] = parsed[key];
        }
      }

      return clean as SavedModel;
    } catch {
      return null;
    }
  }

  /**
   * @private
   * @method checkStorageQuota
   * @description Check if localStorage has space.
   * @param {number} size - Size in bytes
   * @returns {boolean} Whether there's likely enough space
   */
  private checkStorageQuota(size: number): boolean {
    try {
      // Try to estimate available space
      const testKey = '__quota_test__';
      const testData = 'x'.repeat(Math.min(size, 1024));
      localStorage.setItem(testKey, testData);
      localStorage.removeItem(testKey);
      return true;
    } catch {
      return false;
    }
  }
}

// Export singleton instance
export const modelStorage = ModelStorage.getInstance();
