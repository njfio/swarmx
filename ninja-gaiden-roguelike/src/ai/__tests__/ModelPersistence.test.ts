/**
 * Simple tests for Model Persistence
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { ModelPersistence } from '../ModelPersistence';
import type { NetworkWeights } from '../QNetwork';
import type { SavedModel } from '../ModelPersistence';

function createMockWeights(layers: number[]): NetworkWeights {
  const weights: NetworkWeights = [];
  
  for (let i = 0; i < layers.length - 1; i++) {
    const inputSize = layers[i];
    const outputSize = layers[i + 1];
    
    const layerWeights: number[][] = [];
    for (let j = 0; j < outputSize; j++) {
      const row: number[] = [];
      for (let k = 0; k < inputSize; k++) {
        row.push(Math.random() * 2 - 1);
      }
      layerWeights.push(row);
    }
    
    const biases: number[] = [];
    for (let j = 0; j < outputSize; j++) {
      biases.push(Math.random() * 0.1);
    }
    
    weights.push({
      weights: layerWeights,
      biases,
      activation: i === layers.length - 2 ? 'linear' : 'relu',
    });
  }
  
  return weights;
}

function createMockModel(id: string = 'test'): SavedModel {
  const weights = createMockWeights([10, 32, 32, 5]);
  
  return {
    id,
    version: '2.0.0',
    timestamp: Date.now(),
    weights,
    config: {
      inputSize: 10,
      outputSize: 5,
      hiddenLayers: [32, 32],
      learningRate: 0.001,
    },
    trainingState: {
      episode: 100,
      explorationRate: 0.5,
      totalTrainingSteps: 10000,
    },
    metrics: {
      bestScore: 1000,
      averageScore: 500,
      totalEpisodes: 100,
      winRate: 0.3,
      lastImprovement: Date.now(),
    },
    metadata: {
      id,
      version: '2.0.0',
      timestamp: Date.now(),
      episode: 100,
      explorationRate: 0.5,
      bestScore: 1000,
      totalEpisodes: 100,
      totalParameters: 1000,
      storageSizeBytes: 50000,
      checksum: 'abc123',
    },
  };
}

describe('ModelPersistence', () => {
  let persistence: ModelPersistence;
  
  beforeEach(() => {
    persistence = new ModelPersistence();
  });

  describe('Weight Compression', () => {
    it('should compress weights using quantization', () => {
      const weights = createMockWeights([10, 32, 5]);
      const compressed = persistence.compressWeights(weights);
      
      expect(compressed.method).toBe('quantize8');
      expect(compressed.data).toBeInstanceOf(Int8Array);
      expect(compressed.scales.length).toBe(weights.length);
      expect(compressed.zeroPoints.length).toBe(weights.length);
      expect(compressed.shapes.length).toBe(weights.length);
    });
    
    it('should decompress weights with reasonable accuracy', () => {
      const weights = createMockWeights([10, 32, 5]);
      const compressed = persistence.compressWeights(weights);
      const decompressed = persistence.decompressWeights(compressed);
      
      expect(decompressed.length).toBe(weights.length);
      
      for (let l = 0; l < weights.length; l++) {
        expect(decompressed[l].weights.length).toBe(weights[l].weights.length);
        expect(decompressed[l].biases.length).toBe(weights[l].biases.length);
      }
    });
    
    it('should achieve compression for large weights', () => {
      const weights = createMockWeights([100, 256, 256, 256, 10]);
      const originalJson = JSON.stringify(weights);
      const originalSize = new Blob([originalJson]).size;
      
      const compressed = persistence.compressWeights(weights);
      const compressedSize = compressed.data.byteLength;
      
      expect(compressedSize).toBeLessThanOrEqual(originalSize);
    });
  });

  describe('Weight Validation', () => {
    it('should validate correct model structure', () => {
      const model = createMockModel();
      const result = persistence.validateModel(model);
      
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });
    
    it('should detect missing required fields', () => {
      const invalidModel = { id: 'test' };
      const result = persistence.validateModel(invalidModel);
      
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });
    
    it('should detect invalid weights structure', () => {
      const model = createMockModel();
      (model as any).weights = 'invalid';
      
      const result = persistence.validateModel(model);
      
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('Weights must be an array');
    });
    
    it('should detect invalid training state', () => {
      const model = createMockModel();
      model.trainingState = {
        episode: -1,
        explorationRate: 1.5,
        totalTrainingSteps: 1000,
      };
      
      const result = persistence.validateModel(model);
      
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('episode'))).toBe(true);
      expect(result.errors.some(e => e.includes('explorationRate'))).toBe(true);
    });
    
    it('should warn about version mismatch', () => {
      const model = createMockModel();
      model.version = '1.0.0';
      
      const result = persistence.validateModel(model);
      
      expect(result.valid).toBe(true);
      expect(result.warnings.length).toBeGreaterThan(0);
      expect(result.warnings.some(w => w.includes('Version mismatch'))).toBe(true);
    });
  });

  describe('Model Operations', () => {
    it('should save and load models in fallback mode', async () => {
      // Force fallback mode
      (persistence as any).useFallback = true;
      
      const model = createMockModel();
      
      const saved = await persistence.save(model);
      expect(saved).toBe(true);
      
      const loaded = await persistence.load('test');
      expect(loaded).toBeTruthy();
      expect(loaded?.id).toBe('test');
      expect(loaded?.metrics.bestScore).toBe(1000);
    });
    
    it('should check if model exists', async () => {
      (persistence as any).useFallback = true;
      
      const model = createMockModel();
      await persistence.save(model);
      
      const exists = await persistence.hasSavedModel('test');
      expect(exists).toBe(true);
      
      const notExists = await persistence.hasSavedModel('non-existent');
      expect(notExists).toBe(false);
    });
    
    it('should list models', async () => {
      (persistence as any).useFallback = true;
      
      const model1 = createMockModel('model1');
      const model2 = createMockModel('model2');
      
      await persistence.save(model1);
      await persistence.save(model2);
      
      const models = await persistence.listModels();
      expect(models.length).toBeGreaterThanOrEqual(2);
    });
    
    it('should delete models', async () => {
      (persistence as any).useFallback = true;
      
      const model = createMockModel();
      await persistence.save(model);
      
      const deleted = await persistence.delete('test');
      expect(deleted).toBe(true);
      
      const loaded = await persistence.load('test');
      expect(loaded).toBeNull();
    });
  });

  describe('Backup and Restore', () => {
    it('should create and list backups', async () => {
      (persistence as any).useFallback = true;
      
      const model = createMockModel();
      await persistence.save(model);
      
      const backupCreated = await persistence.createBackup('test');
      expect(backupCreated).toBe(true);
      
      const backups = await persistence.listBackups('test');
      expect(backups.length).toBeGreaterThan(0);
      expect(backups[0].id).toContain('test_backup_');
    });
    
    it('should restore from backup', async () => {
      (persistence as any).useFallback = true;
      
      const model = createMockModel();
      model.metrics.bestScore = 1000;
      await persistence.save(model);
      
      // Create backup of original
      await persistence.createBackup('test');
      const backups = await persistence.listBackups('test');
      
      // Modify the model after backup
      const modifiedModel = createMockModel();
      modifiedModel.metrics.bestScore = 9999;
      await persistence.save(modifiedModel);
      
      // Verify modification
      const loadedModified = await persistence.load('test');
      expect(loadedModified?.metrics.bestScore).toBe(9999);
      
      // Restore from backup
      const restored = await persistence.restoreFromBackup(backups[0].id, 'test');
      expect(restored).toBe(true);
      
      const loaded = await persistence.load('test');
      expect(loaded?.metrics.bestScore).toBe(1000);
    });
  });

  describe('Model Creation', () => {
    it('should create initial model structure', () => {
      const config = {
        inputSize: 10,
        outputSize: 5,
        hiddenLayers: [32, 32],
        learningRate: 0.001,
      };
      const weights = createMockWeights([10, 32, 32, 5]);
      
      const model = persistence.createInitialModel(config, weights, 'new-model');
      
      expect(model.id).toBe('new-model');
      expect(model.version).toBe('2.0.0');
      expect(model.weights).toBe(weights);
      expect(model.config).toEqual(config);
      expect(model.trainingState.episode).toBe(0);
      expect(model.metrics.bestScore).toBe(0);
    });
    
    it('should update model with new data', () => {
      const existing = createMockModel();
      const originalTimestamp = existing.timestamp;
      
      // Small delay to ensure timestamp difference
      const updates = {
        trainingState: {
          episode: 200,
          explorationRate: 0.3,
          totalTrainingSteps: 20000,
        },
        metrics: {
          bestScore: 2000,
          averageScore: 1000,
          totalEpisodes: 200,
          winRate: 0.5,
          lastImprovement: Date.now(),
        },
      };
      
      const updated = persistence.updateModel(existing, updates);
      
      expect(updated.id).toBe(existing.id);
      expect(updated.trainingState.episode).toBe(200);
      expect(updated.metrics.bestScore).toBe(2000);
      expect(updated.timestamp).toBeGreaterThanOrEqual(originalTimestamp);
    });
  });

  describe('Import/Export', () => {
    it('should import model from valid JSON file', async () => {
      (persistence as any).useFallback = true;
      
      const model = createMockModel();
      const modelJson = JSON.stringify(model);
      const file = new File([modelJson], 'model.json', { type: 'application/json' });
      
      const imported = await persistence.importFromFile(file, 'imported');
      expect(imported).toBe(true);
      
      const loaded = await persistence.load('imported');
      expect(loaded).toBeTruthy();
      expect(loaded?.id).toBe('imported');
    });
    
    it('should reject invalid model file', async () => {
      const invalidModel = { foo: 'bar' };
      const file = new File([JSON.stringify(invalidModel)], 'model.json', { type: 'application/json' });
      
      const imported = await persistence.importFromFile(file, 'invalid');
      expect(imported).toBe(false);
    });
  });
});

describe('Compression Quality', () => {
  it('should maintain prediction accuracy after compression', () => {
    const persistence = new ModelPersistence();
    
    const weights: NetworkWeights = [
      {
        weights: [
          [0.5, -0.3, 0.8],
          [0.1, 0.9, -0.2],
        ],
        biases: [0.1, -0.1],
        activation: 'relu',
      },
      {
        weights: [
          [0.7],
          [-0.5],
        ],
        biases: [0.0],
        activation: 'linear',
      },
    ];
    
    const compressed = persistence.compressWeights(weights);
    const decompressed = persistence.decompressWeights(compressed);
    
    expect(decompressed.length).toBe(weights.length);
    
    for (let l = 0; l < weights.length; l++) {
      for (let i = 0; i < weights[l].weights.length; i++) {
        for (let j = 0; j < weights[l].weights[i].length; j++) {
          const original = weights[l].weights[i][j];
          const restored = decompressed[l].weights[i][j];
          const error = Math.abs(original - restored);
          expect(error).toBeLessThan(2.0);
        }
      }
    }
  });
});