import { QLearner } from './QLearner.js';
import { StateEncoder } from './StateEncoder.js';
import { RewardCalculator } from './RewardCalculator.js';
import { ModelStorage } from './ModelStorage.js';
import { AI_ACTIONS, GAME_WIDTH, GAME_HEIGHT } from '../constants.js';

/**
 * AIController - Main interface between AI system and game
 * Manages the AI lifecycle and decision making
 */
export class AIController {
  constructor(scene) {
    this.scene = scene;
    this.enabled = false;
    this.trainingMode = false;
    
    // AI Components
    this.qLearner = new QLearner();
    this.stateEncoder = new StateEncoder();
    this.rewardCalculator = new RewardCalculator();
    this.modelStorage = new ModelStorage();
    
    // Current state tracking
    this.currentState = null;
    this.currentStateKey = null;
    this.currentAction = null;
    
    // Training tracking
    this.episodeStartTime = 0;
    this.totalTrainingTime = 0;
    this.bestScore = 0;
    
    // Action cooldowns (prevent spamming)
    this.actionCooldowns = {
      bubble: 0,
      jump: 0
    };
    this.cooldownFrames = {
      bubble: 30,  // 0.5 second
      jump: 15     // 0.25 second
    };
  }

  /**
   * Initialize AI system
   * @param {boolean} loadSaved - Whether to load saved model
   */
  init(loadSaved = true) {
    if (loadSaved) {
      this.loadModel();
    }
    console.log('AI Controller initialized');
  }

  /**
   * Enable AI control
   * @param {boolean} training - Whether in training mode
   */
  enable(training = false) {
    this.enabled = true;
    this.trainingMode = training;
    this.rewardCalculator.reset();
    this.episodeStartTime = Date.now();
    
    if (training) {
      this.qLearner.startEpisode();
    }
    
    console.log(`AI enabled (training: ${training})`);
  }

  /**
   * Disable AI control
   */
  disable() {
    if (this.trainingMode) {
      this.qLearner.endEpisode();
      this.totalTrainingTime += Date.now() - this.episodeStartTime;
    }
    this.enabled = false;
    console.log('AI disabled');
  }

  /**
   * Get the current game state from the scene
   * @returns {Object} - Game state for AI
   */
  getGameState() {
    const player = this.scene.player;
    const enemies = this.scene.enemies || [];
    const items = this.scene.items || [];
    
    // Find nearest enemy
    let nearestEnemyDist = Infinity;
    let nearestEnemyX = 0;
    let nearestEnemyY = 0;
    
    for (const enemy of enemies) {
      if (enemy.active) {
        const dist = Phaser.Math.Distance.Between(
          player.x, player.y,
          enemy.x, enemy.y
        );
        if (dist < nearestEnemyDist) {
          nearestEnemyDist = dist;
          nearestEnemyX = enemy.x;
          nearestEnemyY = enemy.y;
        }
      }
    }
    
    // Find nearest item
    let nearestItemDist = Infinity;
    for (const item of items) {
      if (item.active) {
        const dist = Phaser.Math.Distance.Between(
          player.x, player.y,
          item.x, item.y
        );
        if (dist < nearestItemDist) {
          nearestItemDist = dist;
        }
      }
    }
    
    // Check for hazards
    const nearHazard = this.checkNearHazard(player);
    
    return {
      playerX: player.x,
      playerY: player.y,
      playerVelX: player.body.velocity.x,
      playerVelY: player.body.velocity.y,
      onGround: player.body.touching.down || player.body.blocked.down,
      onVine: player.onVine || false,
      bubbleReady: player.bubbleCooldown <= 0,
      nearestEnemyDist,
      nearestEnemyX,
      nearestEnemyY,
      nearestItemDist,
      nearHazard,
      score: this.scene.score || 0,
      lives: this.scene.lives || 3,
      isDead: !player.active,
      enemiesDefeated: this.scene.enemiesDefeatedThisFrame || 0,
      itemsCollected: this.scene.itemsCollectedThisFrame || 0
    };
  }

  /**
   * Check if player is near a hazard
   * @param {Object} player - Player sprite
   * @returns {boolean}
   */
  checkNearHazard(player) {
    const hazards = this.scene.hazards || [];
    for (const hazard of hazards) {
      const dist = Phaser.Math.Distance.Between(
        player.x, player.y,
        hazard.x, hazard.y
      );
      if (dist < 100) {
        return true;
      }
    }
    return false;
  }

  /**
   * Process AI decision for current frame
   * @returns {Object|null} - Action to take, or null if AI disabled
   */
  update() {
    if (!this.enabled || !this.scene.player || !this.scene.player.active) {
      return null;
    }
    
    // Get current game state
    this.currentState = this.getGameState();
    
    // Encode state for Q-Learning
    this.currentStateKey = this.stateEncoder.encodeSimple(this.currentState);
    
    // Calculate reward if training
    let reward = 0;
    if (this.trainingMode) {
      reward = this.rewardCalculator.calculate(this.currentState);
    }
    
    // Get action from Q-Learner
    const result = this.qLearner.step(
      this.currentStateKey,
      reward,
      this.currentState.isDead
    );
    
    this.currentAction = result.action;
    
    // Update cooldowns
    this.updateCooldowns();
    
    // Execute action
    this.executeAction(result.action);
    
    return {
      action: result.action,
      state: this.currentStateKey,
      reward,
      qValue: result.qValue,
      explorationRate: result.explorationRate
    };
  }

