/**
 * @module ai
 * @description AI/RL module exports.
 * 
 * This module provides the reinforcement learning agent for controlling
 * the player character with Q-learning and experience replay.
 */

export { RLAgent } from './RLAgent';
export type { AgentStats, SavedModel } from './RLAgent';
export { ModelStorage, modelStorage } from './ModelStorage';
