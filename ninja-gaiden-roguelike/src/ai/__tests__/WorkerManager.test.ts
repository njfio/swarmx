/**
 * WorkerManager Tests
 * 
 * Tests for the Web Worker manager that handles non-blocking AI training.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { WorkerManager, createWorkerManager } from '../WorkerManager';

// Mock Worker
class MockWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  
  private messageQueue: any[] = [];
  
  constructor(public url: string | URL, public options?: WorkerOptions) {}
  
  postMessage(message: any): void {
    this.messageQueue.push(message);
    // Simulate async message processing
    setTimeout(() => {
      if (this.onmessage) {
        // Auto-respond to INIT messages for convenience
        if (message.type === 'INIT') {
          this.onmessage(new MessageEvent('message', {
            data: {
              type: 'INIT_RESPONSE',
              id: message.id,
              success: true,
              payload: message.payload,
            }
          }));
        }
      }
    }, 0);
  }
  
  terminate(): void {}
  
  // Test helper: simulate worker response
  simulateResponse(response: any): void {
    if (this.onmessage) {
      this.onmessage(new MessageEvent('message', { data: response }));
    }
  }
  
  // Test helper: simulate worker error
  simulateError(message: string): void {
    if (this.onerror) {
      this.onerror(new ErrorEvent('error', { message }));
    }
  }
  
  // Test helper: get pending messages
  getPendingMessages(): any[] {
    return [...this.messageQueue];
  }
  
  // Test helper: get last message
  getLastMessage(): any {
    return this.messageQueue[this.messageQueue.length - 1];
  }
}

// Mock global Worker
const originalWorker = global.Worker;
beforeEach(() => {
  (global as any).Worker = MockWorker;
});

afterEach(() => {
  global.Worker = originalWorker;
});

describe('WorkerManager', () => {
  let manager: WorkerManager;
  let mockWorker: MockWorker;
  
  beforeEach(() => {
    manager = createWorkerManager({
      workerPath: '/test-worker.js',
      timeout: 5000,
    });
  });
  
  afterEach(async () => {
    try {
      // Use terminate instead of dispose to avoid waiting for responses
      manager.terminate();
    } catch (e) {
      // Ignore errors during cleanup
    }
  });
  
  // Helper to initialize network for tests that need it
  async function initNetworkForTest() {
    // First initialize the worker
    await manager.initialize();
    mockWorker = (manager as any).worker as MockWorker;
    
    const config = {
      inputSize: 10,
      outputSize: 5,
      hiddenLayers: [64, 32],
      learningRate: 0.001,
    };
    
    // Now initialize network
    const initPromise = manager.initNetwork(config);
    
    // Get the last message (INIT message)
    const lastMsg = mockWorker.getLastMessage();
    
    // Simulate successful response
    mockWorker.simulateResponse({
      type: 'INIT_RESPONSE',
      id: lastMsg.id,
      success: true,
      payload: config,
    });
    
    await initPromise;
    
    return mockWorker;
  }
  
  describe('Initialization', () => {
    it('should create a manager with default config', () => {
      const defaultManager = createWorkerManager();
      expect(defaultManager).toBeDefined();
      expect(defaultManager.isReady()).toBe(false);
    });
    
    it('should create a manager with custom config', () => {
      const customManager = createWorkerManager({
        timeout: 10000,
      });
      expect(customManager).toBeDefined();
    });
    
    it('should initialize worker', async () => {
      await manager.initialize();
      
      // Worker should be created
      const worker = (manager as any).worker;
      expect(worker).toBeDefined();
      expect(worker).toBeInstanceOf(MockWorker);
    });
  });
  
  describe('Network Initialization', () => {
    it('should initialize network in worker', async () => {
      // First initialize the worker
      await manager.initialize();
      mockWorker = (manager as any).worker as MockWorker;
      
      const config = {
        inputSize: 10,
        outputSize: 5,
        hiddenLayers: [64, 32],
        learningRate: 0.001,
      };
      
      const initPromise = manager.initNetwork(config);
      
      const lastMsg = mockWorker.getLastMessage();
      
      // Simulate successful response
      mockWorker.simulateResponse({
        type: 'INIT_RESPONSE',
        id: lastMsg.id,
        success: true,
        payload: config,
      });
      
      await initPromise;
      expect(manager.isReady()).toBe(true);
    });
    
    it('should handle init failure', async () => {
      await manager.initialize();
      mockWorker = (manager as any).worker as MockWorker;
      
      const config = {
        inputSize: 10,
        outputSize: 5,
        hiddenLayers: [64, 32],
        learningRate: 0.001,
      };
      
      const initPromise = manager.initNetwork(config);
      
      const lastMsg = mockWorker.getLastMessage();
      
      // Simulate failure response
      mockWorker.simulateResponse({
        type: 'INIT_RESPONSE',
        id: lastMsg.id,
        success: false,
        error: 'Failed to initialize',
      });
      
      await expect(initPromise).rejects.toThrow('Failed to initialize');
    });
  });
  
  describe('Prediction', () => {
    beforeEach(async () => {
      mockWorker = await initNetworkForTest();
    });
    
    it('should predict action for state', async () => {
      const state = new Array(10).fill(0).map(() => Math.random());
      
      const predictPromise = manager.predict(state);
      
      const lastMsg = mockWorker.getLastMessage();
      
      // Simulate prediction response
      mockWorker.simulateResponse({
        type: 'PREDICT_RESPONSE',
        id: lastMsg.id,
        success: true,
        payload: {
          action: 2,
          qValues: [0.1, 0.2, 0.8, 0.3, 0.4],
          explored: false,
        },
      });
      
      const result = await predictPromise;
      expect(result.action).toBe(2);
      expect(result.qValues).toHaveLength(5);
    });
    
    it('should predict batch of states', async () => {
      const states = [
        new Array(10).fill(0).map(() => Math.random()),
        new Array(10).fill(0).map(() => Math.random()),
      ];
      
      const predictPromise = manager.predictBatch(states);
      
      const lastMsg = mockWorker.getLastMessage();
      
      // Simulate batch prediction response
      mockWorker.simulateResponse({
        type: 'PREDICT_BATCH_RESPONSE',
        id: lastMsg.id,
        success: true,
        payload: {
          results: [
            { action: 0, qValues: [0.5, 0.3, 0.2, 0.1, 0.4] },
            { action: 1, qValues: [0.1, 0.6, 0.2, 0.1, 0.0] },
          ],
          count: 2,
          inferenceTime: 5.5,
        },
      });
      
      const result = await predictPromise;
      expect(result).toHaveLength(2);
      expect(result[0].action).toBe(0);
      expect(result[1].action).toBe(1);
    });
  });
  
  describe('Training', () => {
    beforeEach(async () => {
      mockWorker = await initNetworkForTest();
    });
    
    it('should train on experiences', async () => {
      const experiences = [
        {
          state: new Array(10).fill(0),
          action: 1,
          reward: 10,
          nextState: new Array(10).fill(0),
          done: false,
        },
      ];
      
      const trainPromise = manager.train(experiences, 64, 0.95);
      
      const lastMsg = mockWorker.getLastMessage();
      
      // Simulate training response
      mockWorker.simulateResponse({
        type: 'TRAIN_RESPONSE',
        id: lastMsg.id,
        success: true,
        payload: {
          loss: 0.05,
          trainingTime: 12.3,
          samplesTrained: 1,
        },
      });
      
      const result = await trainPromise;
      expect(result.loss).toBe(0.05);
      expect(result.samplesTrained).toBe(1);
    });
  });
  
  describe('Weight Management', () => {
    beforeEach(async () => {
      mockWorker = await initNetworkForTest();
    });
    
    it('should get weights', async () => {
      const getWeightsPromise = manager.getWeights();
      
      const lastMsg = mockWorker.getLastMessage();
      
      mockWorker.simulateResponse({
        type: 'GET_WEIGHTS_RESPONSE',
        id: lastMsg.id,
        success: true,
        payload: {
          weights: [
            [0.1, 0.2, 0.3],
            [0.4, 0.5, 0.6],
          ],
        },
      });
      
      const result = await getWeightsPromise;
      expect(result).toHaveLength(2);
      expect(result[0]).toEqual([0.1, 0.2, 0.3]);
    });
    
    it('should set weights', async () => {
      const weights = [
        [0.1, 0.2, 0.3],
        [0.4, 0.5, 0.6],
      ];
      
      const setWeightsPromise = manager.setWeights(weights);
      
      const lastMsg = mockWorker.getLastMessage();
      
      mockWorker.simulateResponse({
        type: 'SET_WEIGHTS_RESPONSE',
        id: lastMsg.id,
        success: true,
        payload: { message: 'Weights set successfully' },
      });
      
      // Just verify the promise resolves without error
      await expect(setWeightsPromise).resolves.not.toThrow();
    });
    
    it('should update target network', async () => {
      const updatePromise = manager.updateTargetNetwork();
      
      const lastMsg = mockWorker.getLastMessage();
      
      mockWorker.simulateResponse({
        type: 'UPDATE_TARGET_RESPONSE',
        id: lastMsg.id,
        success: true,
        payload: { message: 'Target model updated' },
      });
      
      // Just verify the promise resolves without error
      await expect(updatePromise).resolves.not.toThrow();
    });
  });
  
  describe('Statistics', () => {
    beforeEach(async () => {
      mockWorker = await initNetworkForTest();
    });
    
    it('should get worker stats', async () => {
      const statsPromise = manager.getStats();
      
      const lastMsg = mockWorker.getLastMessage();
      
      mockWorker.simulateResponse({
        type: 'GET_STATS_RESPONSE',
        id: lastMsg.id,
        success: true,
        payload: {
          inferenceCount: 100,
          trainingCount: 50,
          averageInferenceTime: 2.5,
          averageTrainingTime: 15.0,
          memoryInfo: { numTensors: 10 },
        },
      });
      
      const result = await statsPromise;
      expect(result.inferenceCount).toBe(100);
      expect(result.trainingCount).toBe(50);
      expect(result.averageInferenceTime).toBe(2.5);
    });
  });
  
  describe('Lifecycle', () => {
    it('should dispose worker', async () => {
      await manager.initialize();
      mockWorker = (manager as any).worker as MockWorker;
      
      const disposePromise = manager.dispose();
      
      const lastMsg = mockWorker.getLastMessage();
      
      mockWorker.simulateResponse({
        type: 'DISPOSE_RESPONSE',
        id: lastMsg.id,
        success: true,
        payload: { message: 'Resources disposed' },
      });
      
      await expect(disposePromise).resolves.toBeUndefined();
      expect(manager.isReady()).toBe(false);
    });
    
    it('should terminate worker immediately', async () => {
      await manager.initialize();
      
      manager.terminate();
      
      expect(manager.isReady()).toBe(false);
    });
  });
  
  describe('Error Handling', () => {
    beforeEach(async () => {
      mockWorker = await initNetworkForTest();
    });
    
    it('should handle worker errors', async () => {
      const errorCallback = vi.fn();
      manager.onError(errorCallback);
      
      const predictPromise = manager.predict(new Array(10).fill(0));
      
      // Simulate worker error
      mockWorker.simulateError('Worker crashed');
      
      // Promise should reject
      await expect(predictPromise).rejects.toThrow('Worker error: Worker crashed');
      expect(errorCallback).toHaveBeenCalledWith('Worker crashed');
    });
    
    it('should handle timeout', async () => {
      // Create manager with very short timeout
      const timeoutManager = createWorkerManager({ timeout: 50 });
      
      // Initialize worker first
      await timeoutManager.initialize();
      const timeoutMockWorker = (timeoutManager as any).worker as MockWorker;
      
      // Initialize network (auto-responds to INIT)
      const config = {
        inputSize: 10,
        outputSize: 5,
        hiddenLayers: [64, 32],
        learningRate: 0.001,
      };
      
      const initPromise = timeoutManager.initNetwork(config);
      const initMsg = timeoutMockWorker.getLastMessage();
      
      timeoutMockWorker.simulateResponse({
        type: 'INIT_RESPONSE',
        id: initMsg.id,
        success: true,
        payload: config,
      });
      
      await initPromise;
      
      // Now test timeout on predict
      const predictPromise = timeoutManager.predict(new Array(10).fill(0));
      
      // Don't respond - let it timeout
      
      await expect(predictPromise).rejects.toThrow('timeout');
      
      timeoutManager.terminate();
    });
  });
  
  describe('Pending Messages', () => {
    beforeEach(async () => {
      mockWorker = await initNetworkForTest();
    });
    
    it('should track pending messages', async () => {
      expect(manager.getPendingCount()).toBe(0);
      
      const predictPromise = manager.predict(new Array(10).fill(0));
      
      expect(manager.getPendingCount()).toBe(1);
      
      const lastMsg = mockWorker.getLastMessage();
      
      mockWorker.simulateResponse({
        type: 'PREDICT_RESPONSE',
        id: lastMsg.id,
        success: true,
        payload: { action: 0, qValues: [0.1, 0.2], explored: false },
      });
      
      await predictPromise;
      
      expect(manager.getPendingCount()).toBe(0);
    });
  });
  
  describe('Callback Registration', () => {
    it('should register onReady callback', async () => {
      const readyCallback = vi.fn();
      const callbackManager = createWorkerManager({
        onReady: readyCallback,
      });
      
      await callbackManager.initialize();
      const callbackMockWorker = (callbackManager as any).worker as MockWorker;
      
      const config = {
        inputSize: 10,
        outputSize: 5,
        hiddenLayers: [64, 32],
        learningRate: 0.001,
      };
      
      const initPromise = callbackManager.initNetwork(config);
      const lastMsg = callbackMockWorker.getLastMessage();
      
      callbackMockWorker.simulateResponse({
        type: 'INIT_RESPONSE',
        id: lastMsg.id,
        success: true,
        payload: config,
      });
      
      await initPromise;
      
      expect(readyCallback).toHaveBeenCalled();
      
      callbackManager.terminate();
    });
    
    it('should register onError callback', async () => {
      const errorCallback = vi.fn();
      const callbackManager = createWorkerManager({
        onError: errorCallback,
      });
      
      await callbackManager.initialize();
      const callbackMockWorker = (callbackManager as any).worker as MockWorker;
      
      callbackMockWorker.simulateError('Test error');
      
      expect(errorCallback).toHaveBeenCalledWith('Test error');
      
      callbackManager.terminate();
    });
  });
});

describe('createWorkerManager', () => {
  it('should create a new WorkerManager instance', () => {
    const manager = createWorkerManager();
    expect(manager).toBeInstanceOf(WorkerManager);
  });
  
  it('should accept configuration', () => {
    const manager = createWorkerManager({
      timeout: 10000,
    });
    expect(manager).toBeDefined();
  });
});