  /**
   * Execute an AI action
   * @param {string} action - Action to execute
   */
  executeAction(action) {
    const player = this.scene.player;
    if (!player || !player.body) return;
    
    // Reset movement
    player.body.setVelocityX(0);
    
    switch (action) {
      case AI_ACTIONS.MOVE_LEFT:
        player.body.setVelocityX(-200);
        player.setFlipX(true);
        break;
        
      case AI_ACTIONS.MOVE_RIGHT:
        player.body.setVelocityX(200);
        player.setFlipX(false);
        break;
        
      case AI_ACTIONS.JUMP:
        if ((player.body.touching.down || player.body.blocked.down) && this.actionCooldowns.jump <= 0) {
          player.body.setVelocityY(-400);
          this.actionCooldowns.jump = this.cooldownFrames.jump;
        }
        break;
        
      case AI_ACTIONS.BUBBLE:
        if (this.actionCooldowns.bubble <= 0 && player.bubbleCooldown <= 0) {
          if (this.scene.shootBubble) {
            this.scene.shootBubble();
          }
          this.actionCooldowns.bubble = this.cooldownFrames.bubble;
        }
        break;
        
      case AI_ACTIONS.CLIMB_UP:
        if (player.onVine) {
          player.body.setVelocityY(-150);
        }
        break;
        
      case AI_ACTIONS.CLIMB_DOWN:
        if (player.onVine) {
          player.body.setVelocityY(100);
        }
        break;
        
      case AI_ACTIONS.IDLE:
      default:
        // Do nothing
        break;
    }
  }

  /**
   * Update action cooldowns
   */
  updateCooldowns() {
    for (const action in this.actionCooldowns) {
      if (this.actionCooldowns[action] > 0) {
        this.actionCooldowns[action]--;
      }
    }
  }

  /**
   * Handle episode end
   * @param {number} finalScore - Final episode score
   */
  onEpisodeEnd(finalScore) {
    if (this.trainingMode) {
      // Give final death reward if dead
      if (this.currentState && this.currentState.isDead) {
        const deathReward = this.rewardCalculator.rewards.DEATH;
        this.qLearner.learn(
          this.currentStateKey,
          this.currentAction,
          deathReward,
          null,
          true
        );
      }
      
      this.qLearner.endEpisode();
      
      // Track best score
      if (finalScore > this.bestScore) {
        this.bestScore = finalScore;
      }
      
      this.totalTrainingTime += Date.now() - this.episodeStartTime;
      
      // Auto-save every 10 episodes
      if (this.qLearner.episodeCount % 10 === 0) {
        this.saveModel();
      }
    }
  }

  /**
   * Get current AI statistics
   * @returns {Object}
   */
  getStats() {
    const qStats = this.qLearner.getStats();
    return {
      ...qStats,
      bestScore: this.bestScore,
      totalTrainingTime: this.totalTrainingTime,
      enabled: this.enabled,
      trainingMode: this.trainingMode,
      currentState: this.currentStateKey,
      currentAction: this.currentAction
    };
  }

  /**
   * Save the AI model
   * @returns {boolean}
   */
  saveModel() {
    return this.modelStorage.save({
      qLearner: this.qLearner,
      stats: {
        averageReward: this.qLearner.getAverageReward(),
        bestReward: this.bestScore,
        totalTrainingTime: this.totalTrainingTime
      }
    });
  }

  /**
   * Load the AI model
   * @returns {boolean}
   */
  loadModel() {
    const model = this.modelStorage.load();
    
    if (model) {
      this.qLearner.importQTable(model.qTable);
      this.qLearner.episodeCount = model.episodeCount;
      this.qLearner.explorationRate = model.explorationRate;
      this.qLearner.episodeRewards = model.episodeRewards || [];
      this.bestScore = model.stats?.bestReward || 0;
      this.totalTrainingTime = model.stats?.totalTrainingTime || 0;
      console.log(`Loaded model from episode ${model.episodeCount}`);
      return true;
    }
    
    return false;
  }

  /**
   * Reset AI to initial state
   */
  reset() {
    this.qLearner.reset();
    this.rewardCalculator.reset();
    this.bestScore = 0;
    this.totalTrainingTime = 0;
    this.currentState = null;
    this.currentStateKey = null;
    this.currentAction = null;
  }

  /**
   * Clear saved model
   */
  clearSavedModel() {
    this.modelStorage.clear();
  }

  /**
   * Export model to file
   */
  exportModel() {
    this.modelStorage.exportToFile({
      qLearner: this.qLearner,
      stats: {
        averageReward: this.qLearner.getAverageReward(),
        bestReward: this.bestScore,
        totalTrainingTime: this.totalTrainingTime
      }
    });
  }

  /**
   * Import model from file
   * @param {File} file - Model file
   */
  async importModel(file) {
    try {
      const model = await this.modelStorage.importFromFile(file);
      this.qLearner.importQTable(model.qTable);
      this.qLearner.episodeCount = model.episodeCount;
      this.qLearner.explorationRate = model.explorationRate;
      this.qLearner.episodeRewards = model.episodeRewards || [];
      this.bestScore = model.stats?.bestReward || 0;
      this.totalTrainingTime = model.stats?.totalTrainingTime || 0;
      console.log(`Imported model from episode ${model.episodeCount}`);
      return true;
    } catch (error) {
      console.error('Failed to import model:', error);
      return false;
    }
  }
}

export default AIController;