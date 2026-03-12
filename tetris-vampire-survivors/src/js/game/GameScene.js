/**
 * GameScene
 * Main Phaser scene that orchestrates all game systems
 */

import Phaser from 'phaser';
import { CONFIG } from '../config.js';
import { TetrisBoard } from './TetrisBoard.js';
import { EnemyManager } from './EnemyManager.js';
import { UpgradeSystem } from './UpgradeSystem.js';
import { AIAgent } from '../ai/AIAgent.js';
import { StateEncoder } from '../ai/StateEncoder.js';
import { RewardCalculator } from '../ai/RewardCalculator.js';

export class GameScene extends Phaser.Scene {
  constructor() {
    super({ key: 'GameScene' });
    
    // Game systems
    this.tetrisBoard = null;
    this.enemyManager = null;
    this.upgradeSystem = null;
    this.aiAgent = null;
    this.stateEncoder = null;
    this.rewardCalculator = null;
    
    // Game state
    this.mode = 'play';
    this.gameSpeed = 1;
    this.isRunning = false;
    this.score = 0;
    this.wave = 1;
    this.linesCleared = 0;
    this.combo = 0;
    this.lastLineClearTime = 0;
    
    // Player state
    this.playerHealth = CONFIG.PLAYER_STARTING_HEALTH;
    this.playerMaxHealth = CONFIG.PLAYER_MAX_HEALTH;
    this.playerXP = 0;
    this.playerLevel = 1;
    this.xpToNextLevel = CONFIG.BASE_XP_PER_LEVEL;
    
    // Visual elements
    this.gridGraphics = null;
    this.pieceGraphics = null;
    this.enemyGraphics = null;
    this.uiGraphics = null;
    this.projectiles = [];
    this.xpOrbs = [];
    this.particles = [];
    
    // Timing
    this.lastAIActionTime = 0;
    this.lastEnemySpawnTime = 0;
    this.lastWaveTime = 0;
    this.gameStartTime = 0;
    this.episodeStartTime = 0;
    
    // AI Training stats
    this.episodeCount = 0;
    this.episodeScores = [];
    this.bestScore = 0;
    this.totalReward = 0;
  }
  
  init(data) {
    this.mode = data?.mode || 'play';
    this.gameSpeed = data?.speed || 1;
  }
  
  create() {
    // Initialize graphics
    this.gridGraphics = this.add.graphics();
    this.pieceGraphics = this.add.graphics();
    this.enemyGraphics = this.add.graphics();
    this.uiGraphics = this.add.graphics();
    this.projectileGraphics = this.add.graphics();
    this.particleGraphics = this.add.graphics();
    
    // Initialize game systems
    this.tetrisBoard = new TetrisBoard(this);
    this.enemyManager = new EnemyManager(this);
    this.upgradeSystem = new UpgradeSystem(this);
    this.stateEncoder = new StateEncoder();
    this.rewardCalculator = new RewardCalculator(this);
    
    // Initialize AI if needed
    if (this.mode === 'train' || this.mode === 'watch') {
      this.aiAgent = new AIAgent(this);
      this.aiAgent.init();
    }
    
    // Setup keyboard input for human play
    this.setupInput();
    
    // Start the game
    this.startGame(this.mode, this.gameSpeed);
  }
  
