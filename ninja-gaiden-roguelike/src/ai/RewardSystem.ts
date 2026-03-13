/**
 * Reward System - Calculates rewards for AI training
 * 
 * Handles reward calculation based on game events and state changes.
 * Implements reward shaping to guide learning.
 * 
 * @module RewardSystem
 */

import { GameState, GameEvents } from '../config/ai.config';

/**
 * Reward configuration
 */
export interface RewardConfig {
  // Positive rewards
  enemyKill: number;
  itemCollect: number;
  roomClear: number;
  reachExit: number;
  comboHit: number;
  survival: number;
  healthGain: number;
  explorationBonus: number;
  
  // Negative rewards
  damageTaken: number;
  death: number;
  timePenalty: number;
  stuckPenalty: number;
  
  // Scaling factors
  distanceScale: number;
  healthScale: number;
  comboMultiplier: number;
}

/**
 * Default reward configuration
 */
const DEFAULT_REWARD_CONFIG: RewardConfig = {
  // Positive rewards
  enemyKill: 100,
  itemCollect: 50,
  roomClear: 200,
  reachExit: 500,
  comboHit: 25,
  survival: 0.1,
  healthGain: 10,
  explorationBonus: 5,
  
  // Negative rewards
  damageTaken: -20,
  death: -500,
  timePenalty: -0.01,
  stuckPenalty: -1,
  
  // Scaling factors
  distanceScale: 0.01,
  healthScale: 1.0,
  comboMultiplier: 0.5,
};

/**
 * Reward breakdown for analysis
 */
export interface RewardBreakdown {
  total: number;
  components: {
    name: string;
    value: number;
    description: string;
  }[];
}

/**
 * Reward System - Calculates rewards for AI training
 */
export class RewardSystem {
  private config: RewardConfig;
  
  // State tracking for reward shaping
  private previousPosition: { x: number; y: number } | null = null;
  private previousHealth: number = 0;
  private previousCombo: number = 0;
  private positionHistory: { x: number; y: number; time: number }[] = [];
  private lastRewardBreakdown: RewardBreakdown | null = null;
  
  // Exploration tracking
  private visitedPositions: Set<string> = new Set();
  private explorationRadius: number = 50;
  
  /**
   * Create a new Reward System
   * @param config - Reward configuration
   */
  constructor(config: Partial<RewardConfig> = {}) {
    this.config = { ...DEFAULT_REWARD_CONFIG, ...config };
  }
  
  /**
   * Calculate reward based on state transition and events
   * 
   * @param previousState - State before action
   * @param currentState - State after action
   * @param events - Game events that occurred
   * @param actionIndex - Index of action taken
   * @returns Calculated reward and breakdown
   */
  calculateReward(
    previousState: GameState,
    currentState: GameState,
    events: GameEvents,
    actionIndex?: number
  ): { reward: number; breakdown: RewardBreakdown } {
    const components: { name: string; value: number; description: string }[] = [];
    
    // 1. Event-based rewards
    const eventReward = this.calculateEventReward(events, currentState, components);
    
    // 2. State-based rewards (reward shaping)
    const stateReward = this.calculateStateReward(previousState, currentState, components);
    
    // 3. Exploration rewards
    const explorationReward = this.calculateExplorationReward(currentState, components);
    
    // 4. Behavioral rewards (encourage good behavior)
    const behaviorReward = this.calculateBehaviorReward(
      previousState,
      currentState,
      actionIndex,
      components
    );
    
    // 5. Time penalty (encourage efficiency)
    components.push({
      name: 'time_penalty',
      value: this.config.timePenalty,
      description: 'Time penalty to encourage efficiency',
    });
    
    // Calculate total
    const total = eventReward + stateReward + explorationReward + behaviorReward + this.config.timePenalty;
    
    // Create breakdown
    const breakdown: RewardBreakdown = {
      total,
      components,
    };
    
    // Store for analysis
    this.lastRewardBreakdown = breakdown;
    
    // Update tracking state
    this.updateTrackingState(currentState);
    
    return { reward: total, breakdown };
  }
  
