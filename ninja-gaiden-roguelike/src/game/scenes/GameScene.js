import Phaser from 'phaser';
import { GameConfig } from '../config';
import { Player } from '../entities/Player';
import { EnemyManager } from '../entities/EnemyManager';
import { ItemManager } from '../entities/ItemManager';
import { LevelGenerator } from '../systems/LevelGenerator';
import { CombatSystem } from '../systems/CombatSystem';
import { HUD } from '../../ui/HUD';
import { DQNAgent } from '../../ai/DQNAgent';
import { StateEncoder } from '../../ai/StateEncoder';
import { RewardFunction } from '../../ai/RewardFunction';
import { TrainingManager, TrainingMode } from '../../ai/TrainingManager';
import { ParticleManager } from '../graphics/Particles';

export class GameScene extends Phaser.Scene {
  constructor() {
    super({ key: 'GameScene' });
    
    // Game state
    this.score = 0;
    this.currentLevel = 1;
    this.gameMode = GameConfig.modes.MANUAL;
    this.isPaused = false;
    this.isGameOver = false;
    
    // Systems
    this.levelGenerator = null;
    this.combatSystem = null;
    this.enemyManager = null;
    this.itemManager = null;
    this.particleManager = null;
    this.hud = null;
    
    // AI - Legacy support (direct DQN integration)
    this.aiAgent = null;
    this.stateEncoder = null;
    this.rewardFunction = null;
    this.lastState = null;
    this.lastAction = null;
    this.frameCount = 0;
    
    // Training Manager integration
    this.trainingManager = null;
    this.isTrainingMode = false;
    
    // Callbacks for TrainingManager
    this._onEpisodeEndCallback = null;
    this._onStepCompleteCallback = null;
    
    // Performance tracking
    this.performanceMetrics = {
      lastUpdateTime: 0,
      frameTime: 0,
      aiUpdateTime: 0,
      avgFrameTime: 0
    };
    
    // Adaptive AI frame skipping
    this.aiFrameSkip = GameConfig.ai.frameSkip;
    this.aiSkipCounter = 0;
    this.adaptiveAI = true;
    
    // AI action for frame skip
    this.currentAIAction = 0;
    
    // Bind shutdown handler for cleanup
    this.events.once('shutdown', this.onShutdown, this);
    this.events.once('destroy', this.onDestroy, this);
  }

  init(data) {
    this.gameMode = data?.mode || GameConfig.modes.MANUAL;
    this.isTrainingMode = data?.trainingMode || false;
    this.score = 0;
    this.currentLevel = 1;
    this.isPaused = false;
    this.isGameOver = false;
    this.frameCount = 0;
    
    // Reset episode state
    this.episodeScore = 0;
    this.episodeStartTime = Date.now();
  }

  create() {
    // Set up physics world
    this.physics.world.setBounds(0, 0, GameConfig.width, GameConfig.height);
    
    // Create systems
    this.levelGenerator = new LevelGenerator(this);
    this.combatSystem = new CombatSystem(this);
    this.particleManager = new ParticleManager(this);
    
    // Generate level
    this.generateLevel();
    
    // Create player
    this.createPlayer();
    
    // Create managers
    this.enemyManager = new EnemyManager(this);
    this.itemManager = new ItemManager(this);
    
    // Spawn initial enemies
    this.enemyManager.spawnEnemies(this.currentLevel);
    
    // Create HUD
    this.hud = new HUD(this);
    this.hud.create();
    
    // Set up input
    this.setupInput();
    
    // Initialize AI if needed
    if (this.gameMode !== GameConfig.modes.MANUAL) {
      this.initializeAI();
    }
    
    // Initialize TrainingManager if in training mode
    if (this.isTrainingMode) {
      this.initializeTrainingManager();
    }
    
    // Camera setup
    this.cameras.main.startFollow(this.player, true, 0.1, 0.1);
    this.cameras.main.setDeadzone(100, 100);
    
    // Level complete zone
    this.createExitZone();
  }

