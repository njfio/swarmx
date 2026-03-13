/**
 * AI Module Index
 * 
 * Central export point for all AI-related functionality.
 * 
 * @module ai
 */

// Model persistence
export { ModelPersistence } from './ModelPersistence';

// Q-Network
export { QNetwork } from './QNetwork';
export type { NetworkConfig } from './QNetwork';

// Experience Replay
export { ExperienceReplay } from './ExperienceReplay';
export type { Experience } from './ExperienceReplay';

// State Encoder
export { StateEncoder } from './StateEncoder';
export type { GameState, StateConfig } from './StateEncoder';

// DQN Agent
export { DQNAgent, ACTION_SPACE, createDQNAgent } from './DQNAgent';
export type { DQNAgentConfig, EpisodeResult } from './DQNAgent';

// Reward System
export { RewardSystem } from './RewardSystem';
export type { RewardConfig, RewardBreakdown } from './RewardSystem';

// Worker Manager
export { WorkerManager, createWorkerManager } from './WorkerManager';
export type { WorkerManagerConfig, PredictResult, TrainResult, WorkerStats } from './WorkerManager';

// Worker DQN Service
export { WorkerDQNService, createWorkerDQNService } from './WorkerDQNService';
export type { WorkerDQNConfig } from './WorkerDQNService';
