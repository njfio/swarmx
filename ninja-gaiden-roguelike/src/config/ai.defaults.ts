/**
 * Extended AI Configuration Module
 * 
 * Provides extended configuration for advanced AI training scenarios.
 */

export interface ExtendedAIConfig {
  // Training modes
  trainingMode: 'online' | 'offline' | 'hybrid';
  
  // Visualization
  showQValues: boolean;
  showDecisionProcess: boolean;
  showSensorRays: boolean;
  
  // Performance
  useWebWorker: boolean;
  batchInference: boolean;
  cachePredictions: boolean;
  
  // Advanced training
  prioritizedReplay: boolean;
  doubleDQN: boolean;
  duelingNetwork: boolean;
  
  // Debug
  logActions: boolean;
  logRewards: boolean;
  recordEpisodes: boolean;
}

export const DEFAULT_EXTENDED_AI_CONFIG: ExtendedAIConfig = {
  trainingMode: 'online',
  showQValues: false,
  showDecisionProcess: false,
  showSensorRays: false,
  useWebWorker: false,
  batchInference: false,
  cachePredictions: true,
  prioritizedReplay: false,
  doubleDQN: false,
  duelingNetwork: false,
  logActions: false,
  logRewards: false,
  recordEpisodes: false,
};

export default DEFAULT_EXTENDED_AI_CONFIG;