  update(time, delta) {
    if (this.isPaused || this.isGameOver) return;
    
    // Performance tracking
    this.performanceMetrics.lastUpdateTime = time;
    this.performanceMetrics.frameTime = delta;
    this.performanceMetrics.avgFrameTime = 
      (this.performanceMetrics.avgFrameTime * 0.9) + (delta * 0.1);
    
    this.frameCount++;
    
    // Process manual input (only in manual mode)
    if (this.gameMode === GameConfig.modes.MANUAL) {
      this.processManualInput();
    }
    
    // Update player
    this.player.update(delta);
    
    // Update enemies
    this.enemyManager.update(delta);
    
    // Update items
    this.itemManager.update(delta);
    
    // Update combat
    this.combatSystem.update();
    
    // Update HUD
    if (!this.skipRendering) {
      this.hud.update();
    }
    
    // TrainingManager update (for training mode)
    if (this.isTrainingMode && this.trainingManager) {
      this.trainingManager.update(delta);
    }
    // Legacy AI update (for AI play mode)
    else if (this.gameMode === GameConfig.modes.AI_PLAY) {
      this.aiSkipCounter++;
      
      // Adaptive frame skipping based on performance
      if (this.adaptiveAI && this.performanceMetrics.avgFrameTime > 16) {
        this.aiFrameSkip = Math.min(8, this.aiFrameSkip + 1);
      } else if (this.adaptiveAI && this.performanceMetrics.avgFrameTime < 12) {
        this.aiFrameSkip = Math.max(2, this.aiFrameSkip - 1);
      }
      
      if (this.aiSkipCounter >= this.aiFrameSkip) {
        this.updateAI();
        this.aiSkipCounter = 0;
      }
    }
    
    // Check level completion
    this.checkLevelComplete();
    
    // Trigger step complete callback for TrainingManager
    if (this._onStepCompleteCallback && this.isTrainingMode) {
      this._onStepCompleteCallback({
        step: this.frameCount,
        score: this.score
      });
    }
  }

  /**
   * Handle scene shutdown - cleanup resources
   * Called when scene is stopped but may be restarted
   */
  onShutdown() {
    console.log('GameScene: Shutdown - cleaning up resources');
    
    // Cleanup particle system (most important for memory)
    if (this.particleManager) {
      this.particleManager.cleanup();
    }
    
    // Cleanup combat system hitboxes
    if (this.combatSystem) {
      this.combatSystem.cleanup();
    }
    
    // Clear enemy manager
    if (this.enemyManager) {
      this.enemyManager.clear();
    }
    
    // Clear item manager
    if (this.itemManager) {
      this.itemManager.clear();
    }
    
    // Clear platforms and hazards
    if (this.platforms) {
      this.platforms.clear(true, true);
    }
    if (this.hazards) {
      this.hazards.clear(true, true);
    }
    
    // Clear exit zone
    if (this.exitZone) {
      this.exitZone.destroy();
    }
    if (this.exitIndicator) {
      this.exitIndicator.destroy();
    }
    
    // Reset game state
    this.isPaused = false;
    this.isGameOver = false;
  }

  /**
   * Handle scene destroy - full cleanup
   * Called when scene is completely removed
   */
  onDestroy() {
    console.log('GameScene: Destroy - full cleanup');
    
    // Destroy particle manager
    if (this.particleManager) {
      this.particleManager.destroy();
      this.particleManager = null;
    }
    
    // Destroy combat system
    if (this.combatSystem) {
      this.combatSystem.cleanup();
      this.combatSystem = null;
    }
    
    // Destroy enemy manager
    if (this.enemyManager) {
      this.enemyManager.clear();
      this.enemyManager = null;
    }
    
    // Destroy item manager
    if (this.itemManager) {
      this.itemManager.clear();
      this.itemManager = null;
    }
    
    // Destroy HUD
    if (this.hud) {
      this.hud.destroy();
      this.hud = null;
    }
    
    // Clear references
    this.player = null;
    this.levelGenerator = null;
    this.platforms = null;
    this.hazards = null;
    this.exitZone = null;
    this.exitIndicator = null;
    this.aiAgent = null;
    this.stateEncoder = null;
    this.rewardFunction = null;
    this.lastState = null;
    this.lastAction = null;
  }

  generateLevel() {
    const levelData = this.levelGenerator.generate(this.currentLevel);
    
    // Create platforms group
    this.platforms = this.physics.add.staticGroup();
    
    // Add platforms from level data
    levelData.platforms.forEach(platform => {
      const p = this.platforms.create(platform.x, platform.y, 'platform');
      p.setDisplaySize(platform.width, platform.height);
      p.refreshBody();
    });
    
    // Add walls
    levelData.walls.forEach(wall => {
      const w = this.platforms.create(wall.x, wall.y, 'wall');
      w.setDisplaySize(wall.width, wall.height);
      w.refreshBody();
    });
    
    // Add hazards
    this.hazards = this.physics.add.staticGroup();
    levelData.hazards?.forEach(hazard => {
      const h = this.hazards.create(hazard.x, hazard.y, 'spike');
      h.setDisplaySize(hazard.width, hazard.height);
      h.refreshBody();
      h.setData('damage', hazard.damage || 20);
    });
    
    // Store exit position
    this.exitPosition = levelData.exitPosition;
  }

