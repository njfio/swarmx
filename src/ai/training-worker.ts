/**
 * Ninja Dungeon RL - AI Training Web Worker
 * 
 * Dedicated Web Worker for AI training operations to prevent UI blocking.
 * This worker handles:
 * - Neural network training (experience replay)
 * - Model inference for action selection
 * - Training metrics computation
 * - Model serialization/deserialization
 * 
 * @module ai/training-worker
 * 
 * @architecture
 * ```
 * Main Thread                    Worker Thread
 * ───────────                    ─────────────
 * Game Loop                      Training Loop
 *     │                              │
 *     ├─► Send State ──────────────► ├─► Receive State
 *     │                              ├─► Run Inference
 *     │◄────── Send Action ◄────────┤
 *     │                              │
 *     ├─► Send Experience ─────────► ├─► Store Experience
 *     │                              ├─► Training Step
 *     │◄────── Send Metrics ◄───────┤
 * ```
 * 
 * @performance
 * - Training runs at configurable speed (1x to max)
 * - No impact on game frame rate
 * - Batched message passing to reduce overhead
 * - Model weights transfer only when needed
 */

import * as tf from '@tensorflow/tfjs';

// ============================================
// Types
// ============================================

interface WorkerMessage {
  type: WorkerMessageType;
  data: any;
  id?: string;
}

enum WorkerMessageType {
  // Initialization
  INIT = 'INIT',
  INIT_COMPLETE = 'INIT_COMPLETE',
  
  // Inference
  PREDICT = 'PREDICT',
  PREDICTION_RESULT = 'PREDICTION_RESULT',
  
  // Training
  START_TRAINING = 'START_TRAINING',
  STOP_TRAINING = 'STOP_TRAINING',
  TRAINING_STEP = 'TRAINING_STEP',
  TRAINING_METRICS = 'TRAINING_METRICS',
  TRAINING_COMPLETE = 'TRAINING_COMPLETE',
  
  // Experience
  ADD_EXPERIENCE = 'ADD_EXPERIENCE',
  GET_BUFFER_STATS = 'GET_BUFFER_STATS',
  BUFFER_STATS = 'BUFFER_STATS',
  
  // Model Management
  GET_WEIGHTS = 'GET_WEIGHTS',
  WEIGHTS_RESULT = 'WEIGHTS_RESULT',
  SET_WEIGHTS = 'SET_WEIGHTS',
  SAVE_MODEL = 'SAVE_MODEL',
  LOAD_MODEL = 'LOAD_MODEL',
  MODEL_SAVED = 'MODEL_SAVED',
  MODEL_LOADED = 'MODEL_LOADED',
  
  // Configuration
  SET_SPEED = 'SET_SPEED',
  SET_HYPERPARAMS = 'SET_HYPERPARAMS',
  
  // Error
  ERROR = 'ERROR'
}

interface Experience {
  state: Float32Array;
  action: number;
  reward: number;
  nextState: Float32Array;
  done: boolean;
}

interface TrainingConfig {
  inputSize: number;
  outputSize: number;
  hiddenLayers: number[];
  learningRate: number;
  gamma: number;
  epsilon: number;
  epsilonDecay: number;
  epsilonMin: number;
  memorySize: number;
  batchSize: number;
  targetUpdateFreq: number;
}

interface TrainingMetrics {
  episode: number;
  totalSteps: number;
  episodeReward: number;
  averageReward: number;
  loss: number;
  epsilon: number;
  bufferUtilization: number;
  trainingSpeed: number;
}

// ============================================
// Constants
// ============================================

const DEFAULT_CONFIG: TrainingConfig = {
  inputSize: 64,
  outputSize: 7,
  hiddenLayers: [128, 64],
  learningRate: 0.001,
  gamma: 0.95,
  epsilon: 1.0,
  epsilonDecay: 0.995,
  epsilonMin: 0.01,
  memorySize: 100000,
  batchSize: 32,
  targetUpdateFreq: 1000
};

// ============================================
// Worker State
// ============================================

let network: tf.LayersModel | null = null;
let targetNetwork: tf.LayersModel | null = null;
let replayBuffer: Experience[] = [];
let bufferPosition: number = 0;
let bufferSize: number = 0;
let bufferCapacity: number = DEFAULT_CONFIG.memorySize;

let config: TrainingConfig = { ...DEFAULT_CONFIG };
let isTraining: boolean = false;
let trainingSpeed: number = 1;

let totalSteps: number = 0;
let totalEpisodes: number = 0;
let episodeReward: number = 0;
let rewardHistory: number[] = [];
let currentEpsilon: number = config.epsilon;

// ============================================
// Neural Network
// ============================================

/**
 * Create the DQN neural network
 */