  /**
   * Calculate rewards from game events
   */
  private calculateEventReward(
    events: GameEvents,
    currentState: GameState,
    components: { name: string; value: number; description: string }[]
  ): number {
    let reward = 0;
    
    // Enemy kill reward
    if (events.enemyKilled) {
      reward += this.config.enemyKill;
      components.push({
        name: 'enemy_kill',
        value: this.config.enemyKill,
        description: 'Reward for defeating an enemy',
      });
    }
    
    // Item collection reward
    if (events.itemCollected) {
      reward += this.config.itemCollect;
      components.push({
        name: 'item_collect',
        value: this.config.itemCollect,
        description: 'Reward for collecting an item',
      });
    }
    
    // Room/level completion reward
    if (events.levelCompleted) {
      reward += this.config.roomClear;
      components.push({
        name: 'room_clear',
        value: this.config.roomClear,
        description: 'Reward for clearing a room',
      });
    }
    
    // Combo hit reward
    if (events.comboHit) {
      const comboBonus = this.config.comboHit * (1 + currentState.currentCombo * this.config.comboMultiplier);
      reward += comboBonus;
      components.push({
        name: 'combo_hit',
        value: comboBonus,
        description: `Reward for combo hit (combo: ${currentState.currentCombo})`,
      });
    }
    
    // Damage taken penalty
    if (events.damageTaken && events.damageTaken > 0) {
      const damageRatio = events.damageTaken / currentState.playerMaxHealth;
      const penalty = this.config.damageTaken * damageRatio;
      reward += penalty;
      components.push({
        name: 'damage_taken',
        value: penalty,
        description: `Penalty for taking damage (${events.damageTaken} HP)`,
      });
    }
    
    // Death penalty
    if (events.playerDied) {
      reward += this.config.death;
      components.push({
        name: 'death',
        value: this.config.death,
        description: 'Penalty for dying',
      });
    }
    
    // Survival reward
    if (!events.playerDied) {
      reward += this.config.survival;
      components.push({
        name: 'survival',
        value: this.config.survival,
        description: 'Small reward for surviving',
      });
    }
    
    return reward;
  }
  
  /**
   * Calculate rewards based on state changes (reward shaping)
   */
  private calculateStateReward(
    previousState: GameState,
    currentState: GameState,
    components: { name: string; value: number; description: string }[]
  ): number {
    let reward = 0;
    
    // Health-based rewards
    const healthReward = this.calculateHealthReward(previousState, currentState);
    if (healthReward !== 0) {
      reward += healthReward;
      components.push({
        name: 'health_change',
        value: healthReward,
        description: healthReward > 0 ? 'Reward for health gain' : 'Penalty for health loss',
      });
    }
    
    // Distance to enemy reward (encourage engagement when appropriate)
    const engagementReward = this.calculateEngagementReward(previousState, currentState);
    if (engagementReward !== 0) {
      reward += engagementReward;
      components.push({
        name: 'engagement',
        value: engagementReward,
        description: 'Reward/penalty based on enemy engagement',
      });
    }
    
    // Progress reward (moving toward objectives)
    const progressReward = this.calculateProgressReward(previousState, currentState);
    if (progressReward !== 0) {
      reward += progressReward;
      components.push({
        name: 'progress',
        value: progressReward,
        description: 'Reward for making progress',
      });
    }
    
    return reward;
  }
  
  /**
   * Calculate reward based on health changes
   */
  private calculateHealthReward(
    previousState: GameState,
    currentState: GameState
  ): number {
    const previousHealthRatio = previousState.playerHealth / previousState.playerMaxHealth;
    const currentHealthRatio = currentState.playerHealth / currentState.playerMaxHealth;
    
    const healthChange = currentHealthRatio - previousHealthRatio;
    
    // Reward health gain, penalize health loss
    return healthChange * this.config.healthGain * this.config.healthScale;
  }
  
  /**
   * Calculate reward based on enemy engagement
   */
  private calculateEngagementReward(
    previousState: GameState,
    currentState: GameState
  ): number {
    const enemyDist = Math.sqrt(
      Math.pow(currentState.nearestEnemyX - currentState.playerX, 2) +
      Math.pow(currentState.nearestEnemyY - currentState.playerY, 2)
    );
    
    const previousEnemyDist = Math.sqrt(
      Math.pow(previousState.nearestEnemyX - previousState.playerX, 2) +
      Math.pow(previousState.nearestEnemyY - previousState.playerY, 2)
    );
    
    // If enemy is alive and nearby, reward getting closer
    if (currentState.nearestEnemyHealth > 0 && enemyDist < 200) {
      const distanceChange = previousEnemyDist - enemyDist;
      return distanceChange * this.config.distanceScale;
    }
    
    // If no enemies, no engagement reward
    return 0;
  }
  
  /**
   * Calculate reward based on progress (moving toward items, exits, etc.)
   */
  private calculateProgressReward(
    previousState: GameState,
    currentState: GameState
  ): number {
    // If room is cleared, reward moving toward exit/items
    if (currentState.roomCleared) {
      const itemDist = Math.sqrt(
        Math.pow(currentState.nearestItemX - currentState.playerX, 2) +
        Math.pow(currentState.nearestItemY - currentState.playerY, 2)
      );
      
      const previousItemDist = Math.sqrt(
        Math.pow(previousState.nearestItemX - previousState.playerX, 2) +
        Math.pow(previousState.nearestItemY - previousState.playerY, 2)
      );
      
      // Reward getting closer to items
      const distanceChange = previousItemDist - itemDist;
      return distanceChange * this.config.distanceScale * 2; // Double bonus for progress
    }
    
    return 0;
  }
  
