/**
 * AI Worker - Web Worker for AI inference
 * 
 * Runs AI inference and training in a separate thread to avoid
 * blocking the main game loop. Communicates via postMessage.
 * 
 * @module AIWorker
 */

// This file is designed to be loaded as a Web Worker
// It receives messages from the main thread and processes them

import * as tf from '@tensorflow/tfjs';

// ============ Types ============

interface WorkerMessage {
  type: string;
  id?: string;
  payload?: any;
}

interface WorkerResponse {
  type: string;
  id?: string;
  success: boolean;
  payload?: any;
  error?: string;
}

interface NetworkConfig {
  inputSize: number;
  outputSize: number;
  hiddenLayers: number[];
  learningRate: number;
}

interface Experience {
  state: number[];
  action: number;
  reward: number;
  nextState: number[];
  done: boolean;
}

interface PredictRequest {
  state: number[];
  explorationRate?: number;
}

interface TrainRequest {
  experiences: Experience[];
  batchSize: number;
  discountFactor: number;
}

// ============ Worker State ============

let model: tf.LayersModel | null = null;
let targetModel: tf.LayersModel | null = null;
let networkConfig: NetworkConfig | null = null;
let optimizer: tf.Optimizer | null = null;

// Performance tracking
let inferenceCount = 0;
let trainingCount = 0;
let totalInferenceTime = 0;
let totalTrainingTime = 0;

// ============ Message Handler ============

