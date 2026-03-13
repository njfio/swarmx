/**
 * RewardFunction.js
 * Calculates rewards for the AI reinforcement learning agent
 */

export class RewardFunction {
  constructor(config = {}) {
    // Reward weights
    this.weights = {
      score: config.scoreWeight || 1.0,
      survival: config.survivalWeight || 0.1,
      damageDealt: config.damageDealtWeight || 2.0,
      damageReceived: config.damageReceivedWeight || -3.0,
      enemyKill: config.enemyKillWeight || 10.0,
      levelComplete: config.levelCompleteWeight || 50.0,
      bossDefeated: config.bossDefeatedWeight || 100.0,
      itemCollected: config.itemCollectedWeight || 5.0,
      death: config.deathWeight || -100.0,
      idle: config.idleWeight || -0.5,
      progressBonus: config.progressBonusWeight || 0.01
    };
    
    // Track state for delta calculations
    this.previousState = null;
    this.idleFrames = 0;
    this.maxIdleFrames = 60; // 1 second at 60fps
  }
  
  /**
   * Calculate reward based on game state change
   */
  calculate(currentState, previousState, action) {
    let reward = 0;
    
    // Survival reward (small constant reward for staying alive)
    reward += this.weights.survival;
    
    // Score delta reward
    if (previousState && currentState.score > previousState.score) {
      const scoreDelta = currentState.score - previousState.score;
      reward += scoreDelta * this.weights.score;
    }
    
    // Damage dealt reward
    if (currentState.damageDealt > 0) {
      reward += currentState.damageDealt * this.weights.damageDealt;
    }
    
    // Damage received penalty
    if (previousState && currentState.playerHp < previousState.playerHp) {
      const damageReceived = previousState.playerHp - currentState.playerHp;
      reward += damageReceived * this.weights.damageReceived;
    }
    
    // Enemy kill reward
    if (currentState.enemiesKilled > 0) {
      reward += currentState.enemiesKilled * this.weights.enemyKill;
    }
    
    // Level complete bonus
    if (currentState.levelComplete) {
      reward += this.weights.levelComplete;
    }
    
    // Boss defeated bonus
    if (currentState.bossDefeated) {
      reward += this.weights.bossDefeated;
    }
    
    // Item collected reward
    if (currentState.itemsCollected > 0) {
      reward += currentState.itemsCollected * this.weights.itemCollected;
    }
    
    // Death penalty
    if (currentState.playerDead) {
      reward += this.weights.death;
    }
    
    // Progress reward - moving towards exit
    if (previousState && currentState.exitDistance && previousState.exitDistance) {
      const progressDelta = previousState.exitDistance - currentState.exitDistance;
      if (progressDelta > 0) {
        reward += progressDelta * this.weights.progressBonus;
      }
    }
    
    // Idle penalty - discourage staying still
    if (action && !action.moveLeft && !action.moveRight && !action.jump && !action.attack) {
      this.idleFrames++;
      if (this.idleFrames > this.maxIdleFrames) {
        reward += this.weights.idle;
      }
    } else {
      this.idleFrames = 0;
    }
    
    return reward;
  }
  
  /**
   * Calculate reward for specific events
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
      default:
        return 0;
    }
  }
  
  /**
   * Reset tracking state
   */
  reset() {
    this.previousState = null;
    this.idleFrames = 0;
  }
  
  /**
   * Update configuration
   */
  updateConfig(config) {
    Object.keys(config).forEach(key => {
      if (this.weights.hasOwnProperty(key)) {
        this.weights[key] = config[key];
      }
    });
  }
}

export default RewardFunction;
