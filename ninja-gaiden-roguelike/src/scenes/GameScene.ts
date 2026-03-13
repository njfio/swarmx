/**
 * GameScene - Main gameplay scene
 * 
 * This scene handles the core gameplay loop including:
 * - Dungeon generation and rendering
 * - Player control and physics
 * - Enemy spawning and AI
 * - Combat system
 * - Item collection
 * - AI learning agent integration
 */

import Phaser from 'phaser';
import { GAME_CONFIG, GAMEPLAY } from '../config/game.config';

/** Scene data passed from MenuScene */
interface GameSceneData {
  aiEnabled?: boolean;
}

export class GameScene extends Phaser.Scene {
  /** Whether AI control is enabled */
  private aiEnabled: boolean = false;
  
  /** Player sprite */
  private player!: Phaser.Physics.Arcade.Sprite;
  
  /** Player health */
  private playerHealth: number = GAMEPLAY.PLAYER_MAX_HEALTH;
  
  /** Player score */
  private score: number = 0;
  
  /** Current level */
  private level: number = 1;
  
  /** Player lives */
  private lives: number = 3;
  
  /** Current combo count */
  private combo: number = 0;
  
  /** Input keys */
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private attackKey!: Phaser.Input.Keyboard.Key;
  private shurikenKey!: Phaser.Input.Keyboard.Key;
  private aiToggleKey!: Phaser.Input.Keyboard.Key;
  
  /** Groups for game objects */
  private enemies!: Phaser.GameObjects.Group;
  private items!: Phaser.GameObjects.Group;
  private projectiles!: Phaser.GameObjects.Group;
  
  /** Tilemap layers */
  private walls!: Phaser.Physics.Arcade.StaticGroup;
  private platforms!: Phaser.Physics.Arcade.StaticGroup;
  
  /** HUD elements */
  private healthBar!: Phaser.GameObjects.Graphics;
  private scoreText!: Phaser.GameObjects.Text;
  private comboText!: Phaser.GameObjects.Text;
  private levelText!: Phaser.GameObjects.Text;
  private livesText!: Phaser.GameObjects.Text;
  private aiIndicator!: Phaser.GameObjects.Text;

  constructor() {
    super({ key: 'GameScene' });
  }

  /**
   * Initialize scene with data
   */
  init(data: GameSceneData): void {
    this.aiEnabled = data.aiEnabled || false;
    this.playerHealth = GAMEPLAY.PLAYER_MAX_HEALTH;
    this.score = 0;
    this.level = 1;
    this.lives = 3;
    this.combo = 0;
  }

  /**
   * Create game objects and systems
   */
  create(): void {
    const { width, height } = GAME_CONFIG;

    // Create background
    this.createBackground();

    // Create tilemap/walls
    this.createDungeon();

    // Create player
    this.createPlayer();

    // Create groups for enemies, items, projectiles
    this.enemies = this.add.group();
    this.items = this.add.group();
    this.projectiles = this.add.group();

    // Spawn initial enemies
    this.spawnEnemies();

    // Spawn items
    this.spawnItems();

    // Setup input
    this.setupInput();

    // Create HUD
    this.createHUD();

    // Setup physics collisions
    this.setupCollisions();

    // Setup camera
    this.cameras.main.setBounds(0, 0, width * 2, height * 2);
    this.cameras.main.startFollow(this.player, true, 0.1, 0.1);

    // Fade in
    this.cameras.main.fadeIn(500, 0, 0, 0);

    console.log('🎮 Game started', this.aiEnabled ? '(AI Mode)' : '(Player Mode)');
  }

  /**
   * Create the background
   */
  private createBackground(): void {
    const { width, height } = GAME_CONFIG;

    // Dark dungeon background
    const bg = this.add.graphics();
    bg.fillStyle(0x1a1a2e, 1);
    bg.fillRect(0, 0, width * 2, height * 2);

    // Add some atmospheric elements
    bg.fillStyle(0x252535, 1);
    for (let i = 0; i < 50; i++) {
      const x = Math.random() * width * 2;
      const y = Math.random() * height * 2;
      const size = Math.random() * 3 + 1;
      bg.fillRect(x, y, size, size);
    }
  }