function createNetwork(inputSize: number, outputSize: number, hiddenLayers: number[]): tf.LayersModel {
  const model = tf.sequential();
  
  // Input layer
  model.add(tf.layers.dense({
    inputShape: [inputSize],
    units: hiddenLayers[0],
    activation: 'relu',
    kernelInitializer: 'glorotUniform'
  }));
  
  // Hidden layers
  for (let i = 1; i < hiddenLayers.length; i++) {
    model.add(tf.layers.dense({
      units: hiddenLayers[i],
      activation: 'relu',
      kernelInitializer: 'glorotUniform'
    }));
  }
  
  // Output layer
  model.add(tf.layers.dense({
    units: outputSize,
    activation: 'linear',
    kernelInitializer: 'glorotUniform'
  }));
  
  model.compile({
    optimizer: tf.train.adam(config.learningRate),
    loss: 'meanSquaredError'
  });
  
  return model;
}

/**
 * Copy weights from one model to another
 */
function copyWeights(source: tf.LayersModel, target: tf.LayersModel): void {
  const sourceWeights = source.getWeights();
  target.setWeights(sourceWeights.map(w => w.clone()));
}

// ============================================
// Replay Buffer
// ============================================

/**
 * Add experience to circular buffer
 */
function addExperience(experience: Experience): void {
  // Store in circular buffer
  replayBuffer[bufferPosition] = experience;
  bufferPosition = (bufferPosition + 1) % bufferCapacity;
  bufferSize = Math.min(bufferSize + 1, bufferCapacity);
}

/**
 * Sample random batch from buffer
 */
function sampleBatch(batchSize: number): Experience[] {
  if (bufferSize < batchSize) {
    return [];
  }
  
  const batch: Experience[] = [];
  const indices = new Set<number>();
  
  while (batch.length < batchSize) {
    const index = Math.floor(Math.random() * bufferSize);
    if (!indices.has(index)) {
      indices.add(index);
      const exp = replayBuffer[index];
      if (exp) {
        batch.push(exp);
      }
    }
  }
  
  return batch;
}

// ============================================
// Training
// ============================================

/**
 * Perform one training step
 */
async function trainStep(): Promise<number> {
  if (!network || !targetNetwork || bufferSize < config.batchSize) {
    return 0;
  }
  
  const batch = sampleBatch(config.batchSize);
  if (batch.length === 0) {
    return 0;
  }
  
  const loss = tf.tidy(() => {
    // Prepare tensors
    const states = tf.tensor2d(batch.map(e => Array.from(e.state)));
    const nextStates = tf.tensor2d(batch.map(e => Array.from(e.nextState)));
    const actions = tf.tensor1d(batch.map(e => e.action), 'int32');
    const rewards = tf.tensor1d(batch.map(e => e.reward));
    const dones = tf.tensor1d(batch.map(e => e.done ? 1 : 0));
    
    // Current Q-values
    const currentQValues = network!.predict(states) as tf.Tensor2D;
    
    // Target Q-values using Double DQN
    const nextQValues = targetNetwork!.predict(nextStates) as tf.Tensor2D;
    const maxNextQ = nextQValues.max(1) as tf.Tensor1D;
    
    // Calculate target
    const targetQValues = rewards.add(
      maxNextQ.mul(config.gamma).mul(dones.neg().add(1))
    );
    
    // Create target tensor
    const targets = currentQValues.clone();
    const actionIndices = actions.arraySync() as number[];
    const targetValues = targetQValues.arraySync() as number[];
    const targetData = targets.arraySync() as number[][];
    
    for (let i = 0; i < batch.length; i++) {
      const actionIdx = actionIndices[i];
      if (actionIdx !== undefined && targetData[i]) {
        targetData[i]![actionIdx] = targetValues[i] || 0;
      }
    }
    
    const updatedTargets = tf.tensor2d(targetData);
    
    // Return loss data for training outside tidy
    return { states, updatedTargets };
  });
  
  // Train the network
  const result = await network.trainOnBatch(loss.states, loss.updatedTargets);
  
  // Clean up
  loss.states.dispose();
  loss.updatedTargets.dispose();
  
  return Array.isArray(result) ? result[0] : result;
}

/**
 * Training loop
 */
async function runTrainingLoop(): Promise<void> {
  console.log('[Training Worker] Starting training loop');
  
  let stepCount = 0;
  let episodeCount = 0;
  let episodeReward = 0;
  
  while (isTraining) {
    // Run training steps based on speed
    const stepsPerFrame = trainingSpeed === 100 ? 50 : trainingSpeed;
    
    for (let i = 0; i < stepsPerFrame; i++) {
      if (bufferSize >= config.batchSize) {
        const loss = await trainStep();
        stepCount++;
        totalSteps++;
        
        // Update target network periodically
        if (totalSteps % config.targetUpdateFreq === 0 && network && targetNetwork) {
          copyWeights(network, targetNetwork);
        }
        
        // Send metrics every 100 steps
        if (stepCount % 100 === 0) {
          sendMetrics(episodeCount, episodeReward, loss);
        }
      }
      
      // Yield to allow message processing
      if (trainingSpeed < 100) {
        await new Promise(resolve => setTimeout(resolve, 1));
      }
    }
  }
  
  postMessage({
    type: WorkerMessageType.TRAINING_COMPLETE,
    data: { totalSteps, totalEpisodes: episodeCount }
  });
}

