import Phaser from 'phaser';
import { GAME_WIDTH, GAME_HEIGHT, PLAYER_SPEED, PLAYER_JUMP_VELOCITY, BUBBLE_SPEED, BUBBLE_LIFETIME, INVINCIBILITY_TIME, POINTS, STARTING_LIVES } from '../constants.js';
import { AIController } from '../ai/AIController.js';

/**
 * PlayScene - Main gameplay scene
 */
export class PlayScene extends Phaser.Scene {
  constructor() {
    super({ key: 'PlayScene' });
  }

  init(data) {
    this.aiMode = data.aiMode || false;
    this.trainingMode = data.trainingMode || false;
    this.score = 0;
    this.lives = STARTING_LIVES;
    this.level = 1;
    this.isPaused = false;
    this.invincible = false;
    this.enemiesDefeatedThisFrame = 0;
    this.itemsCollectedThisFrame = 0;
  }

  create() {
    // Background
    this.cameras.main.setBackgroundColor('#0f380f');
    
    // Create level
    this.createLevel();
    
    // Create player
    this.createPlayer();
    
    // Create enemies
    this.createEnemies();
    
    // Create items
    this.createItems();
    
    // Create hazards
    this.createHazards();
    
    // Create UI
    this.createUI();
    
    // Setup collisions
    this.setupCollisions();
    
    // Input
    this.setupInput();
    
    // AI Controller
    this.aiController = new AIController(this);
    if (this.aiMode || this.trainingMode) {
      this.aiController.init(true);
      this.aiController.enable(this.trainingMode);
    }
    
    // Bubble group
    this.bubbles = this.add.group();
    this.trappedEnemies = this.add.group();
    
    // Player state
    this.player.bubbleCooldown = 0;
    this.player.onVine = false;
    
    // Episode tracking
    this.episodeTimer = 0;
    this.maxEpisodeTime = 30000; // 30 seconds per episode in training mode
  }

  createLevel() {
    // Create walls (Bubble Bobble style enclosed arena)
    this.walls = this.physics.add.staticGroup();
    
    // Left wall
    this.walls.create(8, GAME_HEIGHT / 2, 'wall').setScale(1, 1).refreshBody();
    // Right wall
    this.walls.create(GAME_WIDTH - 8, GAME_HEIGHT / 2, 'wall').setScale(1, 1).refreshBody();
    // Floor
    this.walls.create(GAME_WIDTH / 2, GAME_HEIGHT - 8, 'platform').setScale(13, 1).refreshBody();
    // Ceiling
    this.walls.create(GAME_WIDTH / 2, 8, 'platform').setScale(13, 1).refreshBody();

    // Create platforms (Pitfall style with multiple levels)
    this.platforms = this.physics.add.staticGroup();
    
    // Platform layout - multiple levels
    const platformPositions = [
      { x: 150, y: 480 },
      { x: 400, y: 480 },
      { x: 650, y: 480 },
      { x: 100, y: 380 },
      { x: 350, y: 380 },
      { x: 600, y: 380 },
      { x: 200, y: 280 },
      { x: 500, y: 280 },
      { x: 150, y: 180 },
      { x: 400, y: 180 },
      { x: 650, y: 180 }
    ];

    platformPositions.forEach(pos => {
      this.platforms.create(pos.x, pos.y, 'platform').setScale(2, 1).refreshBody();
    });

    // Create vines
    this.vines = this.physics.add.staticGroup();
    
    const vinePositions = [
      { x: 250, y: 200 },
      { x: 550, y: 150 },
      { x: 700, y: 300 }
    ];

    vinePositions.forEach(pos => {
      const vine = this.vines.create(pos.x, pos.y, 'vine');
      vine.vineTop = pos.y;
      vine.vineBottom = pos.y + 100;
    });
  }

  createPlayer() {
    this.player = this.physics.add.sprite(100, 400, 'player');
    this.player.setCollideWorldBounds(false);
    this.player.setBounce(0.1);
    this.player.body.setSize(12, 14);
  }

