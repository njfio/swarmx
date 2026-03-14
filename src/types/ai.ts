/**
 * Ninja Dungeon RL - AI Agent Type Definitions
 * 
 * Types related to reinforcement learning agent, neural network, and training.
 */

import { Point } from './index';

/** Observation vector (fixed-size float array) */
export type ObservationVector = Float32Array;
// ============================================

/** Neural network layer configuration */
export interface LayerConfig {
  units: number;
  activation: string;
  kernelInitializer?: string;
  biasInitializer?: string;
}

/** Neural network architecture */
export interface NetworkArchitecture {
  inputSize: number;
  outputSize: number;
  hiddenLayers: LayerConfig[];
  optimizer: string;
  lossFunction: string;
}

/** Default DQN architecture */
export const DEFAULT_DQN_ARCHITECTURE: NetworkArchitecture = {
  inputSize: 64,
  outputSize: 7,
  hiddenLayers: [
    { units: 128, activation: 'relu' },
    { units: 64, activation: 'relu' }
  ],
  optimizer: 'adam',
  lossFunction: 'meanSquaredError'
};

// ============================================
// Hyperparameter Types
// ============================================

/** DQN agent hyperparameters */
export interface DQNHyperparameters {
  learningRate: number;
  gamma: number;              // Discount factor
  epsilon: number;            // Initial exploration rate
  epsilonDecay: number;       // Exploration decay per episode
  epsilonMin: number;         // Minimum exploration rate
  batchSize: number;          // Training batch size
  memorySize: number;         // Experience replay buffer size
  targetUpdateFreq: number;   // Steps between target network updates
  warmupSteps: number;        // Steps before training begins
  doubleDQN: boolean;         // Use Double DQN
  duelingDQN: boolean;        // Use Dueling DQN
}

/** Default hyperparameters */
export const DEFAULT_HYPERPARAMETERS: DQNHyperparameters = {
  learningRate: 0.001,
  gamma: 0.95,
  epsilon: 1.0,
  epsilonDecay: 0.995,
  epsilonMin: 0.01,
  batchSize: 32,
  memorySize: 100000,
  targetUpdateFreq: 1000,
  warmupSteps: 1000,
  doubleDQN: true,
  duelingDQN: false
};

// ============================================
// Action Space Types
// ============================================

/** Available actions for the AI agent */
export enum AIAction {
  NONE = 0,
  LEFT = 1,
  RIGHT = 2,
  JUMP = 3,
  ATTACK = 4,
  LEFT_JUMP = 5,
  RIGHT_JUMP = 6
}

/** Action labels for debugging */
export const ACTION_LABELS: Record<AIAction, string> = {
  [AIAction.NONE]: 'None',
  [AIAction.LEFT]: 'Left',
  [AIAction.RIGHT]: 'Right',
  [AIAction.JUMP]: 'Jump',
  [AIAction.ATTACK]: 'Attack',
  [AIAction.LEFT_JUMP]: 'Left+Jump',
  [AIAction.RIGHT_JUMP]: 'Right+Jump'
};

/** Action mapping to input state */
export interface ActionMapping {
  left: boolean;
  right: boolean;
  jump: boolean;
  attack: boolean;
  special: boolean;
}

/** Convert action index to input state */
export function actionToInput(action: AIAction): ActionMapping {
  return {
    left: action === AIAction.LEFT || action === AIAction.LEFT_JUMP,
    right: action === AIAction.RIGHT || action === AIAction.RIGHT_JUMP,
    jump: action === AIAction.JUMP || action === AIAction.LEFT_JUMP || action === AIAction.RIGHT_JUMP,
    attack: action === AIAction.ATTACK,
    special: false
  };
}

// ============================================
// Experience Types
// ============================================

/** Single experience tuple */
export interface Experience {
  state: ObservationVector;
  action: number;
  reward: number;
  nextState: ObservationVector;
  done: boolean;
  priority?: number;         // For prioritized experience replay
}

/** Experience replay buffer interface */
export interface ReplayBuffer {
  capacity: number;
  size: number;
  add(experience: Experience): void;
  sample(batchSize: number): Experience[];
  updatePriorities(indices: number[], priorities: number[]): void;
  clear(): void;
}

/** Buffer type */
export enum BufferType {
  UNIFORM = 'UNIFORM',       // Uniform random sampling
  PRIORITIZED = 'PRIORITIZED' // Prioritized experience replay
}

// ============================================
// Observation Types
// ============================================

/** Raw game state for observation */
export interface RawGameState {
  playerX: number;
  playerY: number;
  playerHealth: number;
  playerVelocityX: number;
  playerVelocityY: number;
  playerState: string;
  playerFacing: number;
  enemies: Array<{
    type: string;
    x: number;
    y: number;
    health: number;
    state: string;
  }>;
  items: Array<{
    type: string;
    x: number;
    y: number;
  }>;
  nearbyTiles: number[];     // 8x8 grid around player
  exitDistance: number;
  level: number;
}

/** Normalized observation for neural network */
export interface NormalizedObservation {
  playerPos: [number, number];      // [0-1]
  playerHealth: number;             // [0-1]
  playerVelocity: [number, number]; // [-1, 1]
  nearbyTiles: number[];            // [0-1]
  enemyPositions: number[];         // Normalized relative positions
  exitDirection: [number, number];  // Unit vector
}