/**
 * Send training metrics to main thread
 */
function sendMetrics(episode: number, episodeReward: number, loss: number): void {
  const avgReward = rewardHistory.length > 0 
    ? rewardHistory.slice(-100).reduce((a, b) => a + b, 0) / Math.min(100, rewardHistory.length)
    : 0;
  
  postMessage({
    type: WorkerMessageType.TRAINING_METRICS,
    data: {
      episode,
      totalSteps,
      episodeReward,
      averageReward: avgReward,
      loss,
      epsilon: currentEpsilon,
      bufferUtilization: (bufferSize / bufferCapacity) * 100,
      trainingSpeed
    } as TrainingMetrics
  });
}

// ============================================
// Message Handlers
// ============================================

/**
 * Handle initialization
 */
async function handleInit(data: Partial<TrainingConfig>): Promise<void> {
  config = { ...DEFAULT_CONFIG, ...data };
  currentEpsilon = config.epsilon;
  bufferCapacity = config.memorySize;
  
  // Create networks
  network = createNetwork(config.inputSize, config.outputSize, config.hiddenLayers);
  targetNetwork = createNetwork(config.inputSize, config.outputSize, config.hiddenLayers);
  copyWeights(network, targetNetwork);
  
  // Initialize replay buffer
  replayBuffer = new Array(bufferCapacity);
  bufferPosition = 0;
  bufferSize = 0;
  
  console.log('[Training Worker] Initialized with config:', config);
  
  postMessage({
    type: WorkerMessageType.INIT_COMPLETE,
    data: { config }
  });
}

/**
 * Handle prediction request
 */
function handlePredict(data: { observation: number[]; requestId: string }): void {
  if (!network) {
    postMessage({
      type: WorkerMessageType.ERROR,
      data: { message: 'Network not initialized', requestId: data.requestId }
    });
    return;
  }
  
  const prediction = tf.tidy(() => {
    const stateTensor = tf.tensor2d([data.observation]);
    const qValues = network!.predict(stateTensor) as tf.Tensor2D;
    const actionTensor = qValues.argMax(1);
    return actionTensor.dataSync()[0];
  });
  
  postMessage({
    type: WorkerMessageType.PREDICTION_RESULT,
    data: { action: prediction, requestId: data.requestId }
  });
}

/**
 * Handle adding experience
 */
function handleAddExperience(data: { 
  state: number[]; 
  action: number; 
  reward: number; 
  nextState: number[]; 
  done: boolean 
}): void {
  addExperience({
    state: new Float32Array(data.state),
    action: data.action,
    reward: data.reward,
    nextState: new Float32Array(data.nextState),
    done: data.done
  });
  
  totalSteps++;
  episodeReward += data.reward;
  
  if (data.done) {
    rewardHistory.push(episodeReward);
    totalEpisodes++;
    episodeReward = 0;
    
    // Decay epsilon
    currentEpsilon = Math.max(config.epsilonMin, currentEpsilon * config.epsilonDecay);
  }
}

/**
 * Handle starting training
 */
function handleStartTraining(): void {
  isTraining = true;
  runTrainingLoop();
}

/**
 * Handle stopping training
 */
function handleStopTraining(): void {
  isTraining = false;
}

/**
 * Handle setting training speed
 */
function handleSetSpeed(data: { speed: number }): void {
  trainingSpeed = data.speed;
  console.log(`[Training Worker] Speed set to ${trainingSpeed}`);
}

/**
 * Handle getting buffer stats
 */
function handleGetBufferStats(): void {
  postMessage({
    type: WorkerMessageType.BUFFER_STATS,
    data: {
      size: bufferSize,
      capacity: bufferCapacity,
      utilization: (bufferSize / bufferCapacity) * 100
    }
  });
}

/**
 * Handle getting weights
 */
function handleGetWeights(data: { requestId: string }): void {
  if (!network) {
    postMessage({
      type: WorkerMessageType.ERROR,
      data: { message: 'Network not initialized', requestId: data.requestId }
    });
    return;
  }
  
  const weights = network.getWeights().map(w => {
    const values = w.dataSync();
    return Array.from(values);
  });
  
  postMessage({
    type: WorkerMessageType.WEIGHTS_RESULT,
    data: { weights, requestId: data.requestId }
  });
}