  createEnemies() {
    this.enemies = this.physics.add.group();
    
    // Create different enemy types
    const enemyConfigs = [
      { type: 'scorpion', x: 300, y: 350, speed: 80 },
      { type: 'scorpion', x: 500, y: 450, speed: 80 },
      { type: 'croc', x: 600, y: 250, speed: 50 },
      { type: 'ghost', x: 400, y: 150, speed: 120 }
    ];

    enemyConfigs.forEach(config => {
      const enemy = this.enemies.create(config.x, config.y, config.type);
      enemy.enemyType = config.type;
      enemy.speed = config.speed;
      enemy.direction = 1;
      enemy.isTrapped = false;
      enemy.patrolStart = config.x - 100;
      enemy.patrolEnd = config.x + 100;
      enemy.body.setBounce(0);
      enemy.body.setCollideWorldBounds(true);
    });
  }

  createItems() {
    this.items = this.physics.add.group();
    
    // Create collectible items
    const itemPositions = [
      { type: 'treasure', x: 150, y: 450, points: POINTS.TREASURE },
      { type: 'treasure', x: 400, y: 450, points: POINTS.TREASURE },
      { type: 'diamond', x: 200, y: 250, points: POINTS.DIAMOND },
      { type: 'food', x: 500, y: 350, points: POINTS.FOOD },
      { type: 'powerup', x: 650, y: 150, points: POINTS.POWERUP }
    ];

    itemPositions.forEach(config => {
      const item = this.items.create(config.x, config.y, config.type);
      item.points = config.points;
      item.body.setAllowGravity(false);
    });
  }

  createHazards() {
    this.hazards = this.physics.add.staticGroup();
    
    // Spikes at bottom
    for (let x = 50; x < GAME_WIDTH - 50; x += 32) {
      const spike = this.hazards.create(x, GAME_HEIGHT - 25, 'spikes');
      spike.hazardType = 'spikes';
    }
  }

  createUI() {
    // Score
    this.scoreText = this.add.text(20, 20, 'SCORE: 0', {
      fontSize: '16px',
      color: '#9bbc0f',
      fontFamily: 'monospace'
    });

    // Lives
    this.livesText = this.add.text(20, 45, 'LIVES: ' + this.lives, {
      fontSize: '16px',
      color: '#9bbc0f',
      fontFamily: 'monospace'
    });

    // Level
    this.levelText = this.add.text(GAME_WIDTH - 100, 20, 'LEVEL: ' + this.level, {
      fontSize: '16px',
      color: '#9bbc0f',
      fontFamily: 'monospace'
    });

    // AI Stats (if AI mode)
    if (this.aiMode || this.trainingMode) {
      this.aiStatsText = this.add.text(GAME_WIDTH - 200, 45, '', {
        fontSize: '12px',
        color: '#4ecca3',
        fontFamily: 'monospace'
      });
    }

    // Pause text (hidden by default)
    this.pauseText = this.add.text(GAME_WIDTH / 2, GAME_HEIGHT / 2, 'PAUSED', {
      fontSize: '48px',
      color: '#4ecca3',
      fontFamily: 'monospace'
    }).setOrigin(0.5).setVisible(false);
  }

  setupCollisions() {
    // Player collisions
    this.physics.add.collider(this.player, this.platforms);
    this.physics.add.collider(this.player, this.walls);
    
    // Enemy collisions
    this.physics.add.collider(this.enemies, this.platforms);
    this.physics.add.collider(this.enemies, this.walls);
    
    // Player-enemy collision
    this.physics.add.overlap(this.player, this.enemies, this.playerHitEnemy, null, this);
    
    // Player-item collision
    this.physics.add.overlap(this.player, this.items, this.collectItem, null, this);
    
    // Player-hazard collision
    this.physics.add.overlap(this.player, this.hazards, this.playerHitHazard, null, this);
    
    // Player-vine overlap
    this.physics.add.overlap(this.player, this.vines, this.playerTouchVine, null, this);
  }

