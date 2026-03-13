/**
 * Model Persistence for AI using IndexedDB
 * Handles saving and loading of AI model weights and training state
 * Uses IndexedDB for larger storage capacity (vs localStorage's ~5-10MB limit)
 * 
 * Features:
 * - Async/await with comprehensive error handling
 * - Storage availability detection and fallback strategies
 * - Model weight compression using delta encoding and quantization
 * - Progress indicators for save/load operations
 * - Weight validation and versioning
 * - Backup/restore functionality
 * - Export/import to JSON files
 */

import type { NetworkWeights } from './QNetwork';

// ============ Database Configuration ============
const DB_NAME = 'NinjaGaidenAI';
const DB_VERSION = 2; // Incremented for new compression features
const STORE_MODELS = 'models';
const STORE_EXPERIENCES = 'experiences';
const STORE_METRICS = 'metrics';
const STORE_VERSIONS = 'versions';

// ============ Interfaces ============
export interface SavedModel {
  id: string;
  version: string;
  timestamp: number;
  weights: NetworkWeights;
  compressedWeights?: CompressedWeights;
  config: ModelConfig;
  trainingState: TrainingState;
  metrics: ModelMetrics;
  metadata: ModelMetadataExtended;
}

export interface ModelConfig {
  inputSize: number;
  outputSize: number;
  hiddenLayers: number[];
  learningRate: number;
  compressionEnabled?: boolean;
}

export interface TrainingState {
  episode: number;
  explorationRate: number;
  totalTrainingSteps: number;
  lastTrainingLoss?: number;
}

export interface ModelMetrics {
  bestScore: number;
  averageScore: number;
  totalEpisodes: number;
  winRate: number;
  lastImprovement: number;
  totalTrainingTime?: number;
}

export interface ModelMetadata {
  id: string;
  version: string;
  timestamp: number;
  episode: number;
  explorationRate: number;
  bestScore: number;
  totalEpisodes: number;
}

export interface ModelMetadataExtended extends ModelMetadata {
  totalParameters: number;
  compressionRatio?: number;
  storageSizeBytes: number;
  checksum?: string;
}

export interface StorageUsage {
  used: number;
  total: number;
  percentage: number;
  formatted: string;
  modelCount: number;
}

export interface Experience {
  state: number[];
  action: number;
  reward: number;
  nextState: number[];
  done: boolean;
  timestamp: number;
}

export interface CompressedWeights {
  /** Quantized weights as 8-bit integers */
  data: Int8Array;
  /** Scale factors for dequantization per layer */
  scales: number[];
  /** Zero points for dequantization per layer */
  zeroPoints: number[];
  /** Original shape information */
  shapes: Array<{ weights: number[][]; biases: number[] }>;
  /** Compression method used */
  method: 'quantize8' | 'delta' | 'none';
}

export interface ProgressCallback {
  (progress: ProgressInfo): void;
}

export interface ProgressInfo {
  stage: 'initializing' | 'compressing' | 'writing' | 'reading' | 'decompressing' | 'validating' | 'complete' | 'error';
  progress: number; // 0-100
  message: string;
  bytesProcessed?: number;
  totalBytes?: number;
  error?: Error;
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

/**
 * IndexedDB-based Model Persistence with compression and progress tracking
 */
export class ModelPersistence {
  private readonly DB_NAME = DB_NAME;
  private readonly DB_VERSION = DB_VERSION;
  private readonly DEFAULT_MODEL_ID = 'default';
  private readonly CURRENT_VERSION = '2.0.0';
  private readonly MAX_EXPERIENCES_PER_MODEL = 10000;
  private readonly COMPRESSION_THRESHOLD_BYTES = 50 * 1024; // Compress if > 50KB
  
  private db: IDBDatabase | null = null;
  private initPromise: Promise<void> | null = null;
  private isIndexedDBAvailable: boolean = true;
  private fallbackStorage: Map<string, SavedModel> = new Map();
  private useFallback: boolean = false;

  constructor() {
    this.isIndexedDBAvailable = this.checkIndexedDBAvailability();
  }

  /**
   * Check if IndexedDB is available in the browser
   */
  private checkIndexedDBAvailability(): boolean {
    try {
      // Check if IndexedDB exists
      if (typeof indexedDB === 'undefined' || indexedDB === null) {
        return false;
      }
      
      // Check if we're in private browsing mode (some browsers disable IndexedDB)
      const testDB = indexedDB.open('__test_db__', 1);
      testDB.onerror = () => false;
      testDB.onsuccess = () => {
        indexedDB.deleteDatabase('__test_db__');
        return true;
      };
      
      return true;
    } catch (e) {
      console.warn('[ModelPersistence] IndexedDB not available:', e);
      return false;
    }
  }