  /**
   * Create the dungeon layout
   */
  private createDungeon(): void {
    const { width, height } = GAME_CONFIG;
    const tileSize = 16;

    // Create static groups for walls and platforms
    this.walls = this.physics.add.staticGroup();
    this.platforms = this.physics.add.staticGroup();

    // Create floor
    for (let x = 0; x < width * 2; x += tileSize) {
      // Bottom wall
      const floor = this.walls.create(x + tileSize / 2, height * 2 - tileSize / 2, 'tile_wall');
      floor.setImmovable(true);
      floor.refreshBody();
    }

    // Create side walls
    for (let y = 0; y < height * 2; y += tileSize) {
      // Left wall
      const leftWall = this.walls.create(tileSize / 2, y + tileSize / 2, 'tile_wall');
      leftWall.setImmovable(true);
      leftWall.refreshBody();

      // Right wall
      const rightWall = this.walls.create(width * 2 - tileSize / 2, y + tileSize / 2, 'tile_wall');
      rightWall.setImmovable(true);
      rightWall.refreshBody();
    }

    // Create ceiling
    for (let x = 0; x < width * 2; x += tileSize) {
      const ceiling = this.walls.create(x + tileSize / 2, tileSize / 2, 'tile_wall');
      ceiling.setImmovable(true);
      ceiling.refreshBody();
    }

    // Create some platforms
    this.createPlatforms();

    // Create exit door
    this.createExit();
  }

  /**
   * Create platforms for the level
   */
  private createPlatforms(): void {
    const { width, height } = GAME_CONFIG;
    const tileSize = 16;

    // Platform positions (relative to world)
    const platformPositions = [
      { x: 200, y: 300, width: 5 },
      { x: 400, y: 250, width: 4 },
      { x: 600, y: 320, width: 6 },
      { x: 300, y: 180, width: 3 },
      { x: 800, y: 280, width: 5 },
      { x: 1000, y: 200, width: 4 },
      { x: 1200, y: 300, width: 6 },
      { x: 1400, y: 250, width: 5 },
    ];

    platformPositions.forEach((pos) => {
      for (let i = 0; i < pos.width; i++) {
        const platform = this.platforms.create(
          pos.x + i * tileSize + tileSize / 2,
          pos.y,
          'tile_platform'
        );
        platform.setImmovable(true);
        platform.refreshBody();
      }
    });
  }

  /**
   * Create the exit door
   */
  private createExit(): void {
    const { width, height } = GAME_CONFIG;
    
    // Create exit sprite at far right of level
    const exit = this.add.sprite(width * 2 - 80, height * 2 - 64, 'tile_exit_door');
    exit.play('exit_door_glow');
    
    // Create physics body for exit
    const exitZone = this.physics.add.staticImage(width * 2 - 80, height * 2 - 64, 'tile_exit_door');
    exitZone.setVisible(false);
    exitZone.body.setSize(32, 48);
    exitZone.refreshBody();

    // Overlap with player
    this.physics.add.overlap(this.player, exitZone, this.reachExit, undefined, this);
  }

  /**
   * Create the player character
   */
  private createPlayer(): void {
    const { width, height } = GAME_CONFIG;

    // Create player sprite
    this.player = this.physics.add.sprite(100, height * 2 - 100, 'player_idle');
    this.player.setCollideWorldBounds(true);
    this.player.setBounce(0.1);
    this.player.setDepth(10);

    // Play idle animation
    this.player.play('player_idle');

    // Set up player physics body
    this.player.body.setSize(12, 22);
    this.player.body.setOffset(2, 2);
  }