/**
 * Handle setting weights
 */
function handleSetWeights(data: { weights: number[][] }): void {
  if (!network || !targetNetwork) {
    return;
  }
  
  const tensors = data.weights.map(w => tf.tensor(w));
  network.setWeights(tensors);
  targetNetwork.setWeights(tensors.map(t => t.clone()));
  tensors.forEach(t => t.dispose());
}

/**
 * Handle saving model
 */
async function handleSaveModel(data: { requestId: string }): Promise<void> {
  if (!network) {
    postMessage({
      type: WorkerMessageType.ERROR,
      data: { message: 'Network not initialized', requestId: data.requestId }
    });
    return;
  }
  
  const weights = network.getWeights().map(w => Array.from(w.dataSync()));
  const targetWeights = targetNetwork!.getWeights().map(w => Array.from(w.dataSync()));
  
  const saveData = {
    version: 1,
    config,
    epsilon: currentEpsilon,
    totalSteps,
    totalEpisodes,
    rewardHistory: rewardHistory.slice(-1000),
    bufferPosition,
    bufferSize,
    weights,
    targetWeights
  };
  
  postMessage({
    type: WorkerMessageType.MODEL_SAVED,
    data: { saveData, requestId: data.requestId }
  });
}

/**
 * Handle loading model
 */
async function handleLoadModel(data: { saveData: any; requestId: string }): Promise<void> {
  try {
    const { saveData } = data;
    
    config = saveData.config;
    currentEpsilon = saveData.epsilon;
    totalSteps = saveData.totalSteps;
    totalEpisodes = saveData.totalEpisodes;
    rewardHistory = saveData.rewardHistory || [];
    
    // Recreate networks with loaded config
    network = createNetwork(config.inputSize, config.outputSize, config.hiddenLayers);
    targetNetwork = createNetwork(config.inputSize, config.outputSize, config.hiddenLayers);
    
    // Load weights
    const weightTensors = saveData.weights.map((w: number[]) => tf.tensor(w));
    network.setWeights(weightTensors);
    
    const targetWeightTensors = saveData.targetWeights.map((w: number[]) => tf.tensor(w));
    targetNetwork.setWeights(targetWeightTensors);
    
    // Clean up
    weightTensors.forEach((t: tf.Tensor) => t.dispose());
    targetWeightTensors.forEach((t: tf.Tensor) => t.dispose());
    
    console.log(`[Training Worker] Model loaded (Episode ${totalEpisodes})`);
    
    postMessage({
      type: WorkerMessageType.MODEL_LOADED,
      data: { requestId: data.requestId }
    });
  } catch (error) {
    postMessage({
      type: WorkerMessageType.ERROR,
      data: { message: (error as Error).message, requestId: data.requestId }
    });
  }
}

/**
 * Handle setting hyperparameters
 */
function handleSetHyperparams(data: Partial<TrainingConfig>): void {
  config = { ...config, ...data };
  console.log('[Training Worker] Hyperparameters updated:', data);
}

// ============================================
// Main Message Handler
// ============================================

self.onmessage = async (e: MessageEvent<WorkerMessage>) => {
  const { type, data, id } = e.data;
  
  try {
    switch (type) {
      case WorkerMessageType.INIT:
        await handleInit(data);
        break;
        
      case WorkerMessageType.PREDICT:
        handlePredict({ ...data, requestId: id || '' });
        break;
        
      case WorkerMessageType.ADD_EXPERIENCE:
        handleAddExperience(data);
        break;
        
      case WorkerMessageType.START_TRAINING:
        handleStartTraining();
        break;
        
      case WorkerMessageType.STOP_TRAINING:
        handleStopTraining();
        break;
        
      case WorkerMessageType.SET_SPEED:
        handleSetSpeed(data);
        break;
        
      case WorkerMessageType.GET_BUFFER_STATS:
        handleGetBufferStats();
        break;
        
      case WorkerMessageType.GET_WEIGHTS:
        handleGetWeights({ requestId: id || '' });
        break;
        
      case WorkerMessageType.SET_WEIGHTS:
        handleSetWeights(data);
        break;
        
      case WorkerMessageType.SAVE_MODEL:
        await handleSaveModel({ requestId: id || '' });
        break;
        
      case WorkerMessageType.LOAD_MODEL:
        await handleLoadModel({ ...data, requestId: id || '' });
        break;
        
      case WorkerMessageType.SET_HYPERPARAMS:
        handleSetHyperparams(data);
        break;
        
      default:
        console.warn('[Training Worker] Unknown message type:', type);
    }
  } catch (error) {
    postMessage({
      type: WorkerMessageType.ERROR,
      data: { message: (error as Error).message, requestId: id }
    });
  }
};

// Log worker initialization
console.log('[Training Worker] Worker initialized');
