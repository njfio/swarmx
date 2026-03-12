/**
 * RewardFunction.js
 * Calculates rewards for the AI reinforcement learning agent
 * 
 * Enhanced version with:
 * - Proper integration with GameScene API
 * - Curiosity-driven exploration bonus
 * - Reward clipping to prevent reward hacking
 * - Episode-level statistics tracking
 * - Anti-stuck mechanisms
 */

import { GameConfig } from '../game/config';

export class RewardFunction {
  constructor(config = {}) {
    // Reward weights from config or defaults
    this.weights = {
      // Core progression rewards
      score: config.scoreWeight ?? 1.0,
      survival: config.survivalWeight ?? 0.01,  // Small per-frame reward for staying alive
      levelComplete: config.levelCompleteWeight ?? 50.0,
      bossDefeated: config.bossDefeatedWeight ?? 100.0,
      death: config.deathWeight ?? -100.0,
      
      // Combat rewards
      damageDealt: config.damageDealtWeight ?? 2.0,
      damageReceived: config.damageReceivedWeight ?? -3.0,
      enemyKill: config.enemyKillWeight ?? 10.0,
      
      // Collection rewards
      itemCollected: config.itemCollectedWeight ?? 5.0,
      healthPickedUp: config.healthPickedUpWeight ?? 3.0,
      energyPickedUp: config.energyPickedUpWeight ?? 2.0,
      
      // Movement/exploration rewards
      progressBonus: config.progressBonusWeight ?? 0.02,
      explorationBonus: config.explorationBonus ?? 0.1,
      idlePenalty: config.idlePenalty ?? -0.05,
      
      // Health management
      healthRecovered: config.healthRecoveredWeight ?? 1.0,
      lowHealthPenalty: config.lowHealthPenalty ?? -0.1,
      
      // Anti-stuck mechanisms
      stuckPenalty: config.stuckPenalty ?? -0.5,
      repetitivePenalty: config.repetitivePenalty ?? -0.2,
      
      // Efficiency rewards
      speedBonus: config.speedBonus ?? 0.01,
      efficiencyBonus: config.efficiencyBonus ?? 0.05
    };
    
    // Reward clipping bounds
    this.rewardClipMin = config.rewardClipMin ?? -10.0;
    this.rewardClipMax = config.rewardClipMax ?? 10.0;
    
    // State tracking
    this.previousState = null;
    this.previousAction = null;
    this.idleFrames = 0;
    this.maxIdleFrames = 120; // 2 seconds at 60fps
    
    // Exploration tracking
    this.visitedPositions = new Set();
    this.positionGranularity = 50; // Grid size for tracking visited positions
    
    // Episode statistics
    this.episodeStats = this.resetEpisodeStats();
    
    // Stuck detection
    this.positionHistory = [];
    this.positionHistorySize = 30;
    this.stuckThreshold = 10; // pixels
    
    // Action repetition tracking
    this.actionHistory = [];
    this.actionHistorySize = 20;
    
    // Frame counter for episode
    this.frameCount = 0;
    
    // Store reference for compatibility
    this.gameScene = null;
  }
  
  /**
   * Main calculation method - compatible with GameScene usage
   * GameScene calls: rewardFunction.calculate(this)
   */
  calculate(gameScene, action = null) {
    // Store reference
    this.gameScene = gameScene;
    
    // Get current state from game scene
    const currentState = this.extractState(gameScene);
    
    // Calculate reward
    let reward = this.calculateReward(currentState, action);
    
    // Apply reward clipping to prevent reward hacking
    reward = this.clipReward(reward);
    
    // Update tracking
    this.updateTracking(currentState, action);
    
    // Store for next frame
    this.previousState = currentState;
    this.previousAction = action;
    this.frameCount++;
    
    return reward;
  }
  
  /**
   * Extract state information from GameScene
   */
  extractState(gameScene) {
    const state = {
      // Player state
      playerX: gameScene.player?.x ?? 0,
      playerY: gameScene.player?.y ?? 0,
      playerHP: gameScene.player?.hp ?? 0,
      playerEnergy: gameScene.player?.energy ?? 0,
      playerVelocityX: gameScene.player?.body?.velocity?.x ?? 0,
      playerVelocityY: gameScene.player?.body?.velocity?.y ?? 0,
      playerGrounded: gameScene.player?.body?.touching?.down ?? false,
      playerAttacking: gameScene.player?.isAttacking ?? false,
      
      // Game state
      score: gameScene.score ?? 0,
      currentLevel: gameScene.currentLevel ?? 1,
      isGameOver: gameScene.isGameOver ?? false,
      
      // Enemy state
      enemiesAlive: gameScene.enemyManager?.getActiveCount() ?? 0,
      
      // Exit position
      exitX: gameScene.exitPosition?.x ?? 0,
      exitY: gameScene.exitPosition?.y ?? 0,
      
      // Damage tracking (from combat system)
      damageDealtThisFrame: gameScene.combatSystem?.damageDealtThisFrame ?? 0,
      damageReceivedThisFrame: gameScene.combatSystem?.damageReceivedThisFrame ?? 0,
      enemiesKilledThisFrame: gameScene.combatSystem?.enemiesKilledThisFrame ?? 0,
      
      // Item tracking
      itemsCollectedThisFrame: gameScene.itemManager?.itemsCollectedThisFrame ?? 0
    };
    
    // Calculate distance to exit
    state.exitDistance = Math.sqrt(
      Math.pow(state.exitX - state.playerX, 2) +
      Math.pow(state.exitY - state.playerY, 2)
    );
    
    return state;
  }
  