  /**
   * Calculate exploration reward
   */
  private calculateExplorationReward(
    currentState: GameState,
    components: { name: string; value: number; description: string }[]
  ): number {
    // Create position key (grid-based)
    const gridX = Math.floor(currentState.playerX / this.explorationRadius);
    const gridY = Math.floor(currentState.playerY / this.explorationRadius);
    const posKey = `${gridX},${gridY}`;
    
    // Check if position is new
    if (!this.visitedPositions.has(posKey)) {
      this.visitedPositions.add(posKey);
      
      const bonus = this.config.explorationBonus;
      components.push({
        name: 'exploration',
        value: bonus,
        description: `New position explored (${this.visitedPositions.size} total)`,
      });
      
      return bonus;
    }
    
    return 0;
  }
  
  /**
   * Calculate behavioral rewards
   */
  private calculateBehaviorReward(
    previousState: GameState,
    currentState: GameState,
    actionIndex: number | undefined,
    components: { name: string; value: number; description: string }[]
  ): number {
    let reward = 0;
    
    // Reward for attacking when near enemies
    if (actionIndex !== undefined) {
      const isAttackAction = [6, 7, 8, 12].includes(actionIndex); // ATTACK actions
      const enemyDist = Math.sqrt(
        Math.pow(currentState.nearestEnemyX - currentState.playerX, 2) +
        Math.pow(currentState.nearestEnemyY - currentState.playerY, 2)
      );
      
      if (isAttackAction && enemyDist < 100 && currentState.nearestEnemyHealth > 0) {
        // Good: attacking when enemy is close
        reward += 2;
      } else if (isAttackAction && enemyDist > 200) {
        // Bad: attacking when no enemy is near
        reward -= 1;
      }
      
      // Reward for using dodge when low health
      const isDodgeAction = actionIndex === 0; // Could add dodge action
      if (isDodgeAction && currentState.playerHealth < currentState.playerMaxHealth * 0.3) {
        reward += 1;
      }
    }
    
    // Penalize being stuck (same position for too long)
    if (this.previousPosition) {
      const positionChange = Math.sqrt(
        Math.pow(currentState.playerX - this.previousPosition.x, 2) +
        Math.pow(currentState.playerY - this.previousPosition.y, 2)
      );
      
      if (positionChange < 1) {
        reward += this.config.stuckPenalty;
      }
    }
    
    return reward;
  }
  
  /**
   * Update internal tracking state
   */
  private updateTrackingState(state: GameState): void {
    this.previousPosition = { x: state.playerX, y: state.playerY };
    this.previousHealth = state.playerHealth;
    this.previousCombo = state.currentCombo;
    
    // Track position history
    this.positionHistory.push({
      x: state.playerX,
      y: state.playerY,
      time: Date.now(),
    });
    
    // Keep only recent positions
    if (this.positionHistory.length > 100) {
      this.positionHistory.shift();
    }
  }
  
  /**
   * Get the last reward breakdown for analysis
   */
  getLastBreakdown(): RewardBreakdown | null {
    return this.lastRewardBreakdown;
  }
  
  /**
   * Get number of explored positions
   */
  getExploredPositions(): number {
    return this.visitedPositions.size;
  }
  
  /**
   * Reset exploration tracking
   */
  resetExploration(): void {
    this.visitedPositions.clear();
    this.positionHistory = [];
  }
  
  /**
   * Reset all tracking state
   */
  reset(): void {
    this.previousPosition = null;
    this.previousHealth = 0;
    this.previousCombo = 0;
    this.positionHistory = [];
    this.visitedPositions.clear();
    this.lastRewardBreakdown = null;
  }
  
  /**
   * Update reward configuration
   */
  updateConfig(config: Partial<RewardConfig>): void {
    this.config = { ...this.config, ...config };
  }
  
  /**
   * Get current configuration
   */
  getConfig(): RewardConfig {
    return { ...this.config };
  }
  
  /**
   * Calculate total reward from breakdown
   */
  static getTotalFromBreakdown(breakdown: RewardBreakdown): number {
    return breakdown.components.reduce((sum, component) => sum + component.value, 0);
  }
  
  /**
   * Format breakdown for display
   */
  static formatBreakdown(breakdown: RewardBreakdown): string {
    let output = `Total Reward: ${breakdown.total.toFixed(2)}\n`;
    output += 'Components:\n';
    
    for (const component of breakdown.components) {
      const sign = component.value >= 0 ? '+' : '';
      output += `  ${component.name}: ${sign}${component.value.toFixed(2)} - ${component.description}\n`;
    }
    
    return output;
  }
}

export default RewardSystem;