  setupInput() {
    this.cursors = this.input.keyboard.createCursorKeys();
    this.spaceKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
    this.zKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.Z);
    this.pKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.P);
    this.escKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ESC);
  }

  update(time, delta) {
    // Handle pause
    if (Phaser.Input.Keyboard.JustDown(this.pKey) || Phaser.Input.Keyboard.JustDown(this.escKey)) {
      this.togglePause();
    }

    if (this.isPaused) return;

    // Reset frame counters
    this.enemiesDefeatedThisFrame = 0;
    this.itemsCollectedThisFrame = 0;

    // Update cooldowns
    if (this.player.bubbleCooldown > 0) {
      this.player.bubbleCooldown -= delta;
    }

    // AI or Player control
    if (this.aiMode || this.trainingMode) {
      this.updateAI();
    } else {
      this.updatePlayerInput();
    }

    // Update enemies
    this.updateEnemies();

    // Update bubbles
    this.updateBubbles();

    // Update AI stats display
    if ((this.aiMode || this.trainingMode) && this.aiStatsText) {
      const stats = this.aiController.getStats();
      this.aiStatsText.setText(
        `AI: ${stats.episodeCount} eps | ` +
        `Explore: ${(stats.explorationRate * 100).toFixed(1)}% | ` +
        `Reward: ${stats.averageReward.toFixed(1)}`
      );
    }

    // Training mode episode timer
    if (this.trainingMode) {
      this.episodeTimer += delta;
      if (this.episodeTimer >= this.maxEpisodeTime) {
        this.endEpisode();
      }
    }

    // Check if player fell off screen
    if (this.player.y > GAME_HEIGHT + 50) {
      this.playerDeath('fell');
    }

    // Update UI
    this.scoreText.setText('SCORE: ' + this.score);
    this.livesText.setText('LIVES: ' + this.lives);
  }

  updatePlayerInput() {
    // Horizontal movement
    if (this.cursors.left.isDown) {
      this.player.body.setVelocityX(-PLAYER_SPEED);
      this.player.setFlipX(true);
    } else if (this.cursors.right.isDown) {
      this.player.body.setVelocityX(PLAYER_SPEED);
      this.player.setFlipX(false);
    } else {
      this.player.body.setVelocityX(0);
    }

    // Jump
    if (Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
      if (this.player.body.touching.down || this.player.body.blocked.down) {
        this.player.body.setVelocityY(PLAYER_JUMP_VELOCITY);
      } else if (this.player.onVine) {
        // Jump off vine
        this.player.onVine = false;
        this.player.body.setVelocityY(PLAYER_JUMP_VELOCITY);
      }
    }

    // Bubble
    if (Phaser.Input.Keyboard.JustDown(this.zKey)) {
      this.shootBubble();
    }

    // Vine climbing
    if (this.player.onVine) {
      if (this.cursors.up.isDown) {
        this.player.body.setVelocityY(-150);
      } else if (this.cursors.down.isDown) {
        this.player.body.setVelocityY(100);
      } else {
        this.player.body.setVelocityY(0);
      }
    }
  }

  updateAI() {
    const result = this.aiController.update();
    if (result) {
      // Could display AI action for debugging
    }
  }

  updateEnemies() {
    this.enemies.getChildren().forEach(enemy => {
      if (!enemy.active) return;

      if (enemy.isTrapped) {
        // Float upward
        enemy.body.setVelocityY(-50);
        enemy.body.setAllowGravity(false);
        
        // Pop if reaches top
        if (enemy.y < 50) {
          this.popTrappedEnemy(enemy);
        }
      } else {
        // Normal patrol behavior
        if (enemy.x <= enemy.patrolStart) {
          enemy.direction = 1;
          enemy.setFlipX(false);
        } else if (enemy.x >= enemy.patrolEnd) {
          enemy.direction = -1;
          enemy.setFlipX(true);
        }
        
        enemy.body.setVelocityX(enemy.speed * enemy.direction);
      }
    });
  }

  updateBubbles() {
    // Update existing bubbles
    if (this.bubbles) {
      this.bubbles.getChildren().forEach(bubble => {
        if (!bubble.active) return;
        
        // Check lifetime
        if (Date.now() - bubble.createdAt > BUBBLE_LIFETIME) {
          bubble.destroy();
        }
        
        // Float upward slightly
        bubble.body.setVelocityY(bubble.body.velocity.y - 2);
      });
    }
  }

  shootBubble() {
    if (this.player.bubbleCooldown > 0) return;

    // Create bubble group if doesn't exist
    if (!this.bubbles) {
      this.bubbles = this.physics.add.group();
      this.physics.add.overlap(this.bubbles, this.enemies, this.bubbleHitEnemy, null, this);
      this.physics.add.collider(this.bubbles, this.platforms);
      this.physics.add.collider(this.bubbles, this.walls);
    }

    // Create bubble
    const direction = this.player.flipX ? -1 : 1;
    const bubble = this.bubbles.create(
      this.player.x + (direction * 20),
      this.player.y,
      'bubble'
    );

    bubble.body.setAllowGravity(false);
    bubble.body.setVelocityX(direction * BUBBLE_SPEED);
    bubble.body.setVelocityY(-100); // Arc upward
    bubble.createdAt = Date.now();

    // Cooldown
    this.player.bubbleCooldown = 500;
  }

  bubbleHitEnemy(bubble, enemy) {
    if (enemy.isTrapped) return;

    // Trap enemy in bubble
    bubble.destroy();
    enemy.isTrapped = true;
    
    // Change to trapped visual
    enemy.setTexture('trapped');
    enemy.body.setAllowGravity(false);
    
    // Points for trapping
    this.score += POINTS.ENEMY_TRAPPED;
    this.enemiesDefeatedThisFrame++;
  }

  popTrappedEnemy(enemy) {
    // Points for defeating
    this.score += POINTS.ENEMY_DEFEATED;
    this.enemiesDefeatedThisFrame++;
    
    // Spawn item
    const itemTypes = ['food', 'treasure', 'powerup'];
    const itemType = Phaser.Utils.Array.GetRandom(itemTypes);
    const points = itemType === 'food' ? POINTS.FOOD : 
                   itemType === 'treasure' ? POINTS.TREASURE : POINTS.POWERUP;
    
    const item = this.items.create(enemy.x, 100, itemType);
    item.points = points;
    item.body.setAllowGravity(true);
    item.body.setVelocityY(100);
    
    // Destroy enemy
    enemy.destroy();
  }

  playerHitEnemy(player, enemy) {
    if (this.invincible || enemy.isTrapped) return;

    // Check if player is above enemy (stomp)
    if (player.body.touching.down && enemy.body.touching.up) {
      // Stun enemy temporarily
      enemy.body.setVelocityX(0);
      player.body.setVelocityY(PLAYER_JUMP_VELOCITY / 2);
      this.score += 50;
    } else {
      this.playerHit();
    }
  }

  playerHitHazard(player, hazard) {
    if (this.invincible) return;
    this.playerHit();
  }

  playerHit() {
    if (this.invincible) return;

    this.lives--;
    this.invincible = true;

    // Flash effect
    this.tweens.add({
      targets: this.player,
      alpha: 0.3,
      duration: 100,
      yoyo: true,
      repeat: 10,
      onComplete: () => {
        this.player.alpha = 1;
        this.invincible = false;
      }
    });

    // Knockback
    this.player.body.setVelocityY(-200);

    if (this.lives <= 0) {
      this.playerDeath('hit');
    }
  }

  playerTouchVine(player, vine) {
    // Only grab vine if pressing up or jumping into it
    if (this.cursors?.up?.isDown || player.body.velocity.y < 0) {
      player.onVine = true;
      player.body.setVelocityX(0);
      player.x = vine.x;
    }
  }

  collectItem(player, item) {
    this.score += item.points;
    this.itemsCollectedThisFrame++;
    item.destroy();

    // Visual feedback
    this.showPointsPopup(item.x, item.y, item.points);
  }

  showPointsPopup(x, y, points) {
    const text = this.add.text(x, y, '+' + points, {
      fontSize: '16px',
      color: '#4ecca3',
      fontFamily: 'monospace'
    }).setOrigin(0.5);

    this.tweens.add({
      targets: text,
      y: y - 30,
      alpha: 0,
      duration: 1000,
      onComplete: () => text.destroy()
    });
  }

  playerDeath(reason) {
    // End episode if training
    if (this.trainingMode) {
      this.endEpisode();
      return;
    }

    this.lives--;
    
    if (this.lives <= 0) {
      // Game over
      this.scene.start('GameOverScene', {
        score: this.score,
        level: this.level
      });
    } else {
      // Respawn
      this.player.setPosition(100, 400);
      this.player.body.setVelocity(0, 0);
    }
  }

  togglePause() {
    this.isPaused = !this.isPaused;
    this.pauseText.setVisible(this.isPaused);
    
    if (this.isPaused) {
      this.physics.pause();
    } else {
      this.physics.resume();
    }
  }

  endEpisode() {
    // Notify AI controller
    if (this.aiController) {
      this.aiController.onEpisodeEnd(this.score);
    }

    // Reset for next episode
    this.scene.restart({
      aiMode: this.aiMode,
      trainingMode: this.trainingMode
    });
  }

  shutdown() {
    // Clean up AI
    if (this.aiController) {
      this.aiController.disable();
    }
  }
}

export default PlayScene;