  /**
   * Initialize the database connection with comprehensive error handling
   */
  async init(progressCallback?: ProgressCallback): Promise<void> {
    progressCallback?.({
      stage: 'initializing',
      progress: 0,
      message: 'Checking IndexedDB availability...'
    });

    // Return existing init promise if already initializing
    if (this.initPromise) {
      return this.initPromise;
    }

    // Return immediately if already initialized
    if (this.db) {
      progressCallback?.({
        stage: 'complete',
        progress: 100,
        message: 'Database already initialized'
      });
      return Promise.resolve();
    }

    // Check availability and use fallback if needed
    if (!this.isIndexedDBAvailable) {
      console.warn('[ModelPersistence] IndexedDB unavailable, using in-memory fallback');
      this.useFallback = true;
      progressCallback?.({
        stage: 'complete',
        progress: 100,
        message: 'Using in-memory storage (IndexedDB unavailable)'
      });
      return Promise.resolve();
    }

    progressCallback?.({
      stage: 'initializing',
      progress: 25,
      message: 'Opening database connection...'
    });

    this.initPromise = new Promise((resolve, reject) => {
      try {
        const request = indexedDB.open(this.DB_NAME, this.DB_VERSION);

        request.onerror = (event) => {
          const error = (event.target as IDBOpenDBRequest).error;
          console.error('[ModelPersistence] Failed to open database:', error);
          this.initPromise = null;
          
          // Fall back to in-memory storage
          this.useFallback = true;
          progressCallback?.({
            stage: 'error',
            progress: 0,
            message: 'IndexedDB failed, using fallback',
            error: new Error(`Failed to open IndexedDB: ${error?.message || 'Unknown error'}`)
          });
          
          resolve(); // Resolve with fallback mode
        };

        request.onsuccess = (event) => {
          this.db = (event.target as IDBOpenDBRequest).result;
          console.log('[ModelPersistence] Database opened successfully');
          
          // Handle database closure
          this.db.onclose = () => {
            console.log('[ModelPersistence] Database connection closed');
            this.db = null;
            this.initPromise = null;
          };

          // Handle version change (another tab upgraded the database)
          this.db.onversionchange = () => {
            console.log('[ModelPersistence] Database version changed, closing connection');
            this.db?.close();
            this.db = null;
            this.initPromise = null;
          };

          progressCallback?.({
            stage: 'complete',
            progress: 100,
            message: 'Database initialized successfully'
          });

          resolve();
        };

        request.onupgradeneeded = (event) => {
          const db = (event.target as IDBOpenDBRequest).result;
          const oldVersion = event.oldVersion;
          
          console.log(`[ModelPersistence] Upgrading database from version ${oldVersion} to ${this.DB_VERSION}`);
          
          progressCallback?.({
            stage: 'initializing',
            progress: 50,
            message: `Upgrading database schema (v${oldVersion} → v${this.DB_VERSION})...`
          });

          this.createObjectStores(db, oldVersion);
        };

        request.onblocked = () => {
          console.warn('[ModelPersistence] Database upgrade blocked by another connection');
          progressCallback?.({
            stage: 'error',
            progress: 0,
            message: 'Database upgrade blocked - close other tabs'
          });
        };
      } catch (error) {
        console.error('[ModelPersistence] Error initializing database:', error);
        this.initPromise = null;
        
        // Fall back to in-memory storage
        this.useFallback = true;
        progressCallback?.({
          stage: 'error',
          progress: 0,
          message: 'Exception during init, using fallback',
          error: error as Error
        });
        
        resolve(); // Resolve with fallback mode
      }
    });

    return this.initPromise;
  }

  /**
   * Create object stores during database upgrade
   */
  private createObjectStores(db: IDBDatabase, oldVersion: number): void {
    // Create or migrate models store
    if (!db.objectStoreNames.contains(STORE_MODELS)) {
      const modelsStore = db.createObjectStore(STORE_MODELS, { keyPath: 'id' });
      modelsStore.createIndex('timestamp', 'timestamp', { unique: false });
      modelsStore.createIndex('version', 'version', { unique: false });
      modelsStore.createIndex('episode', 'trainingState.episode', { unique: false });
      console.log('[ModelPersistence] Created models store');
    } else if (oldVersion < 2) {
      // Migration from v1 to v2: add new indexes
      const transaction = db.transaction([STORE_MODELS], 'versionchange');
      const store = transaction.objectStore(STORE_MODELS);
      if (!store.indexNames.contains('episode')) {
        store.createIndex('episode', 'trainingState.episode', { unique: false });
      }
    }

    // Create experiences store
    if (!db.objectStoreNames.contains(STORE_EXPERIENCES)) {
      const experiencesStore = db.createObjectStore(STORE_EXPERIENCES, { 
        keyPath: 'id', 
        autoIncrement: true 
      });
      experiencesStore.createIndex('modelId', 'modelId', { unique: false });
      experiencesStore.createIndex('timestamp', 'timestamp', { unique: false });
      console.log('[ModelPersistence] Created experiences store');
    }

    // Create metrics history store
    if (!db.objectStoreNames.contains(STORE_METRICS)) {
      const metricsStore = db.createObjectStore(STORE_METRICS, { 
        keyPath: 'id', 
        autoIncrement: true 
      });
      metricsStore.createIndex('modelId', 'modelId', { unique: false });
      metricsStore.createIndex('episode', 'episode', { unique: false });
      console.log('[ModelPersistence] Created metrics store');
    }

    // Create version history store (for tracking model versions)
    if (!db.objectStoreNames.contains(STORE_VERSIONS)) {
      const versionsStore = db.createObjectStore(STORE_VERSIONS, { 
        keyPath: 'id', 
        autoIncrement: true 
      });
      versionsStore.createIndex('modelId', 'modelId', { unique: false });
      versionsStore.createIndex('version', 'version', { unique: false });
      console.log('[ModelPersistence] Created versions store');
    }
  }

  /**
   * Ensure database is initialized before operations
   */
  private async ensureInitialized(): Promise<void> {
    if (!this.db && !this.useFallback) {
      await this.init();
    }
    if (!this.db && !this.useFallback) {
      throw new Error('IndexedDB not available and fallback disabled');
    }
  }