  createPlayer() {
    this.player = new Player(this, 100, 400);
    
    // Set up collisions
    this.physics.add.collider(this.player, this.platforms);
    
    // Hazard collision
    this.physics.add.overlap(this.player, this.hazards, this.onPlayerHitHazard, null, this);
  }

  createExitZone() {
    this.exitZone = this.add.zone(
      this.exitPosition.x,
      this.exitPosition.y,
      60,
      80
    );
    this.physics.add.existing(this.exitZone, true);
    
    // Visual indicator
    this.exitIndicator = this.add.sprite(
      this.exitPosition.x,
      this.exitPosition.y,
      'exit_portal'
    );
    this.exitIndicator.play('exit_portal_anim');
    
    // Check overlap with player
    this.physics.add.overlap(this.player, this.exitZone, this.onReachExit, null, this);
  }

  setupInput() {
    // Keyboard input
    this.keys = {
      left: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.LEFT),
      right: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.RIGHT),
      up: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.UP),
      space: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE),
      attack: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.X),
      ability: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.Z),
      pause: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.P),
      toggleAI: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.M),
      reset: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.R)
    };
    
    // WASD alternative
    this.wasd = {
      left: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.A),
      right: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.D),
      up: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.W)
    };
    
    // Pause toggle
    this.keys.pause.on('down', () => this.togglePause());
    
    // AI mode toggle
    this.keys.toggleAI.on('down', () => this.toggleAIMode());
    
    // Reset on death
    this.keys.reset.on('down', () => {
      if (this.isGameOver) this.restartGame();
    });
  }

  togglePause() {
    this.isPaused = !this.isPaused;
    
    if (this.isPaused) {
      this.physics.pause();
      this.hud.showPauseMenu();
    } else {
      this.physics.resume();
      this.hud.hidePauseMenu();
    }
  }

  toggleAIMode() {
    if (this.gameMode === GameConfig.modes.MANUAL) {
      this.gameMode = GameConfig.modes.AI_PLAY;
      this.initializeAI();
    } else {
      this.gameMode = GameConfig.modes.MANUAL;
    }
    this.hud.updateModeIndicator(this.gameMode);
  }

  initializeAI() {
    this.aiAgent = new DQNAgent(GameConfig.ai);
    this.stateEncoder = new StateEncoder();
    this.rewardFunction = new RewardFunction();
    
    // Try to load saved model
    this.aiAgent.load().then(() => {
      console.log('AI model loaded');
    }).catch(() => {
      console.log('No saved AI model found, starting fresh');
    });
  }

  /**
   * Initialize TrainingManager for AI training mode
   */
  async initializeTrainingManager() {
    // Get or create TrainingManager instance
    const { getTrainingManager } = await import('../../ai/TrainingManager');
    this.trainingManager = getTrainingManager();
    
    // Initialize if not already done
    if (!this.trainingManager.agent) {
      await this.trainingManager.initialize();
    }
    
    // Connect to this game scene
    this.trainingManager.connectToGameScene(this);
    
    // Start training
    await this.trainingManager.startTraining(this);
    
    console.log('TrainingManager initialized and connected to GameScene');
  }

  /**
   * Apply AI action from external source (TrainingManager)
   */
  applyAIAction(actionObj) {
    // Reset velocity first
    this.player.setVelocityX(0);
    
    // Apply actions
    if (actionObj.moveLeft) {
      this.player.moveLeft();
    }
    if (actionObj.moveRight) {
      this.player.moveRight();
    }
    if (actionObj.jump) {
      this.player.jump();
    }
    if (actionObj.attack) {
      this.player.attack();
    }
    if (actionObj.useAbility) {
      this.player.useAbility();
    }
  }

  /**
   * Register callback for episode end events
   */
  onEpisodeEnd(callback) {
    this._onEpisodeEndCallback = callback;
  }

  /**
   * Register callback for step complete events
   */
  onStepComplete(callback) {
    this._onStepCompleteCallback = callback;
  }

  /**
   * Reset episode state for training
   */
  resetEpisode() {
    // Reset player
    if (this.player) {
      this.player.setPosition(100, 400);
      this.player.body.setVelocity(0, 0);
      this.player.hp = GameConfig.player.maxHP;
      this.player.energy = GameConfig.player.maxEnergy;
      this.player.isInvulnerable = false;
    }
    
    // Reset score for this episode
    this.episodeScore = 0;
    this.episodeStartTime = Date.now();
    
    // Clear and respawn enemies
    if (this.enemyManager) {
      this.enemyManager.clear();
      this.enemyManager.spawnEnemies(this.currentLevel);
    }
    
    // Clear items
    if (this.itemManager) {
      this.itemManager.clear();
    }
    
    // Clear particles
    if (this.particleManager) {
      this.particleManager.cleanup();
    }
    
    // Reset game over state
    this.isGameOver = false;
    this.physics.resume();
  }

  /**
   * Check if episode is done
   */
  isEpisodeDone() {
    return this.isGameOver || this.player.hp <= 0;
  }

  /**
   * Get episode statistics
   */
  getEpisodeStats() {
    return {
      score: this.score,
      level: this.currentLevel,
      playerHP: this.player ? this.player.hp : 0,
      enemiesAlive: this.enemyManager ? this.enemyManager.getActiveCount() : 0,
      episodeDuration: Date.now() - this.episodeStartTime
    };
  }

  /**
   * Disable rendering for headless training
   */
  disableRendering() {
    // Skip all visual updates
    this.skipRendering = true;
    if (this.cameras && this.cameras.main) {
      this.cameras.main.setVisible(false);
    }
  }

  /**
   * Enable fast mode (reduced rendering)
   */
  enableFastMode() {
    this.skipRendering = false;
    this.fastMode = true;
    if (this.cameras && this.cameras.main) {
      this.cameras.main.setVisible(true);
    }
  }

  /**
   * Enable full rendering
   */
  enableFullRendering() {
    this.skipRendering = false;
    this.fastMode = false;
    if (this.cameras && this.cameras.main) {
      this.cameras.main.setVisible(true);
    }
  }

  updateAI() {
    if (!this.aiAgent) return;
    
    const aiStartTime = performance.now();
    
    // Encode current state
    const state = this.stateEncoder.encode(this);
    
    // Select action
    const action = this.aiAgent.selectAction(state);
    
    // Execute action
    this.executeAIAction(action);
    
    // Calculate reward with action information
    const reward = this.rewardFunction.calculate(this, this.getAIActionObject(action));
    
    // Store experience if we have a previous state
    if (this.lastState !== null && this.lastAction !== null) {
      this.aiAgent.remember(this.lastState, this.lastAction, reward, state, false);
      
      // Train if we have enough experiences
      if (this.aiAgent.memory.length > GameConfig.ai.batchSize) {
        this.aiAgent.train();
      }
    }
    
    // Update last state and action
    this.lastState = state;
    this.lastAction = action;
    
    // Update HUD with AI stats
    if (this.hud) {
      this.hud.updateAIStats(this.aiAgent.getStats());
    }
    
    // Track AI performance
    this.performanceMetrics.aiUpdateTime = performance.now() - aiStartTime;
    
    // Warn if AI inference is taking too long
    if (this.performanceMetrics.aiUpdateTime > 16) {
      console.warn(`AI inference taking ${this.performanceMetrics.aiUpdateTime.toFixed(2)}ms`);
    }
  }
  
  /**
   * Convert AI action index to action object for reward function
   */
  getAIActionObject(actionIndex) {
    return {
      moveLeft: actionIndex === GameConfig.actions.MOVE_LEFT,
      moveRight: actionIndex === GameConfig.actions.MOVE_RIGHT,
      jump: actionIndex === GameConfig.actions.JUMP,
      attack: actionIndex === GameConfig.actions.ATTACK,
      useAbility: actionIndex === GameConfig.actions.USE_ABILITY
    };
  }

  executeAIAction(action) {
    // Reset all inputs
    this.player.setVelocityX(0);
    
    // Apply action
    switch (action) {
      case GameConfig.actions.MOVE_LEFT:
        this.player.moveLeft();
        break;
      case GameConfig.actions.MOVE_RIGHT:
        this.player.moveRight();
        break;
      case GameConfig.actions.JUMP:
        this.player.jump();
        break;
      case GameConfig.actions.ATTACK:
        this.player.attack();
        break;
      case GameConfig.actions.USE_ABILITY:
        this.player.useAbility();
        break;
    }
  }

  processManualInput() {
    if (this.gameMode !== GameConfig.modes.MANUAL) return;
    
    // Movement
    if (this.keys.left.isDown || this.wasd.left.isDown) {
      this.player.moveLeft();
    } else if (this.keys.right.isDown || this.wasd.right.isDown) {
      this.player.moveRight();
    } else {
      this.player.setVelocityX(0);
    }
    
    // Jump
    if (Phaser.Input.Keyboard.JustDown(this.keys.space) || 
        Phaser.Input.Keyboard.JustDown(this.keys.up) ||
        Phaser.Input.Keyboard.JustDown(this.wasd.up)) {
      this.player.jump();
    }
    
    // Attack
    if (Phaser.Input.Keyboard.JustDown(this.keys.attack)) {
      this.player.attack();
    }
    
    // Ability
    if (Phaser.Input.Keyboard.JustDown(this.keys.ability)) {
      this.player.useAbility();
    }
  }

  onPlayerHitHazard(player, hazard) {
    if (player.isInvulnerable) return;
    
    const damage = hazard.getData('damage') || 20;
    player.takeDamage(damage);
    
    if (this.gameMode !== GameConfig.modes.MANUAL && this.rewardFunction) {
      this.rewardFunction.addImmediateReward(GameConfig.rewards.damageTaken);
    }
  }

  onReachExit() {
    // Level complete
    this.score += GameConfig.rewards.levelComplete;
    
    if (this.gameMode !== GameConfig.modes.MANUAL && this.rewardFunction) {
      this.rewardFunction.addImmediateReward(GameConfig.rewards.levelComplete);
      // Get episode stats for logging
      const episodeStats = this.rewardFunction.endEpisode();
      console.log('Episode complete:', episodeStats);
    }
    
    this.showLevelComplete();
  }

  checkLevelComplete() {
    // Check if all enemies are defeated (optional bonus)
    if (this.enemyManager.getActiveCount() === 0) {
      // Bonus for clearing level
    }
  }

  showLevelComplete() {
    this.physics.pause();
    
    // Show level complete overlay
    const overlay = this.add.rectangle(
      GameConfig.width / 2,
      GameConfig.height / 2,
      GameConfig.width,
      GameConfig.height,
      0x000000,
      0.7
    ).setScrollFactor(0);
    
    const text = this.add.text(
      GameConfig.width / 2,
      GameConfig.height / 2 - 50,
      `LEVEL ${this.currentLevel} COMPLETE!`,
      {
        fontSize: '36px',
        fontFamily: 'monospace',
        color: '#4ecdc4'
      }
    ).setOrigin(0.5).setScrollFactor(0);
    
    const scoreText = this.add.text(
      GameConfig.width / 2,
      GameConfig.height / 2 + 20,
      `Score: ${this.score}`,
      {
        fontSize: '24px',
        fontFamily: 'monospace',
        color: '#fff'
      }
    ).setOrigin(0.5).setScrollFactor(0);
    
    // Auto-continue after delay
    this.time.delayedCall(2000, () => {
      this.nextLevel();
    });
  }

  nextLevel() {
    this.currentLevel++;
    
    // Cleanup particles from previous level
    if (this.particleManager) {
      this.particleManager.cleanup();
    }
    
    // Cleanup combat hitboxes
    if (this.combatSystem) {
      this.combatSystem.cleanup();
    }
    
    // Clear existing level
    this.platforms.clear(true, true);
    this.hazards.clear(true, true);
    this.enemyManager.clear();
    this.itemManager.clear();
    
    // Generate new level
    this.generateLevel();
    
    // Reset player position
    this.player.setPosition(100, 400);
    this.player.body.setVelocity(0, 0);
    
    // Spawn enemies
    this.enemyManager.spawnEnemies(this.currentLevel);
    
    // Create new exit zone
    this.createExitZone();
    
    // Resume physics
    this.physics.resume();
    
    // Update HUD
    this.hud.updateLevel(this.currentLevel);
  }

  gameOver() {
    this.isGameOver = true;
    this.physics.pause();
    
    // Save AI stats if in AI mode
    if (this.gameMode !== GameConfig.modes.MANUAL && this.aiAgent) {
      this.aiAgent.save();
    }
    
    // Show game over screen
    this.hud.showGameOver(this.score, this.currentLevel);
  }

  restartGame() {
    // Reset everything
    this.score = 0;
    this.currentLevel = 1;
    this.isGameOver = false;
    
    // Restart scene
    this.scene.restart({ mode: this.gameMode });
  }

  getGameState() {
    return {
      player: {
        x: this.player.x,
        y: this.player.y,
        hp: this.player.hp,
        energy: this.player.energy,
        velocity: { x: this.player.body.velocity.x, y: this.player.body.velocity.y },
        grounded: this.player.body.touching.down,
        attacking: this.player.isAttacking
      },
      enemies: this.enemyManager.getEnemyData(),
      items: this.itemManager.getItemData(),
      level: {
        width: GameConfig.width,
        height: GameConfig.height,
        exitPosition: this.exitPosition
      },
      score: this.score,
      currentLevel: this.currentLevel
    };
  }
}
