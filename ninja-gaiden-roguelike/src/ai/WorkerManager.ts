/**
 * WorkerManager - Manages Web Worker for non-blocking AI training
 * 
 * Provides a clean interface for communicating with the AI Web Worker,
 * handling message passing, promises, and worker lifecycle management.
 * 
 * @module WorkerManager
 */

// ============ Types ============

export interface WorkerMessage {
  type: string;
  id?: string;
  payload?: any;
}

export interface WorkerResponse {
  type: string;
  id?: string;
  success: boolean;
  payload?: any;
  error?: string;
}

export interface NetworkConfig {
  inputSize: number;
  outputSize: number;
  hiddenLayers: number[];
  learningRate: number;
}

export interface Experience {
  state: number[];
  action: number;
  reward: number;
  nextState: number[];
  done: boolean;
}

export interface PredictResult {
  action: number;
  qValues: number[];
  explored: boolean;
  inferenceTime?: number;
}

export interface TrainResult {
  loss: number;
  trainingTime: number;
  samplesTrained: number;
}

export interface WorkerStats {
  inferenceCount: number;
  trainingCount: number;
  averageInferenceTime: number;
  averageTrainingTime: number;
  memoryInfo: any;
}

export interface WorkerManagerConfig {
  workerPath?: string;
  timeout?: number;
  onReady?: () => void;
  onError?: (error: string) => void;
}

// ============ Message Handler Types ============

type MessageHandler = {
  resolve: (value: any) => void;
  reject: (reason: any) => void;
  timeout: ReturnType<typeof setTimeout>;
};

// ============ Main Class ============

export class WorkerManager {
  private worker: Worker | null = null;
  private messageId = 0;
  private pendingMessages: Map<string, MessageHandler> = new Map();
  private isInitialized = false;
  private config: WorkerManagerConfig;
  
  // Event callbacks
  private onReadyCallback?: () => void;
  private onErrorCallback?: (error: string) => void;
  private onWorkerError?: (event: ErrorEvent) => void;
  private onWorkerMessage?: (event: MessageEvent) => void;
  
  /**
   * Create a new WorkerManager
   * @param config - Configuration options
   */
  constructor(config: WorkerManagerConfig = {}) {
    this.config = {
      workerPath: '/src/ai/ai-worker.ts',
      timeout: 30000,
      ...config,
    };
    
    this.onReadyCallback = config.onReady;
    this.onErrorCallback = config.onError;
  }
  
  /**
   * Initialize the worker
   * @returns Promise that resolves when worker is ready
   */
  async initialize(): Promise<void> {
    if (this.worker) {
      console.warn('[WorkerManager] Worker already initialized');
      return;
    }
    
    try {
      // Create the worker
      // Note: For Vite, we need to use URL constructor for proper bundling
      const workerUrl = new URL(this.config.workerPath!, import.meta.url);
      this.worker = new Worker(workerUrl, { type: 'module' });
      
      // Setup message handler
      this.onWorkerMessage = (event: MessageEvent<WorkerResponse>) => {
        this.handleWorkerMessage(event.data);
      };
      this.worker.onmessage = this.onWorkerMessage;
      
      // Setup error handler
      this.onWorkerError = (event: ErrorEvent) => {
        console.error('[WorkerManager] Worker error:', event);
        this.onErrorCallback?.(event.message);
        this.rejectAllPending(`Worker error: ${event.message}`);
      };
      this.worker.onerror = this.onWorkerError;
      
      console.log('[WorkerManager] Worker created');
      
    } catch (error) {
      const message = `Failed to create worker: ${error}`;
      console.error('[WorkerManager]', message);
      this.onErrorCallback?.(message);
      throw new Error(message);
    }
  }
  
  /**
   * Handle incoming message from worker
   */
  private handleWorkerMessage(response: WorkerResponse): void {
    const { id, type, success, payload, error } = response;
    
    // Handle messages without id (broadcasts)
    if (!id) {
      console.log('[WorkerManager] Received broadcast:', type);
      return;
    }
    
    // Find pending message
    const handler = this.pendingMessages.get(id);
    if (!handler) {
      console.warn('[WorkerManager] Received response for unknown message:', id);
      return;
    }
    
    // Clear timeout and remove from pending
    clearTimeout(handler.timeout);
    this.pendingMessages.delete(id);
    
    // Resolve or reject
    if (success) {
      handler.resolve(payload);
    } else {
      handler.reject(new Error(error || 'Unknown worker error'));
    }
  }
  
  /**
   * Send a message to the worker and return a promise
   */
  private sendMessage<T = any>(type: string, payload?: any): Promise<T> {
    return new Promise((resolve, reject) => {
      if (!this.worker) {
        reject(new Error('Worker not initialized'));
        return;
      }
      
      const id = `msg_${++this.messageId}`;
      
      // Setup timeout
      const timeout = setTimeout(() => {
        this.pendingMessages.delete(id);
        reject(new Error(`Worker message timeout: ${type}`));
      }, this.config.timeout);
      
      // Store pending handler
      this.pendingMessages.set(id, { resolve, reject, timeout });
      
      // Send message
      this.worker.postMessage({ type, id, payload });
    });
  }
  