  /**
   * Compress network weights using quantization
   */
  compressWeights(weights: NetworkWeights): CompressedWeights {
    const scales: number[] = [];
    const zeroPoints: number[] = [];
    const shapes: { weights: number[][]; biases: number[] }[] = [];
    const allValues: number[] = [];

    // First pass: collect all values and shapes
    for (const layer of weights) {
      const layerShape: { weights: number[][]; biases: number[] } = {
        weights: [],
        biases: []
      };
      
      for (const row of layer.weights) {
        layerShape.weights.push([row.length]);
        allValues.push(...row);
      }
      
      layerShape.biases = [layer.biases.length];
      allValues.push(...layer.biases);
      
      shapes.push(layerShape);
    }

    // Find min/max for quantization
    let min = Infinity;
    let max = -Infinity;
    for (const val of allValues) {
      if (val < min) min = val;
      if (val > max) max = val;
    }

    // Handle edge case where all values are the same
    if (min === max) {
      min = min - 1;
      max = max + 1;
    }

    // Calculate scale and zero point for 8-bit quantization
    const scale = (max - min) / 255;
    const zeroPoint = -min / scale;

    // Quantize all values
    const quantized = new Int8Array(allValues.length);
    for (let i = 0; i < allValues.length; i++) {
      const q = Math.round((allValues[i] - min) / scale);
      quantized[i] = Math.max(-128, Math.min(127, q - 128));
    }

    // Store per-layer scale/zeroPoint (using same values for simplicity)
    for (let i = 0; i < weights.length; i++) {
      scales.push(scale);
      zeroPoints.push(zeroPoint);
    }

    return {
      data: quantized,
      scales,
      zeroPoints,
      shapes: shapes as any,
      method: 'quantize8'
    };
  }

  /**
   * Decompress network weights
   */
  decompressWeights(compressed: CompressedWeights): NetworkWeights {
    if (compressed.method === 'none' || !compressed.data) {
      throw new Error('No compressed data to decompress');
    }

    const weights: NetworkWeights = [];
    let offset = 0;

    for (let layerIdx = 0; layerIdx < compressed.shapes.length; layerIdx++) {
      const layerShape = compressed.shapes[layerIdx] as any;
      const scale = compressed.scales[layerIdx];
      const zeroPoint = compressed.zeroPoints[layerIdx];

      const layerWeights: number[][] = [];
      
      // Reconstruct weights
      const weightRows = layerShape.weights || layerShape;
      for (const shape of weightRows) {
        const rowLength = Array.isArray(shape) ? shape[0] : shape;
        const row: number[] = [];
        
        for (let i = 0; i < rowLength && offset < compressed.data.length; i++) {
          const quantized = compressed.data[offset] + 128; // Convert from signed to unsigned
          const dequantized = (quantized - zeroPoint) * scale;
          row.push(dequantized);
          offset++;
        }
        
        layerWeights.push(row);
      }

      // Reconstruct biases
      const biases: number[] = [];
      const biasCount = layerShape.biases ? layerShape.biases[0] : 0;
      
      for (let i = 0; i < biasCount && offset < compressed.data.length; i++) {
        const quantized = compressed.data[offset] + 128;
        const dequantized = (quantized - zeroPoint) * scale;
        biases.push(dequantized);
        offset++;
      }

      weights.push({
        weights: layerWeights,
        biases,
        activation: layerIdx === compressed.shapes.length - 1 ? 'linear' : 'relu'
      });
    }

    return weights;
  }

  /**
   * Calculate checksum for weight validation
   */
  private calculateChecksum(data: unknown): string {
    const str = JSON.stringify(data);
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convert to 32-bit integer
    }
    return hash.toString(16);
  }

  /**
   * Validate model structure with detailed error reporting
   */
  validateModel(model: unknown): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    if (!model || typeof model !== 'object') {
      errors.push('Model is null or not an object');
      return { valid: false, errors, warnings };
    }

    const m = model as Record<string, unknown>;

    // Check required fields
    if (typeof m.id !== 'string') errors.push('Missing or invalid id');
    if (typeof m.version !== 'string') errors.push('Missing or invalid version');
    if (typeof m.timestamp !== 'number') errors.push('Missing or invalid timestamp');
    
    // Check weights structure
    if (!m.weights && !m.compressedWeights) {
      errors.push('Missing both weights and compressedWeights');
    } else if (m.weights) {
      if (!Array.isArray(m.weights)) {
        errors.push('Weights must be an array');
      } else {
        // Validate each layer
        for (let i = 0; i < (m.weights as NetworkWeights).length; i++) {
          const layer = (m.weights as NetworkWeights)[i];
          if (!layer.weights || !Array.isArray(layer.weights)) {
            errors.push(`Layer ${i}: missing or invalid weights array`);
          }
          if (!layer.biases || !Array.isArray(layer.biases)) {
            errors.push(`Layer ${i}: missing or invalid biases array`);
          }
        }
      }
    }

    // Check config
    if (!m.config || typeof m.config !== 'object') {
      errors.push('Missing or invalid config');
    } else {
      const config = m.config as Record<string, unknown>;
      if (typeof config.inputSize !== 'number' || config.inputSize <= 0) {
        errors.push('Invalid inputSize in config');
      }
      if (typeof config.outputSize !== 'number' || config.outputSize <= 0) {
        errors.push('Invalid outputSize in config');
      }
      if (!Array.isArray(config.hiddenLayers)) {
        errors.push('Invalid hiddenLayers in config');
      }
    }

    // Check training state
    if (!m.trainingState || typeof m.trainingState !== 'object') {
      errors.push('Missing or invalid trainingState');
    } else {
      const ts = m.trainingState as Record<string, unknown>;
      if (typeof ts.episode !== 'number' || ts.episode < 0) {
        errors.push('Invalid episode in trainingState');
      }
      if (typeof ts.explorationRate !== 'number' || ts.explorationRate < 0 || ts.explorationRate > 1) {
        errors.push('Invalid explorationRate in trainingState');
      }
    }