  setupInput() {
    // Keyboard controls
    this.cursors = this.input.keyboard.createCursorKeys();
    this.keys = {
      left: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.LEFT),
      right: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.RIGHT),
      down: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.DOWN),
      up: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.UP),
      space: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE),
      z: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.Z),
      x: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.X),
      c: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.C),
      esc: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ESC)
    };
    
    // Key press handlers
    this.input.keyboard.on('keydown-LEFT', () => {
      if (this.mode === 'play') this.tetrisBoard.movePiece(-1, 0);
    });
    this.input.keyboard.on('keydown-RIGHT', () => {
      if (this.mode === 'play') this.tetrisBoard.movePiece(1, 0);
    });
    this.input.keyboard.on('keydown-DOWN', () => {
      if (this.mode === 'play') this.tetrisBoard.softDrop();
    });
    this.input.keyboard.on('keydown-UP', () => {
      if (this.mode === 'play') this.tetrisBoard.rotatePiece(1);
    });
    this.input.keyboard.on('keydown-SPACE', () => {
      if (this.mode === 'play') this.tetrisBoard.hardDrop();
    });
    this.input.keyboard.on('keydown-Z', () => {
      if (this.mode === 'play') this.tetrisBoard.rotatePiece(-1);
    });
    this.input.keyboard.on('keydown-C', () => {
      if (this.mode === 'play') this.tetrisBoard.holdPiece();
    });
  }
  
  startGame(mode, speed) {
    this.mode = mode;
    this.gameSpeed = speed;
    this.isRunning = true;
    this.gameStartTime = this.time.now;
    this.episodeStartTime = this.time.now;
    
    // Reset game state
    this.resetGame();
    
    // Update UI mode display
    document.getElementById('ai-mode').textContent = mode.toUpperCase();
    
    // Enable/disable AI based on mode
    if (mode === 'train' || mode === 'watch') {
      if (!this.aiAgent) {
        this.aiAgent = new AIAgent(this);
        this.aiAgent.init();
      }
    }
  }
  
  resetGame() {
    this.score = 0;
    this.wave = 1;
    this.linesCleared = 0;
    this.combo = 0;
    this.playerHealth = CONFIG.PLAYER_STARTING_HEALTH;
    this.playerMaxHealth = CONFIG.PLAYER_MAX_HEALTH;
    this.playerXP = 0;
    this.playerLevel = 1;
    this.xpToNextLevel = CONFIG.BASE_XP_PER_LEVEL;
    this.totalReward = 0;
    
    // Reset systems
    this.tetrisBoard.reset();
    this.enemyManager.reset();
    this.upgradeSystem.reset();
    this.projectiles = [];
    this.xpOrbs = [];
    this.particles = [];
  }
  
  setGameSpeed(speed) {
    this.gameSpeed = speed;
  }
  
  update(time, delta) {
    if (!this.isRunning) return;
    
    // Apply game speed multiplier
    const adjustedDelta = delta * this.gameSpeed;
    
    // AI decision making
    if (this.mode === 'train' || this.mode === 'watch') {
      this.updateAI(time, adjustedDelta);
    }
    
    // Update game systems
    this.tetrisBoard.update(adjustedDelta);
    this.enemyManager.update(adjustedDelta);
    
    // Update projectiles and particles
    this.updateProjectiles(adjustedDelta);
    this.updateXPOrbs(adjustedDelta);
    this.updateParticles(adjustedDelta);
    
    // Check combo timeout
    if (time - this.lastLineClearTime > 2000) {
      this.combo = 0;
    }
    
    // Spawn enemies
    this.updateEnemySpawning(time, adjustedDelta);
    
    // Check game over
    this.checkGameOver();
    
    // Render everything
    this.render();
    
    // Update UI
    this.updateUI();
  }
  
  updateAI(time, delta) {
    if (!this.aiAgent) return;
    
    // Check if it's time for AI to make a decision
    if (time - this.lastAIActionTime >= CONFIG.AI.DECISION_INTERVAL_MS) {
      this.lastAIActionTime = time;
      
      // Get current state
      const state = this.stateEncoder.encode(this);
      
      // Get AI action
      const action = this.aiAgent.selectAction(state);
      
      // Execute action
      this.executeAIAction(action);
      
      // Calculate reward
      const reward = this.rewardCalculator.calculate();
      this.totalReward += reward;
      
      // Get next state for training
      const nextState = this.stateEncoder.encode(this);
      const done = this.playerHealth <= 0;
      
      // Train if in training mode
      if (this.mode === 'train') {
        this.aiAgent.remember(state, action, reward, nextState, done);
        this.aiAgent.train();
      }
    }
  }
  
  executeAIAction(action) {
    const actionName = CONFIG.AI.ACTIONS[action];
    
    switch (actionName) {
      case 'MOVE_LEFT':
        this.tetrisBoard.movePiece(-1, 0);
        break;
      case 'MOVE_RIGHT':
        this.tetrisBoard.movePiece(1, 0);
        break;
      case 'ROTATE_CW':
        this.tetrisBoard.rotatePiece(1);
        break;
      case 'ROTATE_CCW':
        this.tetrisBoard.rotatePiece(-1);
        break;
      case 'SOFT_DROP':
        this.tetrisBoard.softDrop();
        break;
      case 'HARD_DROP':
        this.tetrisBoard.hardDrop();
        break;
      case 'HOLD':
        this.tetrisBoard.holdPiece();
        break;
      case 'NONE':
      default:
        // Do nothing
        break;
    }
    
    // Update UI with last action
    document.getElementById('last-action').textContent = actionName;
  }
  
  updateEnemySpawning(time, delta) {
    // Check for wave completion
    if (time - this.lastWaveTime >= CONFIG.WAVE_DURATION_MS) {
      this.lastWaveTime = time;
      this.wave++;
      
      // Spawn boss every BOSS_INTERVAL waves
      if (this.wave % CONFIG.BOSS_INTERVAL === 0) {
        this.enemyManager.spawnBoss(this.wave);
      }
    }
    
    // Spawn enemies at intervals
    if (time - this.lastEnemySpawnTime >= CONFIG.ENEMY_SPAWN_INTERVAL_MS / this.gameSpeed) {
      this.lastEnemySpawnTime = time;
      
      const enemiesToSpawn = CONFIG.BASE_ENEMIES_PER_WAVE + 
        (this.wave - 1) * CONFIG.ENEMIES_PER_WAVE_INCREASE;
      
      if (this.enemyManager.getActiveEnemyCount() < CONFIG.MAX_ENEMIES) {
        this.enemyManager.spawnEnemy(this.wave);
      }
    }
  }
  
  updateProjectiles(delta) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const proj = this.projectiles[i];
      proj.x += proj.vx * delta / 1000;
      proj.y += proj.vy * delta / 1000;
      proj.life -= delta;
      
      // Check collision with enemies
      const hitEnemies = this.enemyManager.getEnemiesAt(proj.x, proj.y, proj.radius || 20);
      hitEnemies.forEach(enemy => {
        enemy.takeDamage(proj.damage);
        if (!proj.piercing) {
          proj.life = 0;
        }
      });
      
      // Remove expired projectiles
      if (proj.life <= 0 || proj.x < 0 || proj.x > CONFIG.CANVAS_WIDTH || 
          proj.y < 0 || proj.y > CONFIG.CANVAS_HEIGHT) {
        this.projectiles.splice(i, 1);
      }
    }
  }
  
  updateXPOrbs(delta) {
    const playerX = CONFIG.GRID_OFFSET_X + (CONFIG.GRID_WIDTH * CONFIG.CELL_SIZE) / 2;
    const playerY = CONFIG.GRID_OFFSET_Y + (CONFIG.GRID_HEIGHT * CONFIG.CELL_SIZE) / 2;
    
    for (let i = this.xpOrbs.length - 1; i >= 0; i--) {
      const orb = this.xpOrbs[i];
      
      // Move towards player
      const dx = playerX - orb.x;
      const dy = playerY - orb.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      
      if (dist < 50) {
        // Collect orb
        this.addXP(orb.value);
        this.xpOrbs.splice(i, 1);
      } else {
        // Move towards player
        orb.x += (dx / dist) * 100 * delta / 1000;
        orb.y += (dy / dist) * 100 * delta / 1000;
      }
    }
  }
  
  updateParticles(delta) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * delta / 1000;
      p.y += p.vy * delta / 1000;
      p.life -= delta;
      p.alpha = p.life / p.maxLife;
      
      if (p.life <= 0) {
        this.particles.splice(i, 1);
      }
    }
  }
  
  addXP(amount) {
    const actualAmount = amount * (1 + this.upgradeSystem.getBonus('xpMultiplier'));
    this.playerXP += actualAmount;
    
    // Check for level up
    while (this.playerXP >= this.xpToNextLevel) {
      this.playerXP -= this.xpToNextLevel;
      this.levelUp();
    }
  }
  
  levelUp() {
    this.playerLevel++;
    this.xpToNextLevel = Math.floor(CONFIG.BASE_XP_PER_LEVEL * 
      Math.pow(CONFIG.XP_GROWTH_RATE, this.playerLevel - 1));
    
    // Show upgrade selection
    if (this.mode === 'play') {
      this.upgradeSystem.showUpgradeChoices();
    } else {
      // AI picks random upgrade in train/watch mode
      const upgrades = this.upgradeSystem.getRandomUpgrades();
      if (upgrades.length > 0) {
        this.upgradeSystem.selectUpgrade(upgrades[0]);
      }
    }
  }
  
  takeDamage(amount) {
    const actualDamage = amount * (1 - this.upgradeSystem.getBonus('damageReduction'));
    this.playerHealth = Math.max(0, this.playerHealth - actualDamage);
    
    // Spawn damage particles
    this.spawnDamageParticles();
  }
  
  heal(amount) {
    this.playerHealth = Math.min(this.playerMaxHealth, this.playerHealth + amount);
  }
  
  addScore(points) {
    this.score += points;
  }
  
  onLineClear(count) {
    this.linesCleared += count;
    this.combo++;
    this.lastLineClearTime = this.time.now;
    
    // Calculate score
    let baseScore = 0;
    switch (count) {
      case 1: baseScore = CONFIG.SCORE_SINGLE; break;
      case 2: baseScore = CONFIG.SCORE_DOUBLE; break;
      case 3: baseScore = CONFIG.SCORE_TRIPLE; break;
      case 4: baseScore = CONFIG.SCORE_TETRIS; break;
    }
    
    const comboBonus = 1 + (this.combo - 1) * CONFIG.SCORE_COMBO_MULTIPLIER;
    const totalScore = Math.floor(baseScore * comboBonus);
    this.addScore(totalScore);
    
    // Deal damage to enemies based on lines cleared
    const damage = count * CONFIG.LINE_CLEAR_DAMAGE * 
      (1 + this.upgradeSystem.getBonus('lineDamageMultiplier'));
    this.dealLineDamage(damage);
  }
  
  dealLineDamage(damage) {
    const centerX = CONFIG.GRID_OFFSET_X + (CONFIG.GRID_WIDTH * CONFIG.CELL_SIZE) / 2;
    const centerY = CONFIG.GRID_OFFSET_Y + (CONFIG.GRID_HEIGHT * CONFIG.CELL_SIZE) / 2;
    
    // Create explosion effect
    this.createExplosion(centerX, centerY, CONFIG.LINE_CLEAR_RADIUS);
    
    // Damage enemies in radius
    const enemies = this.enemyManager.getEnemiesInRadius(
      centerX, centerY, CONFIG.LINE_CLEAR_RADIUS
    );
    enemies.forEach(enemy => {
      enemy.takeDamage(damage);
    });
  }
  
  createExplosion(x, y, radius) {
    // Add visual particles
    for (let i = 0; i < 20; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 50 + Math.random() * 100;
      this.particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 500 + Math.random() * 500,
        maxLife: 1000,
        color: 0xff6600,
        size: 3 + Math.random() * 5,
        alpha: 1
      });
    }
  }
  
  spawnDamageParticles() {
    const x = CONFIG.GRID_OFFSET_X + (CONFIG.GRID_WIDTH * CONFIG.CELL_SIZE) / 2;
    const y = CONFIG.GRID_OFFSET_Y + (CONFIG.GRID_HEIGHT * CONFIG.CELL_SIZE) / 2;
    
    for (let i = 0; i < 10; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 30 + Math.random() * 50;
      this.particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 300 + Math.random() * 300,
        maxLife: 600,
        color: 0xff0000,
        size: 2 + Math.random() * 3,
        alpha: 1
      });
    }
  }
  
  spawnXPOrb(x, y, value) {
    this.xpOrbs.push({ x, y, value });
  }
  
  fireProjectile(x, y, vx, vy, damage, type) {
    this.projectiles.push({
      x, y, vx, vy, damage, type,
      life: 3000,
      radius: 15,
      piercing: this.upgradeSystem.getBonus('piercing')
    });
  }
  
  checkGameOver() {
    if (this.playerHealth <= 0 || this.tetrisBoard.isGameOver()) {
      this.endEpisode();
    }
  }
  
  endEpisode() {
    this.isRunning = false;
    this.episodeCount++;
    this.episodeScores.push(this.score);
    
    if (this.score > this.bestScore) {
      this.bestScore = this.score;
    }
    
    // Calculate average score
    const recentScores = this.episodeScores.slice(-100);
    const avgScore = recentScores.reduce((a, b) => a + b, 0) / recentScores.length;
    
    // Update AI statistics
    if (this.aiAgent) {
      this.aiAgent.endEpisode(this.totalReward);
    }
    
    // Auto-restart in training mode
    if (this.mode === 'train') {
      this.time.delayedCall(100, () => {
        this.resetGame();
        this.isRunning = true;
        this.episodeStartTime = this.time.now;
      });
    }
  }
  
  render() {
    // Clear graphics
    this.gridGraphics.clear();
    this.pieceGraphics.clear();
    this.enemyGraphics.clear();
    this.projectileGraphics.clear();
    this.particleGraphics.clear();
    
    // Render tetris board
    this.tetrisBoard.render(this.gridGraphics, this.pieceGraphics);
    
    // Render enemies
    this.enemyManager.render(this.enemyGraphics);
    
    // Render projectiles
    this.projectileGraphics.fillStyle(0xffff00, 1);
    this.projectiles.forEach(proj => {
      this.projectileGraphics.fillCircle(proj.x, proj.y, proj.radius || 10);
    });
    
    // Render XP orbs
    this.projectileGraphics.fillStyle(0x00ff00, 1);
    this.xpOrbs.forEach(orb => {
      this.projectileGraphics.fillCircle(orb.x, orb.y, 8);
    });
    
    // Render particles
    this.particles.forEach(p => {
      this.particleGraphics.fillStyle(p.color, p.alpha);
      this.particleGraphics.fillCircle(p.x, p.y, p.size);
    });
  }
  
  updateUI() {
    // Calculate average score
    const recentScores = this.episodeScores.slice(-100);
    const avgScore = recentScores.length > 0 
      ? recentScores.reduce((a, b) => a + b, 0) / recentScores.length 
      : 0;
    
    // Get loss from AI agent
    const loss = this.aiAgent ? this.aiAgent.getLastLoss() : null;
    
    // Update main UI
    if (window.tetrisVampireGame) {
      window.tetrisVampireGame.updateUI({
        score: this.score,
        wave: this.wave,
        level: this.playerLevel,
        lines: this.linesCleared,
        episode: this.episodeCount,
        epsilon: this.aiAgent ? this.aiAgent.getEpsilon() : 0,
        avgScore: avgScore,
        bestScore: this.bestScore,
        loss: loss
      });
    }
  }
  
  getState() {
    return {
      grid: this.tetrisBoard.getGrid(),
      currentPiece: this.tetrisBoard.getCurrentPiece(),
      nextPiece: this.tetrisBoard.getNextPiece(),
      holdPiece: this.tetrisBoard.getHoldPiece(),
      enemies: this.enemyManager.getEnemies(),
      playerHealth: this.playerHealth,
      playerMaxHealth: this.playerMaxHealth,
      playerXP: this.playerXP,
      playerLevel: this.playerLevel,
      score: this.score,
      wave: this.wave,
      linesCleared: this.linesCleared,
      combo: this.combo
    };
  }
}
