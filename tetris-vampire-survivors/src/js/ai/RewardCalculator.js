/**
 * RewardCalculator
 * Computes rewards for the AI agent based on game state changes
 */

import { CONFIG } from '../js/config.js';

export class RewardCalculator {
  constructor(gameScene) {
    this.gameScene = gameScene;
    
    // Track previous state for delta calculations
    this.prevScore = 0;
    this.prevLines = 0;
    this.prevLevel = 1;
    this.prevHealth = CONFIG.PLAYER_STARTING_HEALTH;
    this.prevEnemiesKilled = 0;
    this.prevGridHeight = 0;
    this.noActionFrames = 0;
    this.lastActionTime = 0;
    
    // Cumulative tracking
    this.totalEnemiesKilled = 0;
    this.totalDamageDealt = 0;
  }
  
  reset() {
    this.prevScore = 0;
    this.prevLines = 0;
    this.prevLevel = 1;
    this.prevHealth = CONFIG.PLAYER_STARTING_HEALTH;
    this.prevEnemiesKilled = 0;
    this.prevGridHeight = 0;
    this.noActionFrames = 0;
    this.lastActionTime = 0;
    this.totalEnemiesKilled = 0;
    this.totalDamageDealt = 0;
  }
  
  calculate() {
    let reward = 0;
    const state = this.gameScene.getState();
    
    // 1. Line clear rewards
    const linesDelta = state.linesCleared - this.prevLines;
    if (linesDelta > 0) {
      reward += this.calculateLineClearReward(linesDelta);
    }
    
    // 2. Score increase (general progress)
    const scoreDelta = state.score - this.prevScore;
    reward += scoreDelta * 0.01; // Small reward proportional to score
    
    // 3. Survival reward (small positive for staying alive)
    reward += CONFIG.AI.REWARD_SURVIVAL;
    
    // 4. Health-based rewards
    const healthDelta = state.playerHealth - this.prevHealth;
    if (healthDelta < 0) {
      // Took damage
      reward += CONFIG.AI.REWARD_PENALTY_DAMAGE * Math.abs(healthDelta) / 10;
    }
    
    // 5. Level up reward
    if (state.playerLevel > this.prevLevel) {
      reward += CONFIG.AI.REWARD_LEVEL_UP;
    }
    
    // 6. Enemy kill rewards
    const currentEnemiesKilled = this.totalEnemiesKilled;
    if (currentEnemiesKilled > this.prevEnemiesKilled) {
      const killsDelta = currentEnemiesKilled - this.prevEnemiesKilled;
      reward += killsDelta * CONFIG.AI.REWARD_ENEMY_KILL;
    }
    
    // 7. Grid management rewards (encourage good stacking)
    const gridHeight = Math.max(...this.gameScene.tetrisBoard.getColumnHeights());
    const holes = this.gameScene.tetrisBoard.getHoles();
    
    // Penalty for high stacks
    if (gridHeight > 15) {
      reward -= (gridHeight - 15) * 0.5;
    }
    
    // Penalty for creating holes
    const holesDelta = holes - this.prevHoles;
    if (holesDelta > 0) {
      reward -= holesDelta * 0.3;
    }
    
    // 8. Game over penalty
    if (state.playerHealth <= 0) {
      reward += CONFIG.AI.REWARD_PENALTY_DEATH;
    }
    
    // 9. Death from stacking too high
    if (this.gameScene.tetrisBoard.isGameOver()) {
      reward += CONFIG.AI.REWARD_PENALTY_DEATH * 0.5;
    }
    
    // Update previous state tracking
    this.prevScore = state.score;
    this.prevLines = state.linesCleared;
    this.prevLevel = state.playerLevel;
    this.prevHealth = state.playerHealth;
    this.prevEnemiesKilled = currentEnemiesKilled;
    this.prevGridHeight = gridHeight;
    this.prevHoles = holes;
    
    return reward;
  }
  
  calculateLineClearReward(linesCleared) {
    let reward = 0;
    
    // Base reward per line
    reward += linesCleared * CONFIG.AI.REWARD_LINE_CLEAR;
    
    // Bonus for multi-line clears
    if (linesCleared > 1) {
      reward += (linesCleared - 1) * CONFIG.AI.REWARD_MULTI_LINE;
    }
    
    // Tetris bonus (4 lines)
    if (linesCleared === 4) {
      reward += CONFIG.AI.REWARD_TETRIS;
    }
    
    // Combo bonus
    const combo = this.gameScene.combo;
    if (combo > 1) {
      reward *= (1 + combo * 0.1); // 10% bonus per combo level
    }
    
    return reward;
  }
  