  /**
   * Setup keyboard input
   */
  private setupInput(): void {
    if (this.input.keyboard) {
      this.cursors = this.input.keyboard.createCursorKeys();
      this.attackKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.Z);
      this.shurikenKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.X);
      this.aiToggleKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.A);

      // Toggle AI on key press
      this.aiToggleKey.on('down', () => {
        this.aiEnabled = !this.aiEnabled;
        this.updateAIIndicator();
        console.log('AI Mode:', this.aiEnabled ? 'ON' : 'OFF');
      });
    }
  }

  /**
   * Spawn enemies in the level
   */
  private spawnEnemies(): void {
    const enemyPositions = [
      { x: 300, y: 280, type: 'grunt' },
      { x: 500, y: 230, type: 'grunt' },
      { x: 700, y: 300, type: 'ranged' },
      { x: 900, y: 180, type: 'flying' },
      { x: 1100, y: 280, type: 'grunt' },
      { x: 1300, y: 230, type: 'ranged' },
    ];

    enemyPositions.forEach((pos) => {
      this.spawnEnemy(pos.x, pos.y, pos.type);
    });
  }

  /**
   * Spawn a single enemy
   */
  private spawnEnemy(x: number, y: number, type: string): void {
    let spriteKey: string;
    let animKey: string;

    switch (type) {
      case 'grunt':
        spriteKey = 'enemy_grunt';
        animKey = 'enemy_grunt_walk';
        break;
      case 'ranged':
        spriteKey = 'enemy_ranged';
        animKey = 'enemy_ranged_walk';
        break;
      case 'flying':
        spriteKey = 'enemy_flying';
        animKey = 'enemy_flying_fly';
        break;
      default:
        spriteKey = 'enemy_grunt';
        animKey = 'enemy_grunt_walk';
    }

    const enemy = this.physics.add.sprite(x, y, spriteKey);
    enemy.setCollideWorldBounds(true);
    enemy.setBounce(0.2);
    enemy.setData('type', type);
    enemy.setData('health', type === 'grunt' ? 30 : type === 'ranged' ? 20 : 25);
    enemy.setData('damage', type === 'grunt' ? 15 : type === 'ranged' ? 10 : 12);
    
    // Simple patrol behavior
    enemy.setVelocityX(50);
    enemy.setData('direction', 1);
    
    enemy.play(animKey);
    this.enemies.add(enemy);

    // Collide with walls
    this.physics.add.collider(enemy, this.walls, (e: any) => {
      const dir = e.getData('direction') * -1;
      e.setData('direction', dir);
      e.setVelocityX(50 * dir);
      e.setFlipX(dir < 0);
    });
    this.physics.add.collider(enemy, this.platforms);
  }

  /**
   * Spawn items in the level
   */
  private spawnItems(): void {
    const itemPositions = [
      { x: 250, y: 280, type: 'health' },
      { x: 450, y: 220, type: 'damage' },
      { x: 650, y: 300, type: 'speed' },
      { x: 850, y: 160, type: 'treasure' },
      { x: 1050, y: 280, type: 'health' },
      { x: 1250, y: 220, type: 'weapon' },
    ];

    itemPositions.forEach((pos) => {
      this.spawnItem(pos.x, pos.y, pos.type);
    });
  }

  /**
   * Spawn a single item
   */
  private spawnItem(x: number, y: number, type: string): void {
    let spriteKey: string;

    switch (type) {
      case 'health':
        spriteKey = 'item_health';
        break;
      case 'damage':
        spriteKey = 'item_damage';
        break;
      case 'speed':
        spriteKey = 'item_speed';
        break;
      case 'treasure':
        spriteKey = 'item_treasure';
        break;
      case 'weapon':
        spriteKey = 'item_weapon';
        break;
      default:
        spriteKey = 'item_health';
    }

    const item = this.physics.add.sprite(x, y, spriteKey);
    item.setImmovable(true);
    item.body.setAllowGravity(false);
    item.setData('type', type);
    
    // Bobbing animation
    this.tweens.add({
      targets: item,
      y: y - 5,
      duration: 1000,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
    
    this.items.add(item);
  }

  /**
   * Create the HUD
   */
  private createHUD(): void {
    const { width } = GAME_CONFIG;

    // Health bar background
    const healthBg = this.add.graphics();
    healthBg.fillStyle(0x333333, 1);
    healthBg.fillRect(10, 10, 104, 14);
    healthBg.setScrollFactor(0);
    healthBg.setDepth(100);

    // Health bar
    this.healthBar = this.add.graphics();
    this.healthBar.setScrollFactor(0);
    this.healthBar.setDepth(101);
    this.updateHealthBar();

    // Health label
    this.add.text(12, 8, 'HP', {
      fontFamily: 'monospace',
      fontSize: '10px',
      color: '#ffffff',
    }).setScrollFactor(0).setDepth(102);

    // Score
    this.scoreText = this.add.text(width - 10, 10, 'SCORE: 0', {
      fontFamily: 'monospace',
      fontSize: '12px',
      color: '#ffd700',
    }).setOrigin(1, 0).setScrollFactor(0).setDepth(100);

    // Level
    this.levelText = this.add.text(width / 2, 10, 'LEVEL 1', {
      fontFamily: 'monospace',
      fontSize: '14px',
      color: '#ffffff',
    }).setOrigin(0.5, 0).setScrollFactor(0).setDepth(100);

    // Lives
    this.livesText = this.add.text(10, 30, 'LIVES: ♥♥♥', {
      fontFamily: 'monospace',
      fontSize: '12px',
      color: '#ff6b6b',
    }).setScrollFactor(0).setDepth(100);

    // Combo counter
    this.comboText = this.add.text(width / 2, 30, '', {
      fontFamily: 'monospace',
      fontSize: '16px',
      color: '#ff8800',
    }).setOrigin(0.5, 0).setScrollFactor(0).setDepth(100);

    // AI indicator
    this.aiIndicator = this.add.text(width - 10, 30, '', {
      fontFamily: 'monospace',
      fontSize: '10px',
      color: '#00ff88',
    }).setOrigin(1, 0).setScrollFactor(0).setDepth(100);
    this.updateAIIndicator();
  }

  /**
   * Setup physics collisions
   */
  private setupCollisions(): void {
    // Player vs walls/platforms
    this.physics.add.collider(this.player, this.walls);
    this.physics.add.collider(this.player, this.platforms);

    // Player vs enemies
    this.physics.add.overlap(this.player, this.enemies, this.handlePlayerEnemyCollision, undefined, this);

    // Player vs items
    this.physics.add.overlap(this.player, this.items, this.handleItemCollection, undefined, this);
  }

  /**
   * Update loop
   */
  update(time: number, delta: number): void {
    if (!this.player || !this.player.active) return;

    if (this.aiEnabled) {
      this.updateAI();
    } else {
      this.updatePlayerInput();
    }

    this.updateEnemies();
    this.updateHUD();
  }

  /**
   * Update player based on input
   */
  private updatePlayerInput(): void {
    const onGround = this.player.body.touching.down;

    // Horizontal movement
    if (this.cursors.left.isDown) {
      this.player.setVelocityX(-GAMEPLAY.PLAYER_SPEED);
      this.player.setFlipX(true);
      if (onGround) this.player.play('player_run', true);
    } else if (this.cursors.right.isDown) {
      this.player.setVelocityX(GAMEPLAY.PLAYER_SPEED);
      this.player.setFlipX(false);
      if (onGround) this.player.play('player_run', true);
    } else {
      this.player.setVelocityX(0);
      if (onGround) this.player.play('player_idle', true);
    }

    // Jumping
    if ((this.cursors.up.isDown || this.cursors.space.isDown) && onGround) {
      this.player.setVelocityY(GAMEPLAY.PLAYER_JUMP_FORCE);
      this.player.play('player_jump_up');
    }

    // Update jump animation based on velocity
    if (!onGround) {
      if (this.player.body.velocity.y > 0) {
        this.player.play('player_jump_down', true);
      }
    }

    // Attack
    if (Phaser.Input.Keyboard.JustDown(this.attackKey)) {
      this.performAttack();
    }

    // Shuriken
    if (Phaser.Input.Keyboard.JustDown(this.shurikenKey)) {
      this.throwShuriken();
    }
  }

  /**
   * Update AI (placeholder for AI system)
   */
  private updateAI(): void {
    // Simple AI: move right and jump occasionally
    this.player.setVelocityX(GAMEPLAY.PLAYER_SPEED * 0.7);
    this.player.setFlipX(false);
    
    if (this.player.body.touching.down && Math.random() < 0.02) {
      this.player.setVelocityY(GAMEPLAY.PLAYER_JUMP_FORCE);
    }

    if (this.player.body.touching.down) {
      this.player.play('player_run', true);
    }

    // Random attacks
    if (Math.random() < 0.01) {
      this.performAttack();
    }
  }

  /**
   * Update enemies
   */
  private updateEnemies(): void {
    this.enemies.getChildren().forEach((enemy: any) => {
      if (!enemy.active) return;

      // Simple AI: chase player if close
      const dist = Phaser.Math.Distance.Between(
        enemy.x, enemy.y,
        this.player.x, this.player.y
      );

      if (dist < GAMEPLAY.ENEMY_DETECTION_RANGE) {
        // Chase player
        const angle = Phaser.Math.Angle.Between(enemy.x, enemy.y, this.player.x, this.player.y);
        enemy.setVelocityX(Math.cos(angle) * GAMEPLAY.ENEMY_CHASE_SPEED);
        enemy.setFlipX(this.player.x < enemy.x);
      }
    });
  }

  /**
   * Perform melee attack
   */
  private performAttack(): void {
    // Play attack animation
    this.player.play('player_attack_1', true);

    // Create hitbox
    const hitbox = this.add.rectangle(
      this.player.x + (this.player.flipX ? -20 : 20),
      this.player.y,
      30,
      30,
      0xff0000,
      0.3
    );
    this.physics.add.existing(hitbox, false);

    // Check for enemy hits
    this.enemies.getChildren().forEach((enemy: any) => {
      if (Phaser.Geom.Rectangle.Overlaps(hitbox.getBounds(), enemy.getBounds())) {
        this.damageEnemy(enemy, 20);
      }
    });

    // Remove hitbox after brief delay
    this.time.delayedCall(100, () => hitbox.destroy());
  }

  /**
   * Throw shuriken projectile
   */
  private throwShuriken(): void {
    const direction = this.player.flipX ? -1 : 1;
    
    const shuriken = this.physics.add.sprite(
      this.player.x + direction * 16,
      this.player.y,
      'projectile_shuriken'
    );
    
    shuriken.setVelocityX(GAMEPLAY.SHURIKEN_SPEED * direction);
    shuriken.body.setAllowGravity(false);
    shuriken.play('shuriken_spin');
    shuriken.setFlipX(direction < 0);
    
    this.projectiles.add(shuriken);

    // Destroy after lifetime
    this.time.delayedCall(GAMEPLAY.SHURIKEN_LIFETIME, () => {
      if (shuriken.active) shuriken.destroy();
    });

    // Check for enemy hits
    this.physics.add.overlap(shuriken, this.enemies, (proj: any, enemy: any) => {
      this.damageEnemy(enemy, 15);
      proj.destroy();
    });
  }

  /**
   * Damage an enemy
   */
  private damageEnemy(enemy: any, damage: number): void {
    const health = enemy.getData('health') - damage;
    enemy.setData('health', health);

    // Flash effect
    enemy.setTint(0xffffff);
    this.time.delayedCall(100, () => enemy.clearTint());

    // Knockback
    const knockback = this.player.x < enemy.x ? 100 : -100;
    enemy.setVelocityX(knockback);

    if (health <= 0) {
      this.killEnemy(enemy);
    } else {
      // Increase combo
      this.combo++;
      this.updateComboDisplay();
    }
  }

  /**
   * Kill an enemy
   */
  private killEnemy(enemy: any): void {
    // Score
    this.score += GAMEPLAY.ENEMY_KILL_SCORE * Math.max(1, this.combo);
    
    // Death particles
    const particles = this.add.particles(enemy.x, enemy.y, 'particle_red', {
      speed: { min: 50, max: 150 },
      angle: { min: 0, max: 360 },
      scale: { start: 1, end: 0 },
      lifespan: 500,
      quantity: 10,
    });
    
    this.time.delayedCall(500, () => particles.destroy());
    
    // Remove enemy
    enemy.destroy();
  }

  /**
   * Handle player-enemy collision
   */
  private handlePlayerEnemyCollision(player: any, enemy: any): void {
    // Take damage if not invincible
    if (!player.getData('invincible')) {
      const damage = enemy.getData('damage') || 10;
      this.damagePlayer(damage);
    }
  }

  /**
   * Damage the player
   */
  private damagePlayer(damage: number): void {
    this.playerHealth -= damage;
    this.combo = 0;
    this.updateComboDisplay();
    this.updateHealthBar();

    // Invincibility frames
    this.player.setData('invincible', true);
    this.player.setTint(0xff0000);

    // Flash effect
    const flashTimer = this.time.addEvent({
      delay: 100,
      repeat: 10,
      callback: () => {
        this.player.setVisible(!this.player.visible);
      },
    });

    this.time.delayedCall(GAMEPLAY.PLAYER_INVINCIBILITY_DURATION, () => {
      this.player.setData('invincible', false);
      this.player.clearTint();
      this.player.setVisible(true);
      flashTimer.remove();
    });

    // Check death
    if (this.playerHealth <= 0) {
      this.playerDeath();
    }
  }

  /**
   * Handle player death
   */
  private playerDeath(): void {
    this.lives--;
    
    if (this.lives <= 0) {
      // Game over
      this.player.play('player_death');
      this.physics.pause();
      
      this.time.delayedCall(1500, () => {
        this.scene.start('GameOverScene', {
          score: this.score,
          level: this.level,
        });
      });
    } else {
      // Respawn
      this.playerHealth = GAMEPLAY.PLAYER_MAX_HEALTH;
      this.player.setPosition(100, GAME_CONFIG.height * 2 - 100);
      this.updateHealthBar();
      this.updateLivesDisplay();
    }
  }

  /**
   * Handle item collection
   */
  private handleItemCollection(player: any, item: any): void {
    const type = item.getData('type');
    
    switch (type) {
      case 'health':
        this.playerHealth = Math.min(GAMEPLAY.PLAYER_MAX_HEALTH, this.playerHealth + GAMEPLAY.HEALTH_PICKUP_AMOUNT);
        this.updateHealthBar();
        break;
      case 'damage':
        // Temporary damage boost
        player.setData('damageBoost', true);
        this.time.delayedCall(GAMEPLAY.POWER_UP_DURATION, () => {
          player.setData('damageBoost', false);
        });
        break;
      case 'speed':
        // Temporary speed boost
        player.setData('speedBoost', true);
        this.time.delayedCall(GAMEPLAY.POWER_UP_DURATION, () => {
          player.setData('speedBoost', false);
        });
        break;
      case 'treasure':
        this.score += GAMEPLAY.TREASURE_SCORE;
        break;
      case 'weapon':
        // Weapon upgrade (persistent)
        player.setData('weaponLevel', (player.getData('weaponLevel') || 0) + 1);
        break;
    }

    // Collection particles
    const particles = this.add.particles(item.x, item.y, 'particle_yellow', {
      speed: { min: 30, max: 80 },
      scale: { start: 0.5, end: 0 },
      lifespan: 300,
      quantity: 8,
    });
    
    this.time.delayedCall(300, () => particles.destroy());
    
    item.destroy();
  }

  /**
   * Handle reaching the exit
   */
  private reachExit(): void {
    this.level++;
    this.score += GAMEPLAY.LEVEL_COMPLETE_BONUS;
    
    // Transition to next level (reload scene with increased difficulty)
    this.cameras.main.fadeOut(500, 0, 0, 0);
    this.cameras.main.once('camerafadeoutcomplete', () => {
      this.scene.restart({ aiEnabled: this.aiEnabled });
    });
  }

  /**
   * Update health bar display
   */
  private updateHealthBar(): void {
    this.healthBar.clear();
    
    const healthPercent = this.playerHealth / GAMEPLAY.PLAYER_MAX_HEALTH;
    const color = healthPercent > 0.3 ? 0x2ecc71 : 0xe74c3c;
    
    this.healthBar.fillStyle(color, 1);
    this.healthBar.fillRect(12, 12, 100 * healthPercent, 10);
  }

  /**
   * Update HUD elements
   */
  private updateHUD(): void {
    this.scoreText.setText(`SCORE: ${this.score}`);
    this.levelText.setText(`LEVEL ${this.level}`);
  }

  /**
   * Update combo display
   */
  private updateComboDisplay(): void {
    if (this.combo > 1) {
      this.comboText.setText(`${this.combo} HIT COMBO!`);
      this.comboText.setScale(1 + this.combo * 0.1);
      
      // Fade out combo text after delay
      this.time.delayedCall(1000, () => {
        this.comboText.setText('');
        this.comboText.setScale(1);
      });
    }
  }

  /**
   * Update lives display
   */
  private updateLivesDisplay(): void {
    const hearts = '♥'.repeat(this.lives);
    this.livesText.setText(`LIVES: ${hearts}`);
  }

  /**
   * Update AI indicator
   */
  private updateAIIndicator(): void {
    this.aiIndicator.setText(this.aiEnabled ? '[AI CONTROL]' : '');
  }
}