self.onmessage = async (event: MessageEvent<WorkerMessage>) => {
  const { type, id, payload } = event.data;
  
  try {
    let response: WorkerResponse;
    
    switch (type) {
      case 'INIT':
        response = await handleInit(payload);
        break;
        
      case 'PREDICT':
        response = await handlePredict(payload);
        break;
        
      case 'PREDICT_BATCH':
        response = await handlePredictBatch(payload);
        break;
        
      case 'TRAIN':
        response = await handleTrain(payload);
        break;
        
      case 'UPDATE_TARGET':
        response = handleUpdateTarget();
        break;
        
      case 'GET_WEIGHTS':
        response = handleGetWeights();
        break;
        
      case 'SET_WEIGHTS':
        response = await handleSetWeights(payload);
        break;
        
      case 'GET_STATS':
        response = handleGetStats();
        break;
        
      case 'DISPOSE':
        response = handleDispose();
        break;
        
      default:
        response = {
          type: 'ERROR',
          id,
          success: false,
          error: `Unknown message type: ${type}`,
        };
    }
    
    response.id = id;
    self.postMessage(response);
    
  } catch (error) {
    self.postMessage({
      type: 'ERROR',
      id,
      success: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};

// ============ Handlers ============

async function handleInit(config: NetworkConfig): Promise<WorkerResponse> {
  try {
    // Dispose existing models
    if (model) model.dispose();
    if (targetModel) targetModel.dispose();
    if (optimizer) optimizer.dispose();
    
    networkConfig = config;
    
    // Create optimizer
    optimizer = tf.train.adam(config.learningRate);
    
    // Build models
    model = buildModel(config);
    targetModel = buildModel(config);
    
    // Sync weights
    syncTargetModel();
    
    return {
      type: 'INIT_RESPONSE',
      success: true,
      payload: {
        inputSize: config.inputSize,
        outputSize: config.outputSize,
        hiddenLayers: config.hiddenLayers,
      },
    };
  } catch (error) {
    return {
      type: 'INIT_RESPONSE',
      success: false,
      error: `Failed to initialize: ${error}`,
    };
  }
}

async function handlePredict(request: PredictRequest): Promise<WorkerResponse> {
  if (!model) {
    return {
      type: 'PREDICT_RESPONSE',
      success: false,
      error: 'Model not initialized',
    };
  }
  
  const startTime = performance.now();
  
  return tf.tidy(() => {
    // Exploration: random action
    if (request.explorationRate && Math.random() < request.explorationRate) {
      const action = Math.floor(Math.random() * networkConfig!.outputSize);
      return {
        type: 'PREDICT_RESPONSE',
        success: true,
        payload: {
          action,
          qValues: new Array(networkConfig!.outputSize).fill(0),
          explored: true,
        },
      };
    }
    
    // Exploitation: use model
    const input = tf.tensor2d([request.state]);
    const output = model!.predict(input) as tf.Tensor;
    const qValues = Array.from(output.dataSync());
    
    // Find best action
    let bestAction = 0;
    let bestValue = qValues[0];
    for (let i = 1; i < qValues.length; i++) {
      if (qValues[i] > bestValue) {
        bestValue = qValues[i];
        bestAction = i;
      }
    }
    
    const inferenceTime = performance.now() - startTime;
    inferenceCount++;
    totalInferenceTime += inferenceTime;
    
    return {
      type: 'PREDICT_RESPONSE',
      success: true,
      payload: {
        action: bestAction,
        qValues,
        explored: false,
        inferenceTime,
      },
    };
  });
}

async function handlePredictBatch(request: { states: number[][] }): Promise<WorkerResponse> {
  if (!model) {
    return {
      type: 'PREDICT_BATCH_RESPONSE',
      success: false,
      error: 'Model not initialized',
    };
  }
  
  const startTime = performance.now();
  
  return tf.tidy(() => {
    const input = tf.tensor2d(request.states);
    const output = model!.predict(input) as tf.Tensor;
    const predictions = output.arraySync() as number[][];
    
    const results = predictions.map((qValues) => {
      let bestAction = 0;
      let bestValue = qValues[0];
      for (let i = 1; i < qValues.length; i++) {
        if (qValues[i] > bestValue) {
          bestValue = qValues[i];
          bestAction = i;
        }
      }
      return { action: bestAction, qValues };
    });
    
    const inferenceTime = performance.now() - startTime;
    inferenceCount += request.states.length;
    totalInferenceTime += inferenceTime;
    
    return {
      type: 'PREDICT_BATCH_RESPONSE',
      success: true,
      payload: {
        results,
        inferenceTime,
        count: request.states.length,
      },
    };
  });
}

async function handleTrain(request: TrainRequest): Promise<WorkerResponse> {
  if (!model || !targetModel || !optimizer) {
    return {
      type: 'TRAIN_RESPONSE',
      success: false,
      error: 'Model not initialized',
    };
  }
  
  const startTime = performance.now();
  
  try {
    // Prepare training data
    const states: number[][] = [];
    const targets: number[][] = [];
    
    for (const exp of request.experiences) {
      // Get current Q-values
      const stateInput = tf.tensor2d([exp.state]);
      const currentQ = model.predict(stateInput) as tf.Tensor;
      const currentQValues = currentQ.arraySync() as number[][];
      stateInput.dispose();
      currentQ.dispose();
      
      // Calculate target Q-value
      let targetQValue: number;
      if (exp.done) {
        targetQValue = exp.reward;
      } else {
        const nextStateInput = tf.tensor2d([exp.nextState]);
        const nextQ = targetModel.predict(nextStateInput) as tf.Tensor;
        const nextQValues = nextQ.arraySync() as number[][];
        nextStateInput.dispose();
        nextQ.dispose();
        
        const maxNextQ = Math.max(...nextQValues[0]);
        targetQValue = exp.reward + request.discountFactor * maxNextQ;
      }
      
      // Update target for taken action
      const target = [...currentQValues[0]];
      target[exp.action] = targetQValue;
      
      states.push(exp.state);
      targets.push(target);
    }
    
    // Train model
    const input = tf.tensor2d(states);
    const target = tf.tensor2d(targets);
    
    const history = await model.fit(input, target, {
      epochs: 1,
      verbose: 0,
    });
    
    input.dispose();
    target.dispose();
    
    const loss = history.history.loss[0] as number;
    const trainingTime = performance.now() - startTime;
    
    trainingCount++;
    totalTrainingTime += trainingTime;
    
    return {
      type: 'TRAIN_RESPONSE',
      success: true,
      payload: {
        loss,
        trainingTime,
        samplesTrained: request.experiences.length,
      },
    };
  } catch (error) {
    return {
      type: 'TRAIN_RESPONSE',
      success: false,
      error: `Training failed: ${error}`,
    };
  }
}

function handleUpdateTarget(): WorkerResponse {
  try {
    syncTargetModel();
    
    return {
      type: 'UPDATE_TARGET_RESPONSE',
      success: true,
      payload: {
        message: 'Target model updated',
      },
    };
  } catch (error) {
    return {
      type: 'UPDATE_TARGET_RESPONSE',
      success: false,
      error: `Failed to update target: ${error}`,
    };
  }
}

function handleGetWeights(): WorkerResponse {
  if (!model) {
    return {
      type: 'GET_WEIGHTS_RESPONSE',
      success: false,
      error: 'Model not initialized',
    };
  }
  
  try {
    const weights = model.getWeights();
    const weightData = weights.map(w => Array.from(w.dataSync()));
    
    // Dispose tensors
    weights.forEach(w => w.dispose());
    
    return {
      type: 'GET_WEIGHTS_RESPONSE',
      success: true,
      payload: {
        weights: weightData,
      },
    };
  } catch (error) {
    return {
      type: 'GET_WEIGHTS_RESPONSE',
      success: false,
      error: `Failed to get weights: ${error}`,
    };
  }
}

async function handleSetWeights(payload: { weights: number[][] }): Promise<WorkerResponse> {
  if (!model) {
    return {
      type: 'SET_WEIGHTS_RESPONSE',
      success: false,
      error: 'Model not initialized',
    };
  }
  
  try {
    const tensors = payload.weights.map(w => tf.tensor(w));
    model.setWeights(tensors);
    tensors.forEach(t => t.dispose());
    
    // Also update target model
    syncTargetModel();
    
    return {
      type: 'SET_WEIGHTS_RESPONSE',
      success: true,
      payload: {
        message: 'Weights set successfully',
      },
    };
  } catch (error) {
    return {
      type: 'SET_WEIGHTS_RESPONSE',
      success: false,
      error: `Failed to set weights: ${error}`,
    };
  }
}

function handleGetStats(): WorkerResponse {
  return {
    type: 'GET_STATS_RESPONSE',
    success: true,
    payload: {
      inferenceCount,
      trainingCount,
      averageInferenceTime: inferenceCount > 0 ? totalInferenceTime / inferenceCount : 0,
      averageTrainingTime: trainingCount > 0 ? totalTrainingTime / trainingCount : 0,
      memoryInfo: tf.memory(),
    },
  };
}

function handleDispose(): WorkerResponse {
  try {
    if (model) {
      model.dispose();
      model = null;
    }
    if (targetModel) {
      targetModel.dispose();
      targetModel = null;
    }
    if (optimizer) {
      optimizer.dispose();
      optimizer = null;
    }
    
    // Reset counters
    inferenceCount = 0;
    trainingCount = 0;
    totalInferenceTime = 0;
    totalTrainingTime = 0;
    
    return {
      type: 'DISPOSE_RESPONSE',
      success: true,
      payload: {
        message: 'Resources disposed',
      },
    };
  } catch (error) {
    return {
      type: 'DISPOSE_RESPONSE',
      success: false,
      error: `Failed to dispose: ${error}`,
    };
  }
}

// ============ Helper Functions ============

function buildModel(config: NetworkConfig): tf.LayersModel {
  const model = tf.sequential();
  
  // Input layer
  model.add(tf.layers.dense({
    units: config.hiddenLayers[0],
    inputShape: [config.inputSize],
    activation: 'relu',
    kernelInitializer: 'heNormal',
  }));
  
  // Hidden layers
  for (let i = 1; i < config.hiddenLayers.length; i++) {
    model.add(tf.layers.dense({
      units: config.hiddenLayers[i],
      activation: 'relu',
      kernelInitializer: 'heNormal',
    }));
  }
  
  // Output layer
  model.add(tf.layers.dense({
    units: config.outputSize,
    activation: 'linear',
    kernelInitializer: 'heNormal',
  }));
  
  model.compile({
    optimizer: optimizer!,
    loss: 'meanSquaredError',
  });
  
  return model;
}

function syncTargetModel(): void {
  if (!model || !targetModel) return;
  
  const weights = model.getWeights();
  targetModel.setWeights(weights);
  weights.forEach(w => w.dispose());
}

// Export type for TypeScript
export type {};