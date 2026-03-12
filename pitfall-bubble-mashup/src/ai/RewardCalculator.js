import { AI_REWARDS } from '../constants.js';

/**
 * RewardCalculator - Computes rewards for AI learning
 * Encourages desirable behaviors and penalizes mistakes
 */
export class RewardCalculator {
  constructor() {
    this.rewards = AI_REWARDS;
    
    // Track state changes
    this.previousScore = 0;
    this.previousLives = 3;
    this.previousX = 0;
    this.stuckFrames = 0;
    this.maxStuckFrames = 60; // 1 second at 60fps
    
    // Episode tracking
    this.episodeReward = 0;
    this.rewardBreakdown = {
      score: 0,
      enemyDefeated: 0,
      itemCollected: 0,
      progress: 0,
      damage: 0,
      death: 0,
      time: 0,
      stuck: 0,
      vine: 0
    };
  }

  /**
   * Reset for new episode
   */
  reset() {
    this.previousScore = 0;
    this.previousLives = 3;
    this.previousX = 0;
    this.stuckFrames = 0;
    this.episodeReward = 0;
    this.rewardBreakdown = {
      score: 0,
      enemyDefeated: 0,
      itemCollected: 0,
      progress: 0,
      damage: 0,
      death: 0,
      time: 0,
      stuck: 0,
      vine: 0
    };
  }

  /**
   * Calculate reward for current game state
   * @param {Object} currentState - Current game state
   * @param {Object} previousState - Previous game state (optional)
   * @returns {number} - Total reward for this step
   */
  calculate(currentState, previousState = null) {
    let totalReward = 0;

    // Score-based reward
    const scoreDiff = currentState.score - this.previousScore;
    if (scoreDiff > 0) {
      const scoreReward = scoreDiff * this.rewards.SCORE_GAIN;
      totalReward += scoreReward;
      this.rewardBreakdown.score += scoreReward;
    }

    // Enemy defeated
    if (currentState.enemiesDefeated > 0) {
      const enemyReward = currentState.enemiesDefeated * this.rewards.ENEMY_DEFEATED;
      totalReward += enemyReward;
      this.rewardBreakdown.enemyDefeated += enemyReward;
      currentState.enemiesDefeated = 0; // Reset counter
    }

    // Item collected
    if (currentState.itemsCollected > 0) {
      const itemReward = currentState.itemsCollected * this.rewards.ITEM_COLLECTED;
      totalReward += itemReward;
      this.rewardBreakdown.itemCollected += itemReward;
      currentState.itemsCollected = 0; // Reset counter
    }

    // Progress reward (moving right in Pitfall-style)
    const xDiff = currentState.playerX - this.previousX;
    if (xDiff > 5) {
      totalReward += this.rewards.PROGRESS_RIGHT;
      this.rewardBreakdown.progress += this.rewards.PROGRESS_RIGHT;
    }

    // Damage penalty
    if (currentState.lives < this.previousLives) {
      totalReward += this.rewards.DAMAGE_TAKEN;
      this.rewardBreakdown.damage += this.rewards.DAMAGE_TAKEN;
    }

    // Death penalty
    if (currentState.isDead) {
      totalReward += this.rewards.DEATH;
      this.rewardBreakdown.death += this.rewards.DEATH;
    }

    // Time penalty (encourages efficiency)
    totalReward += this.rewards.TIME_PENALTY;
    this.rewardBreakdown.time += this.rewards.TIME_PENALTY;

    // Stuck penalty (prevents infinite loops)
    if (Math.abs(currentState.playerVelX) < 10 && Math.abs(currentState.playerVelY) < 10) {
      this.stuckFrames++;
      if (this.stuckFrames > this.maxStuckFrames) {
        totalReward += this.rewards.STUCK_PENALTY;
        this.rewardBreakdown.stuck += this.rewards.STUCK_PENALTY;
      }
    } else {
      this.stuckFrames = 0;
    }

    // Vine swing bonus (encourages using game mechanics)
    if (currentState.onVine && Math.abs(currentState.playerVelX) > 50) {
      totalReward += this.rewards.VINE_SWING_BONUS;
      this.rewardBreakdown.vine += this.rewards.VINE_SWING_BONUS;
    }

    // Update tracking
    this.previousScore = currentState.score;
    this.previousLives = currentState.lives;
    this.previousX = currentState.playerX;
    this.episodeReward += totalReward;

    return totalReward;
  }

  /**
   * Get detailed reward breakdown
   * @returns {Object}
   */
  getBreakdown() {
    return { ...this.rewardBreakdown };
  }

  /**
   * Get total episode reward
   * @returns {number}
   */
  getEpisodeReward() {
    return this.episodeReward;
  }

  /**
   * Custom reward shaping - add bonus for specific behaviors
   * @param {string} behavior - Behavior type
   * @param {number} value - Bonus value
   */
  addCustomReward(behavior, value) {
    if (this.rewardBreakdown.hasOwnProperty(behavior)) {
      this.rewardBreakdown[behavior] += value;
    }
    this.episodeReward += value;
    return value;
  }

  /**
   * Set game state reference for reward calculation
   * @param {Object} gameState - Current game state
   */
  setGameState(gameState) {
    // Store reference for complex reward calculations
    this.gameState = gameState;
  }
}

export default RewardCalculator;