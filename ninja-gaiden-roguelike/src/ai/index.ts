/**
 * AI System for Ninja Gaiden Roguelike
 * Exports all AI-related modules
 */

export { AIController } from './AIController';
export { QNetwork } from './QNetwork';
export type { NetworkWeights, NetworkInfo } from './QNetwork';
export { ExperienceReplay } from './ExperienceReplay';
export { StateEncoder } from './StateEncoder';
export { RewardSystem } from './RewardSystem';
export type { GameEvents, RewardBreakdown } from './RewardSystem';
export { ModelPersistence } from './ModelPersistence';
export type { 
  SavedModel, 
  ModelConfig, 
  TrainingState, 
  ModelMetrics, 
  ModelMetadata, 
  StorageUsage,
  Experience as PersistedExperience 
} from './ModelPersistence';

// Re-export config types
export type {
  AIConfig,
  AIAction,
  GameState,
  Experience,
  AIMetrics,
  GameEvents as ConfigGameEvents,
} from '../config/ai.config';

export {
  ACTION_INDICES,
  REWARDS,
} from '../config/ai.config';