// ============================================
// Reward Types
// ============================================

/** Reward component breakdown */
export interface RewardBreakdown {
  survival: number;
  exploration: number;
  combat: number;
  progression: number;
  penalty: number;
  total: number;
}

/** Reward configuration */
export interface RewardConfig {
  stepAlive: number;          // Reward per step survived
  damageTaken: number;        // Penalty per damage taken
  enemyDefeated: number;      // Reward per enemy killed
  itemCollected: number;      // Reward per item collected
  levelComplete: number;      // Reward for completing level
  death: number;              // Penalty for dying
  stuckPenalty: number;       // Penalty for getting stuck
  explorationBonus: number;   // Reward for visiting new tiles
  distanceToExit: number;     // Reward for moving toward exit
}

/** Default reward configuration */
export const DEFAULT_REWARD_CONFIG: RewardConfig = {
  stepAlive: 0.1,
  damageTaken: -10,
  enemyDefeated: 10,
  itemCollected: 5,
  levelComplete: 100,
  death: -50,
  stuckPenalty: -5,
  explorationBonus: 2,
  distanceToExit: 0.5
};

// ============================================
// Training Types
// ============================================

/** Training mode */
export enum TrainingMode {
  TRAINING = 'TRAINING',     // Epsilon-greedy exploration
  EVALUATION = 'EVALUATION', // Greedy policy only
  DEMONSTRATION = 'DEMONSTRATION' // Visual demonstration
}

/** Training session configuration */
export interface TrainingConfig {
  mode: TrainingMode;
  totalEpisodes: number;
  maxStepsPerEpisode: number;
  evalInterval: number;      // Episodes between evaluations
  evalEpisodes: number;      // Episodes per evaluation
  saveInterval: number;      // Episodes between saves
  logInterval: number;       // Episodes between log outputs
  renderInterval: number;    // Episodes between renders (0 = never)
  speedMultiplier: number;   // Training speed (1x, 5x, 10x, max)
}

/** Default training config */
export const DEFAULT_TRAINING_CONFIG: TrainingConfig = {
  mode: TrainingMode.TRAINING,
  totalEpisodes: 10000,
  maxStepsPerEpisode: 5000,
  evalInterval: 100,
  evalEpisodes: 10,
  saveInterval: 500,
  logInterval: 10,
  renderInterval: 100,
  speedMultiplier: 1
};

/** Training status */
export interface TrainingStatus {
  running: boolean;
  paused: boolean;
  currentEpisode: number;
  currentStep: number;
  episodeReward: number;
  episodeLoss: number;
  episodesPerSecond: number;
  estimatedTimeRemaining: number; // ms
}

// ============================================
// Metrics Types
// ============================================

/** Single episode metrics */
export interface EpisodeMetrics {
  episode: number;
  totalReward: number;
  steps: number;
  enemiesDefeated: number;
  itemsCollected: number;
  damageTaken: number;
  levelsCompleted: number;
  died: boolean;
  epsilon: number;
  loss: number;
  duration: number;          // ms
}

/** Aggregate training metrics */
export interface TrainingMetrics {
  totalEpisodes: number;
  totalSteps: number;
  averageReward100: number;  // Rolling 100-episode average
  bestReward: number;
  worstReward: number;
  averageSteps: number;
  successRate: number;       // % of episodes reaching exit
  deathRate: number;         // % of episodes ending in death
  currentEpsilon: number;
  trainingLoss: number;
  memoryUsage: number;       // Buffer utilization %
  elapsedTime: number;       // Total training time (ms)
}

/** Metrics snapshot for history */
export interface MetricsSnapshot {
  timestamp: number;
  episode: number;
  metrics: TrainingMetrics;
}

// ============================================
// Model Types
// ============================================

/** Serialized model data */
export interface SerializedModel {
  version: number;
  architecture: NetworkArchitecture;
  weights: ArrayBuffer[];
  hyperparameters: DQNHyperparameters;
  trainingMetrics: TrainingMetrics;
  metadata: {
    createdAt: number;
    trainedAt: number;
    episodeCount: number;
    totalSteps: number;
  };
}

/** Model checkpoint */
export interface ModelCheckpoint {
  id: string;
  episode: number;
  reward: number;
  path: string;
  timestamp: number;
  isBest: boolean;
}

// ============================================
// Visualization Types
// ============================================

/** Chart data point */
export interface ChartDataPoint {
  x: number;
  y: number;
}

/** Chart configuration */
export interface ChartConfig {
  title: string;
  dataPoints: ChartDataPoint[];
  xLabel: string;
  yLabel: string;
  color: number;
  width: number;
  height: number;
  maxDataPoints: number;
}

/** Dashboard metrics for display */
export interface DashboardMetrics {
  episodeChart: ChartConfig;
  rewardChart: ChartConfig;
  lossChart: ChartConfig;
  epsilonMeter: {
    value: number;
    min: number;
    max: number;
  };
  stats: {
    episodes: string;
    avgReward: string;
    bestReward: string;
    successRate: string;
    memoryUsage: string;
    eps: string;            // Episodes per second
  };
}