  /**
   * Called when an enemy is killed
   */
  onEnemyKill(enemy) {
    this.totalEnemiesKilled++;
    
    if (enemy.isBoss) {
      return CONFIG.AI.REWARD_BOSS_KILL;
    }
    
    return CONFIG.AI.REWARD_ENEMY_KILL;
  }
  
  /**
   * Called when damage is dealt to enemies
   */
  onDamageDealt(amount) {
    this.totalDamageDealt += amount;
    return amount * 0.01; // Small reward proportional to damage
  }
  
  /**
   * Get reward components for analysis
   */
  getRewardBreakdown() {
    const state = this.gameScene.getState();
    
    return {
      lineClears: (state.linesCleared - this.prevLines) * CONFIG.AI.REWARD_LINE_CLEAR,
      survival: CONFIG.AI.REWARD_SURVIVAL,
      healthChange: state.playerHealth - this.prevHealth,
      levelUp: state.playerLevel > this.prevLevel ? CONFIG.AI.REWARD_LEVEL_UP : 0,
      gridPenalty: Math.max(0, this.prevGridHeight - 15) * 0.5,
      holePenalty: Math.max(0, (this.gameScene.tetrisBoard.getHoles() - this.prevHoles)) * 0.3
    };
  }
}

/**
 * Shaped Reward Calculator with more sophisticated reward engineering
 */
export class ShapedRewardCalculator extends RewardCalculator {
  constructor(gameScene) {
    super(gameScene);
    
    // Additional tracking for shaped rewards
    this.lastPiecePlacementQuality = 0;
    this.consecutiveGoodMoves = 0;
    this.lastClearTime = 0;
    this.actionHistory = [];
  }
  
  calculate() {
    let reward = super.calculate();
    
    // Additional shaped rewards
    
    // 1. Placement quality reward
    const placementQuality = this.evaluatePlacementQuality();
    reward += (placementQuality - this.lastPiecePlacementQuality) * 0.1;
    this.lastPiecePlacementQuality = placementQuality;
    
    // 2. Consistency bonus (reward consecutive good moves)
    if (placementQuality > 0.5) {
      this.consecutiveGoodMoves++;
      if (this.consecutiveGoodMoves > 3) {
        reward += 0.05 * this.consecutiveGoodMoves;
      }
    } else {
      this.consecutiveGoodMoves = 0;
    }
    
    // 3. Speed bonus for quick line clears
    const timeSinceLastClear = this.gameScene.time.now - this.lastClearTime;
    if (this.gameScene.linesCleared > this.prevLines) {
      if (timeSinceLastClear < 5000) { // Within 5 seconds
        reward += 0.5;
      }
      this.lastClearTime = this.gameScene.time.now;
    }
    
    // 4. Diversity bonus (encourage using different pieces effectively)
    this.actionHistory.push(this.gameScene.tetrisBoard.currentPieceType);
    if (this.actionHistory.length > 20) {
      this.actionHistory.shift();
    }
    const uniquePieces = new Set(this.actionHistory).size;
    reward += uniquePieces * 0.01; // Small bonus for variety
    
    return reward;
  }
  
  evaluatePlacementQuality() {
    const board = this.gameScene.tetrisBoard;
    let quality = 0.5; // Neutral starting point
    
    // Lower is better for these metrics
    const heights = board.getColumnHeights();
    const maxHeight = Math.max(...heights);
    const minHeight = Math.min(...heights.filter(h => h > 0));
    const holes = board.getHoles();
    const bumpiness = board.getBumpiness();
    
    // Reward low, even stacks
    if (maxHeight < 10) quality += 0.2;
    if (maxHeight - minHeight < 3) quality += 0.1;
    
    // Penalize holes and bumpiness
    quality -= holes * 0.05;
    quality -= bumpiness * 0.01;
    
    // Reward near-complete lines
    const state = this.gameScene.getState();
    for (let y = 0; y < CONFIG.GRID_HEIGHT; y++) {
      let filled = 0;
      for (let x = 0; x < CONFIG.GRID_WIDTH; x++) {
        if (state.grid[y][x]) filled++;
      }
      if (filled >= CONFIG.GRID_WIDTH - 1) {
        quality += 0.1; // Almost complete line
      }
    }
    
    return Math.max(0, Math.min(1, quality));
  }
}

export default RewardCalculator;