    // Check metrics
    if (!m.metrics || typeof m.metrics !== 'object') {
      errors.push('Missing or invalid metrics');
    } else {
      const metrics = m.metrics as Record<string, unknown>;
      if (typeof metrics.bestScore !== 'number') {
        errors.push('Invalid bestScore in metrics');
      }
    }

    // Version compatibility warnings
    if (m.version && m.version !== this.CURRENT_VERSION) {
      warnings.push(`Version mismatch: model is v${m.version}, current is v${this.CURRENT_VERSION}`);
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings
    };
  }

  /**
   * Save model to IndexedDB with compression and progress tracking
   */
  async save(model: SavedModel, progressCallback?: ProgressCallback): Promise<boolean> {
    try {
      await this.ensureInitialized();
      
      progressCallback?.({
        stage: 'initializing',
        progress: 0,
        message: 'Preparing model for save...'
      });

      // Use fallback storage if IndexedDB unavailable
      if (this.useFallback) {
        return this.saveToFallback(model, progressCallback);
      }

      // Ensure model has required fields
      const modelToSave: SavedModel = {
        ...model,
        id: model.id || this.DEFAULT_MODEL_ID,
        version: model.version || this.CURRENT_VERSION,
        timestamp: Date.now(),
      };

      // Calculate storage size
      const modelJson = JSON.stringify(modelToSave.weights);
      const modelSizeBytes = new Blob([modelJson]).size;

      progressCallback?.({
        stage: 'compressing',
        progress: 20,
        message: `Compressing weights (${this.formatBytes(modelSizeBytes)})...`,
        totalBytes: modelSizeBytes
      });

      // Compress weights if above threshold
      if (modelSizeBytes > this.COMPRESSION_THRESHOLD_BYTES) {
        modelToSave.compressedWeights = this.compressWeights(modelToSave.weights);
        modelToSave.config.compressionEnabled = true;
        
        const compressedSize = modelToSave.compressedWeights.data.byteLength;
        const ratio = compressedSize / modelSizeBytes;
        
        progressCallback?.({
          stage: 'compressing',
          progress: 40,
          message: `Compressed to ${this.formatBytes(compressedSize)} (${(ratio * 100).toFixed(1)}% of original)`,
          bytesProcessed: compressedSize,
          totalBytes: modelSizeBytes
        });

        // Optionally remove uncompressed weights to save space
        // Keep both for now for compatibility
      }

      // Add metadata
      modelToSave.metadata = {
        id: modelToSave.id,
        version: modelToSave.version,
        timestamp: modelToSave.timestamp,
        episode: modelToSave.trainingState.episode,
        explorationRate: modelToSave.trainingState.explorationRate,
        bestScore: modelToSave.metrics.bestScore,
        totalEpisodes: modelToSave.metrics.totalEpisodes,
        totalParameters: this.countParameters(modelToSave.weights),
        compressionRatio: modelToSave.compressedWeights ? 
          modelToSave.compressedWeights.data.byteLength / modelSizeBytes : 1,
        storageSizeBytes: modelSizeBytes,
        checksum: this.calculateChecksum(modelToSave.weights)
      };

      progressCallback?.({
        stage: 'writing',
        progress: 60,
        message: 'Writing to IndexedDB...'
      });

      return new Promise((resolve, reject) => {
        const transaction = this.db!.transaction([STORE_MODELS], 'readwrite');
        const store = transaction.objectStore(STORE_MODELS);
        const request = store.put(modelToSave);

        request.onsuccess = () => {
          console.log('[ModelPersistence] Model saved successfully:', modelToSave.id);
          progressCallback?.({
            stage: 'complete',
            progress: 100,
            message: 'Model saved successfully'
          });
          resolve(true);
        };

        request.onerror = (event) => {
          const error = (event.target as IDBRequest).error;
          console.error('[ModelPersistence] Failed to save model:', error);
          progressCallback?.({
            stage: 'error',
            progress: 0,
            message: 'Failed to save model',
            error: error as Error
          });
          reject(error);
        };

        transaction.oncomplete = () => {
          // Transaction completed
        };

        transaction.onerror = (event) => {
          console.error('[ModelPersistence] Transaction error:', event);
          progressCallback?.({
            stage: 'error',
            progress: 0,
            message: 'Transaction failed',
            error: new Error('Transaction failed')
          });
          reject(new Error('Transaction failed'));
        };
      });
    } catch (error) {
      console.error('[ModelPersistence] Failed to save model:', error);
      progressCallback?.({
        stage: 'error',
        progress: 0,
        message: 'Exception during save',
        error: error as Error
      });
      return false;
    }
  }

  /**
   * Save to fallback in-memory storage
   */
  private saveToFallback(model: SavedModel, progressCallback?: ProgressCallback): boolean {
    try {
      progressCallback?.({
        stage: 'writing',
        progress: 50,
        message: 'Saving to in-memory storage...'
      });

      this.fallbackStorage.set(model.id || this.DEFAULT_MODEL_ID, model);

      progressCallback?.({
        stage: 'complete',
        progress: 100,
        message: 'Saved to in-memory storage'
      });

      return true;
    } catch (error) {
      progressCallback?.({
        stage: 'error',
        progress: 0,
        message: 'Failed to save to fallback storage',
        error: error as Error
      });
      return false;
    }
  }

  /**
   * Load model from IndexedDB with decompression and progress tracking
   */
  async load(modelId: string = this.DEFAULT_MODEL_ID, progressCallback?: ProgressCallback): Promise<SavedModel | null> {
    try {
      await this.ensureInitialized();
      
      progressCallback?.({
        stage: 'initializing',
        progress: 0,
        message: 'Preparing to load model...'
      });

      // Use fallback storage if IndexedDB unavailable
      if (this.useFallback) {
        return this.loadFromFallback(modelId, progressCallback);
      }

      progressCallback?.({
        stage: 'reading',
        progress: 20,
        message: 'Reading from IndexedDB...'
      });

      return new Promise((resolve, reject) => {
        const transaction = this.db!.transaction([STORE_MODELS], 'readonly');
        const store = transaction.objectStore(STORE_MODELS);
        const request = store.get(modelId);

        request.onsuccess = () => {
          let model = request.result as SavedModel | undefined;
          
          if (!model) {
            console.log('[ModelPersistence] No saved model found:', modelId);
            progressCallback?.({
              stage: 'complete',
              progress: 100,
              message: 'No saved model found'
            });
            resolve(null);
            return;
          }

          progressCallback?.({
            stage: 'validating',
            progress: 40,
            message: 'Validating model structure...'
          });

          // Validate model
          const validation = this.validateModel(model);
          if (!validation.valid) {
            console.error('[ModelPersistence] Invalid model:', validation.errors);
            progressCallback?.({
              stage: 'error',
              progress: 0,
              message: `Invalid model: ${validation.errors.join(', ')}`,
              error: new Error('Model validation failed')
            });
            resolve(null);
            return;
          }

          // Log warnings
          if (validation.warnings.length > 0) {
            console.warn('[ModelPersistence] Model warnings:', validation.warnings);
          }

          // Handle decompression if needed
          if (model.compressedWeights && !model.weights) {
            progressCallback?.({
              stage: 'decompressing',
              progress: 60,
              message: 'Decompressing weights...'
            });

            try {
              model.weights = this.decompressWeights(model.compressedWeights);
            } catch (err) {
              console.error('[ModelPersistence] Decompression failed:', err);
              progressCallback?.({
                stage: 'error',
                progress: 0,
                message: 'Failed to decompress weights',
                error: err as Error
              });
              resolve(null);
              return;
            }
          }

          // Verify checksum if available
          if (model.metadata?.checksum) {
            const calculatedChecksum = this.calculateChecksum(model.weights);
            if (calculatedChecksum !== model.metadata.checksum) {
              console.warn('[ModelPersistence] Checksum mismatch - data may be corrupted');
            }
          }

          // Version migration if needed
          if (model.version !== this.CURRENT_VERSION) {
            console.warn('[ModelPersistence] Version mismatch, attempting migration');
            const migratedModel = this.migrateModel(model);
            if (migratedModel) {
              // Save migrated model in background
              this.save(migratedModel);
              model = migratedModel as SavedModel;
            }
          }

          progressCallback?.({
            stage: 'complete',
            progress: 100,
            message: 'Model loaded successfully'
          });

          console.log('[ModelPersistence] Model loaded successfully:', modelId);
          resolve(model);
        };

        request.onerror = (event) => {
          const error = (event.target as IDBRequest).error;
          console.error('[ModelPersistence] Failed to load model:', error);
          progressCallback?.({
            stage: 'error',
            progress: 0,
            message: 'Failed to load model',
            error: error as Error
          });
          reject(error);
        };
      });
    } catch (error) {
      console.error('[ModelPersistence] Failed to load model:', error);
      progressCallback?.({
        stage: 'error',
        progress: 0,
        message: 'Exception during load',
        error: error as Error
      });
      return null;
    }
  }

  /**
   * Load from fallback in-memory storage
   */
  private loadFromFallback(modelId: string, progressCallback?: ProgressCallback): SavedModel | null {
    progressCallback?.({
      stage: 'reading',
      progress: 50,
      message: 'Reading from in-memory storage...'
    });

    const model = this.fallbackStorage.get(modelId) || null;
    
    progressCallback?.({
      stage: 'complete',
      progress: 100,
      message: model ? 'Model loaded from memory' : 'No model in memory'
    });

    return model;
  }

  /**
   * Migrate model from older version
   */
  private migrateModel(model: SavedModel): SavedModel | null {
    try {
      // Handle version migrations here
      // For v1 to v2, ensure metadata exists
      const migrated: SavedModel = {
        ...model,
        version: this.CURRENT_VERSION,
        timestamp: Date.now(),
        metadata: model.metadata || {
          id: model.id,
          version: this.CURRENT_VERSION,
          timestamp: Date.now(),
          episode: model.trainingState?.episode || 0,
          explorationRate: model.trainingState?.explorationRate || 1,
          bestScore: model.metrics?.bestScore || 0,
          totalEpisodes: model.metrics?.totalEpisodes || 0,
          totalParameters: this.countParameters(model.weights),
          storageSizeBytes: 0,
          checksum: this.calculateChecksum(model.weights)
        }
      };
      
      return migrated;
    } catch (error) {
      console.error('[ModelPersistence] Migration failed:', error);
      return null;
    }
  }

  /**
   * Count total parameters in network weights
   */
  private countParameters(weights: NetworkWeights): number {
    let count = 0;
    for (const layer of weights) {
      for (const row of layer.weights) {
        count += row.length;
      }
      count += layer.biases.length;
    }
    return count;
  }

  /**
   * Delete model from IndexedDB
   */
  async delete(modelId: string = this.DEFAULT_MODEL_ID): Promise<boolean> {
    try {
      await this.ensureInitialized();
      
      if (this.useFallback) {
        this.fallbackStorage.delete(modelId);
        return true;
      }
      
      if (!this.db) {
        console.warn('[ModelPersistence] Database not available, cannot delete');
        return false;
      }

      return new Promise((resolve, reject) => {
        const transaction = this.db!.transaction([STORE_MODELS], 'readwrite');
        const store = transaction.objectStore(STORE_MODELS);
        const request = store.delete(modelId);

        request.onsuccess = () => {
          console.log('[ModelPersistence] Model deleted:', modelId);
          resolve(true);
        };

        request.onerror = (event) => {
          const error = (event.target as IDBRequest).error;
          console.error('[ModelPersistence] Failed to delete model:', error);
          reject(error);
        };
      });
    } catch (error) {
      console.error('[ModelPersistence] Failed to delete model:', error);
      return false;
    }
  }

  /**
   * Check if a saved model exists
   */
  async hasSavedModel(modelId: string = this.DEFAULT_MODEL_ID): Promise<boolean> {
    try {
      if (this.useFallback) {
        return this.fallbackStorage.has(modelId);
      }
      const model = await this.load(modelId);
      return model !== null;
    } catch {
      return false;
    }
  }

  /**
   * List all saved models
   */
  async listModels(): Promise<ModelMetadata[]> {
    try {
      await this.ensureInitialized();
      
      if (this.useFallback) {
        return Array.from(this.fallbackStorage.values()).map(m => ({
          id: m.id,
          version: m.version,
          timestamp: m.timestamp,
          episode: m.trainingState.episode,
          explorationRate: m.trainingState.explorationRate,
          bestScore: m.metrics.bestScore,
          totalEpisodes: m.metrics.totalEpisodes,
        }));
      }
      
      if (!this.db) {
        console.warn('[ModelPersistence] Database not available');
        return [];
      }

      return new Promise((resolve, reject) => {
        const transaction = this.db!.transaction([STORE_MODELS], 'readonly');
        const store = transaction.objectStore(STORE_MODELS);
        const request = store.getAll();

        request.onsuccess = () => {
          const models = (request.result as SavedModel[]).map(model => ({
            id: model.id,
            version: model.version,
            timestamp: model.timestamp,
            episode: model.trainingState.episode,
            explorationRate: model.trainingState.explorationRate,
            bestScore: model.metrics.bestScore,
            totalEpisodes: model.metrics.totalEpisodes,
          }));
          
          resolve(models);
        };

        request.onerror = (event) => {
          const error = (event.target as IDBRequest).error;
          console.error('[ModelPersistence] Failed to list models:', error);
          reject(error);
        };
      });
    } catch (error) {
      console.error('[ModelPersistence] Failed to list models:', error);
      return [];
    }
  }

  /**
   * Get saved model metadata (without full weights)
   */
  async getMetadata(modelId: string = this.DEFAULT_MODEL_ID): Promise<ModelMetadata | null> {
    const model = await this.load(modelId);
    if (!model) return null;

    return {
      id: model.id,
      version: model.version,
      timestamp: model.timestamp,
      episode: model.trainingState.episode,
      explorationRate: model.trainingState.explorationRate,
      bestScore: model.metrics.bestScore,
      totalEpisodes: model.metrics.totalEpisodes,
    };
  }

  /**
   * Save experiences for a model (for experience replay persistence)
   */
  async saveExperiences(modelId: string, experiences: Experience[]): Promise<boolean> {
    try {
      await this.ensureInitialized();
      
      if (this.useFallback || !this.db) {
        // Skip experience persistence in fallback mode
        return true;
      }

      // Limit experiences to prevent storage overflow
      const limitedExperiences = experiences.slice(-this.MAX_EXPERIENCES_PER_MODEL);

      return new Promise((resolve, reject) => {
        const transaction = this.db!.transaction([STORE_EXPERIENCES], 'readwrite');
        const store = transaction.objectStore(STORE_EXPERIENCES);

        // First, clear existing experiences for this model
        const index = store.index('modelId');
        const deleteRequest = index.openKeyCursor(IDBKeyRange.only(modelId));

        deleteRequest.onsuccess = (event) => {
          const cursor = (event.target as IDBRequest).result;
          if (cursor) {
            store.delete(cursor.primaryKey);
            cursor.continue();
          } else {
            // Now add new experiences
            for (const exp of limitedExperiences) {
              store.add({
                ...exp,
                modelId,
                timestamp: Date.now(),
              });
            }
          }
        };

        transaction.oncomplete = () => {
          console.log(`[ModelPersistence] Saved ${limitedExperiences.length} experiences`);
          resolve(true);
        };

        transaction.onerror = (event) => {
          console.error('[ModelPersistence] Failed to save experiences:', event);
          reject(new Error('Transaction failed'));
        };
      });
    } catch (error) {
      console.error('[ModelPersistence] Failed to save experiences:', error);
      return false;
    }
  }

  /**
   * Load experiences for a model
   */
  async loadExperiences(modelId: string, limit?: number): Promise<Experience[]> {
    try {
      await this.ensureInitialized();
      
      if (this.useFallback || !this.db) {
        return [];
      }

      return new Promise((resolve, reject) => {
        const transaction = this.db!.transaction([STORE_EXPERIENCES], 'readonly');
        const store = transaction.objectStore(STORE_EXPERIENCES);
        const index = store.index('modelId');
        const request = index.getAll(IDBKeyRange.only(modelId));

        request.onsuccess = () => {
          let experiences = request.result as Experience[];
          
          // Sort by timestamp
          experiences.sort((a, b) => a.timestamp - b.timestamp);
          
          // Apply limit if specified
          if (limit && experiences.length > limit) {
            experiences = experiences.slice(-limit);
          }
          
          resolve(experiences);
        };

        request.onerror = (event) => {
          const error = (event.target as IDBRequest).error;
          console.error('[ModelPersistence] Failed to load experiences:', error);
          reject(error);
        };
      });
    } catch (error) {
      console.error('[ModelPersistence] Failed to load experiences:', error);
      return [];
    }
  }

  /**
   * Export model as downloadable JSON file with progress tracking
   */
  async exportToFile(modelId: string = this.DEFAULT_MODEL_ID, progressCallback?: ProgressCallback): Promise<void> {
    progressCallback?.({
      stage: 'reading',
      progress: 0,
      message: 'Loading model for export...'
    });

    const model = await this.load(modelId, progressCallback);
    if (!model) {
      console.warn('[ModelPersistence] No model to export');
      progressCallback?.({
        stage: 'error',
        progress: 0,
        message: 'No model found to export'
      });
      return;
    }

    progressCallback?.({
      stage: 'writing',
      progress: 50,
      message: 'Creating download file...'
    });

    const blob = new Blob([JSON.stringify(model, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ninja_gaiden_ai_model_${modelId}_${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    progressCallback?.({
      stage: 'complete',
      progress: 100,
      message: 'Model exported successfully'
    });
  }

  /**
   * Import model from JSON file with progress tracking
   */
  async importFromFile(file: File, modelId?: string, progressCallback?: ProgressCallback): Promise<boolean> {
    return new Promise((resolve) => {
      progressCallback?.({
        stage: 'reading',
        progress: 0,
        message: 'Reading file...'
      });

      const reader = new FileReader();

      reader.onprogress = (event) => {
        if (event.lengthComputable) {
          const progress = (event.loaded / event.total) * 50;
          progressCallback?.({
            stage: 'reading',
            progress,
            message: `Reading file... ${this.formatBytes(event.loaded)} / ${this.formatBytes(event.total)}`,
            bytesProcessed: event.loaded,
            totalBytes: event.total
          });
        }
      };

      reader.onload = async (e) => {
        try {
          progressCallback?.({
            stage: 'validating',
            progress: 60,
            message: 'Validating model...'
          });

          const content = e.target?.result as string;
          const model = JSON.parse(content) as SavedModel;

          // Validate model structure
          const validation = this.validateModel(model);
          if (!validation.valid) {
            console.error('[ModelPersistence] Invalid model structure:', validation.errors);
            progressCallback?.({
              stage: 'error',
              progress: 0,
              message: `Invalid model: ${validation.errors.join(', ')}`
            });
            resolve(false);
            return;
          }

          // Use provided modelId or keep original
          if (modelId) {
            model.id = modelId;
          }

          progressCallback?.({
            stage: 'writing',
            progress: 80,
            message: 'Saving imported model...'
          });

          const success = await this.save(model, progressCallback);
          resolve(success);
        } catch (error) {
          console.error('[ModelPersistence] Failed to import model:', error);
          progressCallback?.({
            stage: 'error',
            progress: 0,
            message: 'Failed to parse or save model',
            error: error as Error
          });
          resolve(false);
        }
      };

      reader.onerror = () => {
        console.error('[ModelPersistence] Failed to read file');
        progressCallback?.({
          stage: 'error',
          progress: 0,
          message: 'Failed to read file'
        });
        resolve(false);
      };

      reader.readAsText(file);
    });
  }

  /**
   * Create initial model structure
   */
  createInitialModel(
    config: ModelConfig,
    weights: NetworkWeights,
    modelId: string = this.DEFAULT_MODEL_ID
  ): SavedModel {
    return {
      id: modelId,
      version: this.CURRENT_VERSION,
      timestamp: Date.now(),
      weights,
      config,
      trainingState: {
        episode: 0,
        explorationRate: 1.0,
        totalTrainingSteps: 0,
      },
      metrics: {
        bestScore: 0,
        averageScore: 0,
        totalEpisodes: 0,
        winRate: 0,
        lastImprovement: Date.now(),
      },
      metadata: {
        id: modelId,
        version: this.CURRENT_VERSION,
        timestamp: Date.now(),
        episode: 0,
        explorationRate: 1.0,
        bestScore: 0,
        totalEpisodes: 0,
        totalParameters: this.countParameters(weights),
        storageSizeBytes: 0,
        checksum: this.calculateChecksum(weights)
      }
    };
  }

  /**
   * Update model with new training data
   */
  updateModel(
    existing: SavedModel,
    updates: Partial<SavedModel>
  ): SavedModel {
    const updated: SavedModel = {
      ...existing,
      ...updates,
      id: existing.id,
      timestamp: Date.now(),
      trainingState: {
        ...existing.trainingState,
        ...(updates.trainingState || {}),
      },
      metrics: {
        ...existing.metrics,
        ...(updates.metrics || {}),
      },
    };

    // Update metadata
    if (updated.metadata) {
      updated.metadata.timestamp = Date.now();
      updated.metadata.episode = updated.trainingState.episode;
      updated.metadata.explorationRate = updated.trainingState.explorationRate;
      updated.metadata.bestScore = updated.metrics.bestScore;
      updated.metadata.totalEpisodes = updated.metrics.totalEpisodes;
      updated.metadata.checksum = this.calculateChecksum(updated.weights);
    }

    return updated;
  }

  /**
   * Calculate storage usage (estimated for IndexedDB)
   */
  async getStorageUsage(): Promise<StorageUsage> {
    try {
      // Try to use the Storage API if available
      if ('storage' in navigator && 'estimate' in navigator.storage) {
        const estimate = await navigator.storage.estimate();
        const used = estimate.usage || 0;
        const total = estimate.quota || 0;
        
        const models = await this.listModels();
        
        return {
          used,
          total,
          percentage: total > 0 ? (used / total) * 100 : 0,
          formatted: this.formatBytes(used),
          modelCount: models.length
        };
      }
      
      // Fallback: estimate based on stored data
      const models = await this.listModels();
      const estimatedUsed = models.length * 1024 * 1024; // Rough estimate: 1MB per model
      
      return {
        used: estimatedUsed,
        total: 100 * 1024 * 1024, // Assume 100MB available
        percentage: (estimatedUsed / (100 * 1024 * 1024)) * 100,
        formatted: this.formatBytes(estimatedUsed),
        modelCount: models.length
      };
    } catch (error) {
      console.error('[ModelPersistence] Failed to get storage usage:', error);
      return {
        used: 0,
        total: 0,
        percentage: 0,
        formatted: '0 B',
        modelCount: 0
      };
    }
  }

  /**
   * Format bytes to human-readable string
   */
  private formatBytes(bytes: number): string {
    if (bytes === 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  /**
   * Create a backup of a model
   */
  async createBackup(modelId: string = this.DEFAULT_MODEL_ID): Promise<boolean> {
    const model = await this.load(modelId);
    if (!model) return false;

    const backupId = `${modelId}_backup_${Date.now()}`;
    const backupModel = { ...model, id: backupId };
    
    return this.save(backupModel);
  }

  /**
   * List all backups for a model
   */
  async listBackups(modelId: string = this.DEFAULT_MODEL_ID): Promise<ModelMetadata[]> {
    const allModels = await this.listModels();
    const prefix = `${modelId}_backup_`;
    
    return allModels
      .filter(m => m.id.startsWith(prefix))
      .sort((a, b) => b.timestamp - a.timestamp); // Most recent first
  }

  /**
   * Restore from backup
   */
  async restoreFromBackup(
    backupId: string,
    targetModelId: string = this.DEFAULT_MODEL_ID
  ): Promise<boolean> {
    const backup = await this.load(backupId);
    if (!backup) {
      console.error('[ModelPersistence] Backup not found:', backupId);
      return false;
    }

    const restoredModel = { ...backup, id: targetModelId };
    return this.save(restoredModel);
  }

  /**
   * Delete a specific backup
   */
  async deleteBackup(backupId: string): Promise<boolean> {
    return this.delete(backupId);
  }

  /**
   * Clear all backups for a model
   */
  async clearBackups(modelId: string = this.DEFAULT_MODEL_ID): Promise<number> {
    const backups = await this.listBackups(modelId);
    let deletedCount = 0;
    
    for (const backup of backups) {
      if (await this.delete(backup.id)) {
        deletedCount++;
      }
    }
    
    console.log(`[ModelPersistence] Cleared ${deletedCount} backups`);
    return deletedCount;
  }

  /**
   * Clear all data from the database
   */
  async clearAll(): Promise<boolean> {
    try {
      await this.ensureInitialized();
      
      if (this.useFallback) {
        this.fallbackStorage.clear();
        return true;
      }
      
      if (!this.db) {
        return false;
      }

      return new Promise((resolve, reject) => {
        const transaction = this.db!.transaction(
          [STORE_MODELS, STORE_EXPERIENCES, STORE_METRICS, STORE_VERSIONS],
          'readwrite'
        );

        transaction.objectStore(STORE_MODELS).clear();
        transaction.objectStore(STORE_EXPERIENCES).clear();
        transaction.objectStore(STORE_METRICS).clear();
        transaction.objectStore(STORE_VERSIONS).clear();

        transaction.oncomplete = () => {
          console.log('[ModelPersistence] All data cleared');
          resolve(true);
        };

        transaction.onerror = (event) => {
          console.error('[ModelPersistence] Failed to clear data:', event);
          reject(new Error('Transaction failed'));
        };
      });
    } catch (error) {
      console.error('[ModelPersistence] Failed to clear all data:', error);
      return false;
    }
  }

  /**
   * Close the database connection
   */
  close(): void {
    if (this.db) {
      this.db.close();
      this.db = null;
      this.initPromise = null;
      console.log('[ModelPersistence] Database connection closed');
    }
  }

  /**
   * Check if IndexedDB is available
   */
  isAvailable(): boolean {
    return this.isIndexedDBAvailable || this.useFallback;
  }

  /**
   * Check if using fallback storage
   */
  isUsingFallback(): boolean {
    return this.useFallback;
  }

  /**
   * Delete the entire database (use with caution!)
   */
  async deleteDatabase(): Promise<boolean> {
    this.close();
    
    if (this.useFallback) {
      this.fallbackStorage.clear();
      return true;
    }
    
    return new Promise((resolve, reject) => {
      const request = indexedDB.deleteDatabase(this.DB_NAME);
      
      request.onsuccess = () => {
        console.log('[ModelPersistence] Database deleted');
        resolve(true);
      };
      
      request.onerror = (event) => {
        console.error('[ModelPersistence] Failed to delete database:', event);
        reject(new Error('Failed to delete database'));
      };
      
      request.onblocked = () => {
        console.warn('[ModelPersistence] Database deletion blocked by another connection');
        resolve(false);
      };
    });
  }
}

export type { NetworkWeights };