  /**
   * Calculate reward based on state changes
   */
  calculateReward(currentState, action) {
    let reward = 0;
    
    // 1. Survival reward (small constant for staying alive)
    reward += this.weights.survival;
    
    // 2. Score progression
    if (this.previousState && currentState.score > this.previousState.score) {
      const scoreDelta = currentState.score - this.previousState.score;
      reward += scoreDelta * this.weights.score;
      this.episodeStats.scoreGained += scoreDelta;
    }
    
    // 3. Damage dealt reward
    if (currentState.damageDealtThisFrame > 0) {
      reward += currentState.damageDealtThisFrame * this.weights.damageDealt;
      this.episodeStats.damageDealt += currentState.damageDealtThisFrame;
    }
    
    // 4. Damage received penalty
    if (currentState.damageReceivedThisFrame > 0) {
      reward += currentState.damageReceivedThisFrame * this.weights.damageReceived;
      this.episodeStats.damageReceived += currentState.damageReceivedThisFrame;
    }
    
    // 5. Enemy kill reward
    if (currentState.enemiesKilledThisFrame > 0) {
      reward += currentState.enemiesKilledThisFrame * this.weights.enemyKill;
      this.episodeStats.enemiesKilled += currentState.enemiesKilledThisFrame;
    }
    
    // 6. Item collection reward
    if (currentState.itemsCollectedThisFrame > 0) {
      reward += currentState.itemsCollectedThisFrame * this.weights.itemCollected;
      this.episodeStats.itemsCollected += currentState.itemsCollectedThisFrame;
    }
    
    // 7. Progress towards exit
    if (this.previousState && currentState.exitDistance !== undefined) {
      const progressDelta = this.previousState.exitDistance - currentState.exitDistance;
      if (progressDelta > 0) {
        reward += progressDelta * this.weights.progressBonus;
      }
    }
    
    // 8. Exploration bonus (curiosity-driven)
    const explorationReward = this.calculateExplorationReward(currentState);
    reward += explorationReward;
    
    // 9. Level complete bonus
    if (currentState.score > this.previousState?.score && 
        currentState.enemiesAlive === 0 && 
        currentState.exitDistance < 100) {
      reward += this.weights.levelComplete;
      this.episodeStats.levelsCompleted++;
    }
    
    // 10. Death penalty
    if (currentState.isGameOver) {
      reward += this.weights.death;
      this.episodeStats.deaths++;
    }
    
    // 11. Low health penalty (encourage health management)
    if (currentState.playerHP < 30) {
      reward += this.weights.lowHealthPenalty;
    }
    
    // 12. Idle penalty (discourage staying still)
    if (this.isIdle(action)) {
      this.idleFrames++;
      if (this.idleFrames > this.maxIdleFrames) {
        reward += this.weights.idlePenalty;
      }
    } else {
      this.idleFrames = 0;
    }
    
    // 13. Stuck detection penalty
    if (this.isStuck(currentState)) {
      reward += this.weights.stuckPenalty;
      this.episodeStats.stuckCount++;
    }
    
    // 14. Repetitive action penalty
    if (this.isRepetitive(action)) {
      reward += this.weights.repetitivePenalty;
    }
    
    // 15. Speed bonus (reward efficient level completion)
    if (this.frameCount > 0 && this.frameCount < 1800) { // Under 30 seconds
      reward += this.weights.speedBonus;
    }
    
    // 16. Boss defeated bonus (detected by large score jump + no enemies)
    if (this.previousState && 
        currentState.enemiesAlive === 0 && 
        this.previousState.enemiesAlive > 0 &&
        currentState.score - this.previousState.score > 50) {
      reward += this.weights.bossDefeated;
      this.episodeStats.bossesDefeated++;
    }
    
    return reward;
  }
  
  /**
   * Calculate exploration bonus based on visited positions
   */
  calculateExplorationReward(currentState) {
    const gridX = Math.floor(currentState.playerX / this.positionGranularity);
    const gridY = Math.floor(currentState.playerY / this.positionGranularity);
    const posKey = `${gridX},${gridY}`;
    
    if (!this.visitedPositions.has(posKey)) {
      this.visitedPositions.add(posKey);
      this.episodeStats.uniquePositionsVisited++;
      return this.weights.explorationBonus;
    }
    
    return 0;
  }
  