  /**
   * Reject all pending messages
   */
  private rejectAllPending(reason: string): void {
    for (const [id, handler] of this.pendingMessages) {
      clearTimeout(handler.timeout);
      handler.reject(new Error(reason));
    }
    this.pendingMessages.clear();
  }
  
  // ============ Public API ============
  
  /**
   * Initialize the neural network in the worker
   * @param config - Network configuration
   */
  async initNetwork(config: NetworkConfig): Promise<void> {
    if (!this.worker) {
      await this.initialize();
    }
    
    const result = await this.sendMessage('INIT', config);
    this.isInitialized = true;
    
    console.log('[WorkerManager] Network initialized:', result);
    this.onReadyCallback?.();
  }
  
  /**
   * Predict action for a single state
   * @param state - State vector
   * @param explorationRate - Optional exploration rate
   * @returns Predicted action and Q-values
   */
  async predict(state: number[], explorationRate?: number): Promise<PredictResult> {
    if (!this.isInitialized) {
      throw new Error('Network not initialized');
    }
    
    return this.sendMessage<PredictResult>('PREDICT', { state, explorationRate });
  }
  
  /**
   * Predict actions for a batch of states
   * @param states - Array of state vectors
   * @returns Array of predictions
   */
  async predictBatch(states: number[][]): Promise<PredictResult[]> {
    if (!this.isInitialized) {
      throw new Error('Network not initialized');
    }
    
    const result = await this.sendMessage<{ results: PredictResult[]; count: number; inferenceTime: number }>('PREDICT_BATCH', { states });
    return result.results;
  }
  
  /**
   * Train the network on a batch of experiences
   * @param experiences - Array of experiences
   * @param batchSize - Training batch size
   * @param discountFactor - Discount factor for future rewards
   * @returns Training result with loss
   */
  async train(
    experiences: Experience[],
    batchSize: number = 64,
    discountFactor: number = 0.95
  ): Promise<TrainResult> {
    if (!this.isInitialized) {
      throw new Error('Network not initialized');
    }
    
    return this.sendMessage<TrainResult>('TRAIN', {
      experiences,
      batchSize,
      discountFactor,
    });
  }
  
  /**
   * Update target network with current weights
   */
  async updateTargetNetwork(): Promise<void> {
    if (!this.isInitialized) {
      throw new Error('Network not initialized');
    }
    
    await this.sendMessage('UPDATE_TARGET');
  }
  
  /**
   * Get current network weights
   * @returns Array of weight arrays
   */
  async getWeights(): Promise<number[][]> {
    if (!this.isInitialized) {
      throw new Error('Network not initialized');
    }
    
    const result = await this.sendMessage<{ weights: number[][] }>('GET_WEIGHTS');
    return result.weights;
  }
  
  /**
   * Set network weights
   * @param weights - Array of weight arrays
   */
  async setWeights(weights: number[][]): Promise<void> {
    if (!this.isInitialized) {
      throw new Error('Network not initialized');
    }
    
    await this.sendMessage('SET_WEIGHTS', { weights });
  }
  
  /**
   * Get worker statistics
   * @returns Performance and memory stats
   */
  async getStats(): Promise<WorkerStats> {
    if (!this.isInitialized) {
      throw new Error('Network not initialized');
    }
    
    return this.sendMessage<WorkerStats>('GET_STATS');
  }
  
  /**
   * Check if worker is ready
   */
  isReady(): boolean {
    return this.isInitialized && this.worker !== null;
  }
  
  /**
   * Get number of pending messages
   */
  getPendingCount(): number {
    return this.pendingMessages.size;
  }
  
  /**
   * Dispose of the worker and free resources
   */
  async dispose(): Promise<void> {
    // Reject any pending messages
    this.rejectAllPending('Worker disposed');
    
    // Tell worker to dispose
    if (this.worker && this.isInitialized) {
      try {
        await this.sendMessage('DISPOSE');
      } catch (error) {
        // Ignore errors during disposal
      }
    }
    
    // Terminate worker
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    
    this.isInitialized = false;
    console.log('[WorkerManager] Disposed');
  }
  
  /**
   * Terminate the worker immediately (force stop)
   */
  terminate(): void {
    // Reject any pending messages
    this.rejectAllPending('Worker terminated');
    
    // Terminate worker
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    
    this.isInitialized = false;
    console.log('[WorkerManager] Terminated');
  }
  
  /**
   * Set callback for when worker is ready
   */
  onReady(callback: () => void): void {
    this.onReadyCallback = callback;
  }
  
  /**
   * Set callback for worker errors
   */
  onError(callback: (error: string) => void): void {
    this.onErrorCallback = callback;
  }
}

/**
 * Factory function to create a WorkerManager
 * @param config - Configuration options
 * @returns New WorkerManager instance
 */
export function createWorkerManager(config?: WorkerManagerConfig): WorkerManager {
  return new WorkerManager(config);
}

export default WorkerManager;