  /**
   * Check if player is idle (not moving or acting)
   */
  isIdle(action) {
    if (!action) return true;
    
    // Check if no meaningful action is being taken
    return !action.moveLeft && 
           !action.moveRight && 
           !action.jump && 
           !action.attack &&
           !action.useAbility;
  }
  
  /**
   * Detect if player is stuck in one area
   */
  isStuck(currentState) {
    // Add current position to history
    this.positionHistory.push({ x: currentState.playerX, y: currentState.playerY });
    
    // Keep history size limited
    if (this.positionHistory.length > this.positionHistorySize) {
      this.positionHistory.shift();
    }
    
    // Check if player hasn't moved much recently
    if (this.positionHistory.length >= this.positionHistorySize) {
      const firstPos = this.positionHistory[0];
      const lastPos = this.positionHistory[this.positionHistory.length - 1];
      const distance = Math.sqrt(
        Math.pow(lastPos.x - firstPos.x, 2) +
        Math.pow(lastPos.y - firstPos.y, 2)
      );
      
      return distance < this.stuckThreshold;
    }
    
    return false;
  }
  
  /**
   * Detect repetitive action patterns
   */
  isRepetitive(action) {
    if (!action) return false;
    
    // Convert action to string for comparison
    const actionKey = `${action.moveLeft ? 1 : 0}${action.moveRight ? 1 : 0}${action.jump ? 1 : 0}${action.attack ? 1 : 0}`;
    
    this.actionHistory.push(actionKey);
    
    // Keep history size limited
    if (this.actionHistory.length > this.actionHistorySize) {
      this.actionHistory.shift();
    }
    
    // Check if same action repeated too many times
    if (this.actionHistory.length >= this.actionHistorySize) {
      const uniqueActions = new Set(this.actionHistory);
      return uniqueActions.size <= 2; // Only 1-2 unique actions in history
    }
    
    return false;
  }
  
  /**
   * Clip reward to prevent reward hacking
   */
  clipReward(reward) {
    return Math.max(this.rewardClipMin, Math.min(this.rewardClipMax, reward));
  }
  
  /**
   * Update tracking state
   */
  updateTracking(currentState, action) {
    // Update episode statistics (don't recalculate reward, just track frame)
    this.episodeStats.frames++;
  }
  
  /**
   * Reset episode statistics
   */
  resetEpisodeStats() {
    return {
      totalReward: 0,
      frames: 0,
      scoreGained: 0,
      damageDealt: 0,
      damageReceived: 0,
      enemiesKilled: 0,
      itemsCollected: 0,
      levelsCompleted: 0,
      bossesDefeated: 0,
      deaths: 0,
      stuckCount: 0,
      uniquePositionsVisited: 0
    };
  }
  
  /**
   * Get episode statistics (for training metrics)
   */
  getEpisodeStats() {
    return { ...this.episodeStats };
  }
  
  /**
   * End current episode and get final statistics
   */
  endEpisode() {
    const stats = this.getEpisodeStats();
    this.reset();
    return stats;
  }
  
  /**
   * Reset all tracking state (call at episode start)
   */
  reset() {
    this.previousState = null;
    this.previousAction = null;
    this.idleFrames = 0;
    this.visitedPositions.clear();
    this.positionHistory = [];
    this.actionHistory = [];
    this.frameCount = 0;
    this.episodeStats = this.resetEpisodeStats();
  }
  
  /**
   * Add immediate reward (for event-based rewards)
   * Compatible with GameScene calls
   */
  addImmediateReward(reward) {
    // This is called by GameScene for immediate event rewards
    // Store it to be included in next calculate() call
    if (!this.pendingImmediateReward) {
      this.pendingImmediateReward = 0;
    }
    this.pendingImmediateReward += reward;
  }
  
  /**
   * Update configuration weights
   */
  updateConfig(config) {
    Object.keys(config).forEach(key => {
      if (this.weights.hasOwnProperty(key)) {
        this.weights[key] = config[key];
      }
    });
  }
  
  /**
   * Get current configuration
   */
  getConfig() {
    return { ...this.weights };
  }
  
  /**
   * Calculate reward for specific events (for external use)
   */
  calculateEventReward(event, data = {}) {
    switch (event) {
      case 'enemyKilled':
        return this.weights.enemyKill * (data.isBoss ? 10 : 1);
      case 'damageDealt':
        return data.amount * this.weights.damageDealt;
      case 'damageReceived':
        return data.amount * this.weights.damageReceived;
      case 'itemCollected':
        return this.weights.itemCollected;
      case 'levelComplete':
        return this.weights.levelComplete;
      case 'playerDeath':
        return this.weights.death;
      case 'bossDefeated':
        return this.weights.bossDefeated;
      case 'exploration':
        return this.weights.explorationBonus;
      default:
        return 0;
    }
  }
}

export default RewardFunction;
