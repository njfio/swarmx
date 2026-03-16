/**
 * @module GameScene
 * @description Core gameplay scene that handles player movement, combat, enemies, and dungeon exploration.
 * 
 * This scene manages:
 * - Player character movement and controls (arrow keys, WASD)
 * - Melee and ranged attack systems
 * - Enemy spawning, AI behavior, and collision handling
 * - Item collection and inventory management
 * - Health and damage systems with visual feedback
 * - Minimap rendering for dungeon exploration
 * - Game state transitions (pause, game over, victory)
 * 
 * @example
 * // Launch this scene with configuration
 * this.scene.start('GameScene', {
 *   dungeonLevel: 1,
 *   aiEnabled: false
 * });
 */
import Phaser from 'phaser';
import { GameConfig, Dungeon, Room, Player } from '../types';
import { GAME_CONSTANTS } from '../config/game.config';
import { eventBus } from '../utils/EventBus';
import { GameEvents } from '../types/events';

/**
 * @class GameScene
 * @extends Phaser.Scene
 * @description Main gameplay scene containing all core game logic.
 */
export class GameScene extends Phaser.Scene {
  /** @private Game configuration object containing settings */
  private gameConfig!: GameConfig;
  
  /** @private Player physics sprite */
  private player!: Phaser.Physics.Arcade.Sprite;
  
  /** @private Physics group containing all active enemies */
  private enemies!: Phaser.Physics.Arcade.Group;
  
  /** @private Physics group containing all collectible items */
  private items!: Phaser.Physics.Arcade.Group;
  
  /** @private Physics group containing all active projectiles */
  private projectiles!: Phaser.Physics.Arcade.Group;
  
  /** @private Current dungeon data structure */
  private dungeon!: Dungeon;
  
  /** @private Reference to the current room the player is in */
  private currentRoom!: Room | null;
  
  /** @private Cursor key inputs for player movement */
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  
  /** @private WASD key bindings for alternative movement */
  private wasd!: {
    up: Phaser.Input.Keyboard.Key;
    down: Phaser.Input.Keyboard.Key;
    left: Phaser.Input.Keyboard.Key;
    right: Phaser.Input.Keyboard.Key;
  };
  
  /** @private Primary attack key (Spacebar) for melee attacks */
  private attackKey!: Phaser.Input.Keyboard.Key;
  
  /** @private Ranged attack key (K) for shuriken throws */
  private rangedKey!: Phaser.Input.Keyboard.Key;
  
  /** @private Interaction key (E) for NPC/object interactions - reserved for future use */
  // @ts-ignore - Reserved for future use
  private _interactKey!: Phaser.Input.Keyboard.Key;
  
  /** @private Inventory slot keys (1-4) for item usage - reserved for future use */
  // @ts-ignore - Reserved for future use
  private _inventoryKeys!: Phaser.Input.Keyboard.Key[];
  
  /** @private Flag indicating if player is currently performing an attack - state tracking */
  // @ts-ignore - Used for state tracking
  private _isAttacking: boolean = false;
  
  /** @private Complete player state including health, inventory, and stats */
  private playerState!: Player;
  
  /** @private Timestamp of last melee attack for cooldown tracking */
  private lastAttackTime: number = 0;
  
  /** @private Timestamp of last ranged attack for cooldown tracking */
  private lastRangedTime: number = 0;
  
  /** @private Graphics object for rendering the minimap */
  private minimap!: Phaser.GameObjects.Graphics;
  
  /** @private Whether the minimap is currently visible */
  private minimapVisible: boolean = true;

  /**
   * @constructor
   * @description Initializes the GameScene with the key 'GameScene'
   */
  constructor() {
    super({ key: 'GameScene' });
  }

  /**
   * @method init
   * @description Called when scene is initialized. Loads game configuration from registry.
   * @returns {void}
   */
  init(): void {
    this.gameConfig = this.registry.get('gameConfig') || {
      width: 800,
      height: 600,
      tileSize: 32,
      dungeonLevel: 1,
      aiEnabled: false,
      trainingMode: false,
      debugMode: false,
      soundEnabled: true,
      musicVolume: 0.5,
      sfxVolume: 0.7,
    };
  }

  /**
   * @method create
   * @description Called once to set up the scene. Initializes all game systems.
   * @returns {void}
   */
  create(): void {
    this.initializePlayerState();
    this.setupInput();
    this.generateDungeon();
    this.createPlayer();
    this.createGroups();
    this.spawnEntities();
    this.setupPhysics();
    this.createUI();
    this.setupCamera();
    this.playBackgroundMusic();
    
    eventBus.emit(GameEvents.GAME_START, { level: this.gameConfig.dungeonLevel });
    console.log('GameScene created');
  }

  /**
   * @method update
   * @description Called every frame. Updates all game systems.
   * @param {number} _time - Current time (unused)
   * @param {number} delta - Time since last frame in milliseconds
   * @returns {void}
   */
  update(_time: number, delta: number): void {
    if (this.gameConfig.trainingMode) {
      this.updateAI(delta);
    } else {
      this.updatePlayer(delta);
    }
    
    this.updateEnemies(delta);
    this.updateProjectiles(delta);
    this.checkCollisions();
    
    if (this.minimapVisible) {
      this.updateMinimap();
    }
    
    this.updateUI();
  }

  /**
   * @method initializePlayerState
   * @private
   * @description Creates the initial player state with default values.
   * @returns {void}
   */
  private initializePlayerState(): void {
    this.playerState = {
      id: 'player_1',
      type: 'player',
      x: 0,
      y: 0,
      health: GAME_CONSTANTS.PLAYER_INITIAL_HEALTH,
      maxHealth: GAME_CONSTANTS.PLAYER_INITIAL_HEALTH,
      sprite: 'player',
      isAlive: true,
      inventory: [],
      shurikenCount: GAME_CONSTANTS.PLAYER_INITIAL_SHURIKENS,
      score: 0,
      isInvincible: false,
      invincibleTimer: 0,
      moveSpeed: GAME_CONSTANTS.PLAYER_SPEED,
      attackDamage: GAME_CONSTANTS.PLAYER_MELEE_DAMAGE,
      attackRange: GAME_CONSTANTS.PLAYER_MELEE_RANGE,
      rangedDamage: GAME_CONSTANTS.PLAYER_RANGED_DAMAGE,
    };
  }

  /**
   * @method setupInput
   * @private
   * @description Configures all keyboard input bindings.
   * @returns {void}
   */
  private setupInput(): void {
    this.cursors = this.input.keyboard!.createCursorKeys();
    
    this.wasd = {
      up: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.W),
      down: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.S),
      left: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.A),
      right: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.D),
    };
    
    this.attackKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
    this.rangedKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.K);
    this._interactKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.E);
    
    this._inventoryKeys = [
      this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.ONE),
      this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.TWO),
      this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.THREE),
      this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.FOUR),
    ];
    
    this.input.keyboard!.on('keydown-M', () => {
      this.minimapVisible = !this.minimapVisible;
      this.minimap.setVisible(this.minimapVisible);
    });
    
    this.input.keyboard!.on('keydown-ESC', () => {
      this.pauseGame();
    });
  }

  /**
   * @method generateDungeon
   * @private
   * @description Generates the dungeon layout. Placeholder implementation for testing.
   * @todo Replace with proper DungeonGenerator implementation
   * @returns {void}
   */
  private generateDungeon(): void {
    this.dungeon = {
      id: 'dungeon_1',
      level: this.gameConfig.dungeonLevel,
      seed: Date.now(),
      rooms: [],
      corridors: [],
      tileSize: GAME_CONSTANTS.TILE_SIZE,
      width: 50,
      height: 50,
      tileMap: [],
    };
    
    for (let y = 0; y < this.dungeon.height; y++) {
      this.dungeon.tileMap[y] = [];
      for (let x = 0; x < this.dungeon.width; x++) {
        if (x === 0 || x === this.dungeon.width - 1 || y === 0 || y === this.dungeon.height - 1) {
          this.dungeon.tileMap[y][x] = 1;
        } else {
          this.dungeon.tileMap[y][x] = 0;
        }
      }
    }
    
    const room: Room = {
      id: 'room_start',
      x: 5,
      y: 5,
      width: 10,
      height: 10,
      type: 'start' as any,
      enemies: [],
      items: [],
      isExplored: true,
      isCleared: false,
      doors: [],
    };
    
    this.dungeon.rooms.push(room);
    this.currentRoom = room;
    
    for (let ry = room.y; ry < room.y + room.height; ry++) {
      for (let rx = room.x; rx < room.x + room.width; rx++) {
        this.dungeon.tileMap[ry][rx] = 0;
      }
    }
    
    for (let rx = room.x - 1; rx <= room.x + room.width; rx++) {
      this.dungeon.tileMap[room.y - 1][rx] = 1;
      this.dungeon.tileMap[room.y + room.height][rx] = 1;
    }
    for (let ry = room.y - 1; ry <= room.y + room.height; ry++) {
      this.dungeon.tileMap[ry][room.x - 1] = 1;
      this.dungeon.tileMap[ry][room.x + room.width] = 1;
    }
    
    this.renderDungeon();
  }

  /**
   * @method renderDungeon
   * @private
   * @description Renders the dungeon tiles as images.
   * @returns {void}
   */
  private renderDungeon(): void {
    const tileSize = this.dungeon.tileSize;
    
    for (let y = 0; y < this.dungeon.height; y++) {
      for (let x = 0; x < this.dungeon.width; x++) {
        const tileType = this.dungeon.tileMap[y][x];
        const texture = tileType === 1 ? 'tile_wall' : 'tile_floor';
        const tile = this.add.image(x * tileSize + tileSize / 2, y * tileSize + tileSize / 2, texture);
        tile.setOrigin(0.5, 0.5);
      }
    }
  }

  /**
   * @method createPlayer
   * @private
   * @description Creates the player sprite at the spawn point.
   * @returns {void}
   */
  private createPlayer(): void {
    const spawnX = (this.currentRoom!.x + this.currentRoom!.width / 2) * this.dungeon.tileSize;
    const spawnY = (this.currentRoom!.y + this.currentRoom!.height / 2) * this.dungeon.tileSize;
    
    this.player = this.physics.add.sprite(spawnX, spawnY, 'player');
    this.player.setCollideWorldBounds(true);
    this.player.setDepth(10);
    
    this.playerState.x = spawnX;
    this.playerState.y = spawnY;
  }

  /**
   * @method createGroups
   * @private
   * @description Creates physics groups for enemies, items, and projectiles.
   * @returns {void}
   */
  private createGroups(): void {
    this.enemies = this.physics.add.group({ collideWorldBounds: true });
    this.items = this.physics.add.group({ collideWorldBounds: true });
    this.projectiles = this.physics.add.group({ collideWorldBounds: true });
  }

  /**
   * @method spawnEntities
   * @private
   * @description Spawns test enemies and items in the room.
   * @returns {void}
   */
  private spawnEntities(): void {
    const enemyX = (this.currentRoom!.x + 3) * this.dungeon.tileSize;
    const enemyY = (this.currentRoom!.y + 3) * this.dungeon.tileSize;
    
    const enemy = this.physics.add.sprite(enemyX, enemyY, 'enemy_slime');
    enemy.setData('health', 30);
    enemy.setData('maxHealth', 30);
    enemy.setData('damage', 10);
    enemy.setData('type', 'slime');
    this.enemies.add(enemy);
    
    const itemX = (this.currentRoom!.x + 7) * this.dungeon.tileSize;
    const itemY = (this.currentRoom!.y + 7) * this.dungeon.tileSize;
    
    const item = this.physics.add.sprite(itemX, itemY, 'item_health_potion');
    item.setData('type', 'healthPotion');
    item.setData('healAmount', 30);
    this.items.add(item);
  }

  /**
   * @method setupPhysics
   * @private
   * @description Configures physics boundaries and collision handlers.
   * @returns {void}
   */
  private setupPhysics(): void {
    this.physics.world.setBounds(
      0, 
      0, 
      this.dungeon.width * this.dungeon.tileSize, 
      this.dungeon.height * this.dungeon.tileSize
    );
    
    this.physics.add.overlap(
      this.player, 
      this.enemies, 
      (_obj1: Phaser.Types.Physics.Arcade.GameObjectWithBody | Phaser.Tilemaps.Tile, 
       _obj2: Phaser.Types.Physics.Arcade.GameObjectWithBody | Phaser.Tilemaps.Tile) => {
        // _obj1 is player, _obj2 is enemy
        this.handlePlayerEnemyCollision(_obj2 as Phaser.GameObjects.GameObject);
      }
    );
    
    this.physics.add.overlap(
      this.player, 
      this.items, 
      (_obj1: Phaser.Types.Physics.Arcade.GameObjectWithBody | Phaser.Tilemaps.Tile, 
       _obj2: Phaser.Types.Physics.Arcade.GameObjectWithBody | Phaser.Tilemaps.Tile) => {
        // _obj1 is player, _obj2 is item
        this.handlePlayerItemCollision(_obj2 as Phaser.GameObjects.GameObject);
      }
    );
    
    this.physics.add.overlap(
      this.projectiles, 
      this.enemies, 
      (_obj1: Phaser.Types.Physics.Arcade.GameObjectWithBody | Phaser.Tilemaps.Tile, 
       _obj2: Phaser.Types.Physics.Arcade.GameObjectWithBody | Phaser.Tilemaps.Tile) => {
        // _obj1 is projectile, _obj2 is enemy
        this.handleProjectileEnemyCollision(
          _obj1 as Phaser.GameObjects.GameObject, 
          _obj2 as Phaser.GameObjects.GameObject
        );
      }
    );
  }

  /**
   * @method createUI
   * @private
   * @description Creates the HUD elements (health bar, minimap, stats).
   * @returns {void}
   */
  private createUI(): void {
    this.minimap = this.add.graphics();
    this.minimap.setScrollFactor(0);
    this.minimap.setDepth(100);
    this.minimap.setPosition(this.cameras.main.width - 160, 10);
    
    this.add.rectangle(10, 10, 204, 24, 0x222222)
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(100);
    
    this.add.rectangle(12, 12, 200, 20, 0x44ff44)
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(100)
      .setName('healthBar');
    
    this.add.text(10, 40, 'Shurikens: ', {
      font: '16px monospace',
      color: '#ffffff',
    }).setScrollFactor(0).setDepth(100).setName('shurikenLabel');
    
    this.add.text(10, 60, 'Score: ', {
      font: '16px monospace',
      color: '#ffffff',
    }).setScrollFactor(0).setDepth(100).setName('scoreLabel');
  }

  /**
   * @method setupCamera
   * @private
   * @description Configures the main camera to follow the player.
   * @returns {void}
   */
  private setupCamera(): void {
    this.cameras.main.startFollow(this.player, true, 0.1, 0.1);
    this.cameras.main.setZoom(1);
    this.cameras.main.setBounds(
      0,
      0,
      this.dungeon.width * this.dungeon.tileSize,
      this.dungeon.height * this.dungeon.tileSize
    );
  }

  /**
   * @method playBackgroundMusic
   * @private
   * @description Starts background music if sound is enabled.
   * @returns {void}
   */
  private playBackgroundMusic(): void {
    if (this.gameConfig.soundEnabled) {
      console.log('Playing background music');
    }
  }

  /**
   * @method updatePlayer
   * @private
   * @description Updates player movement, attacks, and invincibility.
   * @param {number} delta - Time since last frame in milliseconds
   * @returns {void}
   */
  private updatePlayer(_delta: number): void {
    if (!this.playerState.isAlive) return;
    
    let velocityX = 0;
    let velocityY = 0;
    
    if (this.cursors.left.isDown || this.wasd.left.isDown) {
      velocityX = -this.playerState.moveSpeed;
    } else if (this.cursors.right.isDown || this.wasd.right.isDown) {
      velocityX = this.playerState.moveSpeed;
    }
    
    if (this.cursors.up.isDown || this.wasd.up.isDown) {
      velocityY = -this.playerState.moveSpeed;
    } else if (this.cursors.down.isDown || this.wasd.down.isDown) {
      velocityY = this.playerState.moveSpeed;
    }
    
    if (velocityX !== 0 && velocityY !== 0) {
      velocityX *= 0.707;
      velocityY *= 0.707;
    }
    
    this.player.setVelocity(velocityX, velocityY);
    
    this.playerState.x = this.player.x;
    this.playerState.y = this.player.y;
    
    const now = Date.now();
    
    if (Phaser.Input.Keyboard.JustDown(this.attackKey)) {
      if (now - this.lastAttackTime > GAME_CONSTANTS.PLAYER_MELEE_COOLDOWN) {
        this.performMeleeAttack();
        this.lastAttackTime = now;
      }
    }
    
    if (Phaser.Input.Keyboard.JustDown(this.rangedKey)) {
      if (now - this.lastRangedTime > GAME_CONSTANTS.PLAYER_RANGED_COOLDOWN && this.playerState.shurikenCount > 0) {
        this.performRangedAttack();
        this.lastRangedTime = now;
      }
    }
    
    if (this.playerState.isInvincible) {
      this.playerState.invincibleTimer -= 16;
      if (this.playerState.invincibleTimer <= 0) {
        this.playerState.isInvincible = false;
        this.player.setAlpha(1);
      } else {
        this.player.setAlpha(Math.sin(Date.now() / 50) > 0 ? 1 : 0.5);
      }
    }
  }

  /**
   * @method updateAI
   * @private
   * @description Placeholder for AI-controlled player updates.
   * @param {number} delta - Time since last frame in milliseconds
   * @returns {void}
   */
  private updateAI(_delta: number): void {
    // AI control placeholder - to be implemented by AI agent
  }

  /**
   * @method updateEnemies
   * @private
   * @description Updates all enemy AI and movement.
   * @param {number} delta - Time since last frame in milliseconds
   * @returns {void}
   */
  private updateEnemies(_delta: number): void {
    this.enemies.getChildren().forEach((enemy) => {
      const sprite = enemy as Phaser.Physics.Arcade.Sprite;
      const health = sprite.getData('health') as number;
      
      if (health <= 0) {
        this.handleEnemyDeath(sprite);
        return;
      }
      
      const distance = Phaser.Math.Distance.Between(sprite.x, sprite.y, this.player.x, this.player.y);
      const detectionRange = 200;
      
      if (distance < detectionRange) {
        const angle = Phaser.Math.Angle.Between(sprite.x, sprite.y, this.player.x, this.player.y);
        const speed = 50;
        sprite.setVelocity(Math.cos(angle) * speed, Math.sin(angle) * speed);
      } else {
        sprite.setVelocity(0, 0);
      }
    });
  }

  /**
   * @method updateProjectiles
   * @private
   * @description Updates all active projectiles and removes expired ones.
   * @param {number} delta - Time since last frame in milliseconds
   * @returns {void}
   */
  private updateProjectiles(delta: number): void {
    this.projectiles.getChildren().forEach((projectile) => {
      const sprite = projectile as Phaser.Physics.Arcade.Sprite;
      const lifespan = (sprite.getData('lifespan') as number) - delta;
      
      if (lifespan <= 0) {
        sprite.destroy();
        return;
      }
      
      sprite.setData('lifespan', lifespan);
    });
  }

  /**
   * @method checkCollisions
   * @private
   * @description Performs additional collision checks.
   * @returns {void}
   */
  private checkCollisions(): void {
    // Additional collision logic if needed
  }

  /**
   * @method updateMinimap
   * @private
   * @description Renders the minimap with rooms, player, and enemy positions.
   * @returns {void}
   */
  private updateMinimap(): void {
    this.minimap.clear();
    
    this.minimap.fillStyle(0x000000, 0.7);
    this.minimap.fillRect(0, 0, 150, 150);
    
    this.minimap.lineStyle(2, 0x444444);
    this.minimap.strokeRect(0, 0, 150, 150);
    
    const scale = 150 / (this.dungeon.width * this.dungeon.tileSize);
    
    this.minimap.fillStyle(0x4a4a5a);
    for (const room of this.dungeon.rooms) {
      this.minimap.fillRect(
        room.x * this.dungeon.tileSize * scale,
        room.y * this.dungeon.tileSize * scale,
        room.width * this.dungeon.tileSize * scale,
        room.height * this.dungeon.tileSize * scale
      );
    }
    
    this.minimap.fillStyle(0x00ff00);
    this.minimap.fillCircle(this.player.x * scale, this.player.y * scale, 4);
    
    this.minimap.fillStyle(0xff0000);
    this.enemies.getChildren().forEach((enemy) => {
      const sprite = enemy as Phaser.Physics.Arcade.Sprite;
      this.minimap.fillCircle(sprite.x * scale, sprite.y * scale, 2);
    });
  }

  /**
   * @method updateUI
   * @private
   * @description Updates HUD elements with current player state.
   * @returns {void}
   */
  private updateUI(): void {
    const healthBar = this.children.getByName('healthBar') as Phaser.GameObjects.Rectangle;
    if (healthBar) {
      const healthPercent = this.playerState.health / this.playerState.maxHealth;
      healthBar.width = 200 * healthPercent;
      healthBar.fillColor = healthPercent > 0.5 ? 0x44ff44 : healthPercent > 0.25 ? 0xffff00 : 0xff4444;
    }
    
    const shurikenLabel = this.children.getByName('shurikenLabel') as Phaser.GameObjects.Text;
    if (shurikenLabel) {
      shurikenLabel.setText(`Shurikens: ${this.playerState.shurikenCount}`);
    }
    
    const scoreLabel = this.children.getByName('scoreLabel') as Phaser.GameObjects.Text;
    if (scoreLabel) {
      scoreLabel.setText(`Score: ${this.playerState.score}`);
    }
  }

  /**
   * @method performMeleeAttack
   * @private
   * @description Executes a melee attack hitting enemies in range.
   * @returns {void}
   */
  private performMeleeAttack(): void {
    this._isAttacking = true;
    this.player.play('player_attack');
    
    const attackRange = this.playerState.attackRange;
    
    this.enemies.getChildren().forEach((enemy) => {
      const sprite = enemy as Phaser.Physics.Arcade.Sprite;
      const distance = Phaser.Math.Distance.Between(this.player.x, this.player.y, sprite.x, sprite.y);
      
      if (distance <= attackRange) {
        this.damageEnemy(sprite, this.playerState.attackDamage);
      }
    });
    
    this.time.delayedCall(200, () => {
      this._isAttacking = false;
      this.player.play('player_idle');
    });
    
    eventBus.emit(GameEvents.PLAYER_ATTACK, { type: 'melee' });
  }

  /**
   * @method performRangedAttack
   * @private
   * @description Throws a shuriken projectile.
   * @returns {void}
   */
  private performRangedAttack(): void {
    if (this.playerState.shurikenCount <= 0) return;
    
    this.playerState.shurikenCount--;
    
    const direction = this.cursors.left.isDown || this.wasd.left.isDown ? -1 : 1;
    const projectile = this.physics.add.sprite(this.player.x, this.player.y, 'projectile_shuriken');
    
    projectile.setData('owner', 'player');
    projectile.setData('damage', this.playerState.rangedDamage);
    projectile.setData('lifespan', 2000);
    
    projectile.setVelocityX(GAME_CONSTANTS.SHURIKEN_SPEED * direction);
    
    this.projectiles.add(projectile);
    
    eventBus.emit(GameEvents.PLAYER_ATTACK, { type: 'ranged' });
  }

  /**
   * @method damageEnemy
   * @private
   * @description Applies damage to an enemy with visual feedback.
   * @param {Phaser.Physics.Arcade.Sprite} enemy - The enemy sprite to damage
   * @param {number} damage - Amount of damage to apply
   * @returns {void}
   */
  private damageEnemy(enemy: Phaser.Physics.Arcade.Sprite, damage: number): void {
    const currentHealth = enemy.getData('health') as number;
    const newHealth = currentHealth - damage;
    
    enemy.setData('health', newHealth);
    
    enemy.setTint(0xff0000);
    this.time.delayedCall(100, () => {
      enemy.clearTint();
    });
    
    const angle = Phaser.Math.Angle.Between(this.player.x, this.player.y, enemy.x, enemy.y);
    enemy.setVelocity(
      Math.cos(angle) * GAME_CONSTANTS.KNOCKBACK_FORCE,
      Math.sin(angle) * GAME_CONSTANTS.KNOCKBACK_FORCE
    );
    
    eventBus.emit(GameEvents.ENEMY_DAMAGED, {
      enemyId: enemy.getData('id') || 'enemy',
      damage,
      currentHealth: newHealth,
    });
    
    if (newHealth <= 0) {
      this.handleEnemyDeath(enemy);
    }
  }

  /**
   * @method handleEnemyDeath
   * @private
   * @description Handles enemy death, spawning loot and effects.
   * @param {Phaser.Physics.Arcade.Sprite} enemy - The enemy sprite that died
   * @returns {void}
   */
  private handleEnemyDeath(enemy: Phaser.Physics.Arcade.Sprite): void {
    this.spawnLoot(enemy.x, enemy.y);
    this.playerState.score += 100;
    this.createDeathEffect(enemy.x, enemy.y);
    
    eventBus.emit(GameEvents.ENEMY_DIED, {
      enemyId: enemy.getData('id') || 'enemy',
      enemyType: enemy.getData('type'),
      x: enemy.x,
      y: enemy.y,
    });
    
    enemy.destroy();
  }

  /**
   * @method spawnLoot
   * @private
   * @description Spawns loot items at the given position.
   * @param {number} x - X coordinate for loot spawn
   * @param {number} y - Y coordinate for loot spawn
   * @returns {void}
   */
  private spawnLoot(x: number, y: number): void {
    if (Math.random() < 0.3) {
      const item = this.physics.add.sprite(x, y, 'item_health_potion');
      item.setData('type', 'healthPotion');
      item.setData('healAmount', 30);
      this.items.add(item);
    }
  }

  /**
   * @method createDeathEffect
   * @private
   * @description Creates particle effect for enemy death.
   * @param {number} x - X coordinate for effect
   * @param {number} y - Y coordinate for effect
   * @returns {void}
   */
  private createDeathEffect(x: number, y: number): void {
    for (let i = 0; i < 8; i++) {
      const particle = this.add.circle(x, y, 4, 0xff0000);
      const angle = (i / 8) * Math.PI * 2;
      
      this.tweens.add({
        targets: particle,
        x: x + Math.cos(angle) * 50,
        y: y + Math.sin(angle) * 50,
        alpha: 0,
        duration: 500,
        onComplete: () => particle.destroy(),
      });
    }
  }

  /**
   * @method handlePlayerEnemyCollision
   * @private
   * @description Handles collision between player and enemy.
   * @param {Phaser.GameObjects.GameObject} enemy - The enemy game object
   * @returns {void}
   */
  private handlePlayerEnemyCollision(enemy: Phaser.GameObjects.GameObject): void {
    if (this.playerState.isInvincible) return;
    
    const enemySprite = enemy as Phaser.Physics.Arcade.Sprite;
    const damage = (enemySprite.getData('damage') as number) || 10;
    
    this.damagePlayer(damage);
  }

  /**
   * @method handlePlayerItemCollision
   * @private
   * @description Handles collision between player and collectible item.
   * @param {Phaser.GameObjects.GameObject} item - The item game object
   * @returns {void}
   */
  private handlePlayerItemCollision(item: Phaser.GameObjects.GameObject): void {
    const itemSprite = item as Phaser.Physics.Arcade.Sprite;
    const itemType = itemSprite.getData('type') as string;
    
    this.collectItem(itemType, itemSprite);
  }

  /**
   * @method handleProjectileEnemyCollision
   * @private
   * @description Handles collision between projectile and enemy.
   * @param {Phaser.GameObjects.GameObject} projectile - The projectile game object
   * @param {Phaser.GameObjects.GameObject} enemy - The enemy game object
   * @returns {void}
   */
  private handleProjectileEnemyCollision(
    projectile: Phaser.GameObjects.GameObject, 
    enemy: Phaser.GameObjects.GameObject
  ): void {
    const projectileSprite = projectile as Phaser.Physics.Arcade.Sprite;
    const enemySprite = enemy as Phaser.Physics.Arcade.Sprite;
    
    const damage = (projectileSprite.getData('damage') as number) || 15;
    this.damageEnemy(enemySprite, damage);
    
    projectileSprite.destroy();
  }

  /**
   * @method damagePlayer
   * @private
   * @description Applies damage to the player with invincibility frames.
   * @param {number} damage - Amount of damage to apply
   * @returns {void}
   */
  private damagePlayer(damage: number): void {
    if (this.playerState.isInvincible) return;
    
    this.playerState.health -= damage;
    this.playerState.isInvincible = true;
    this.playerState.invincibleTimer = GAME_CONSTANTS.PLAYER_INVINCIBILITY_DURATION;
    
    this.player.setTint(0xff0000);
    this.time.delayedCall(100, () => {
      this.player.clearTint();
    });
    
    eventBus.emit(GameEvents.PLAYER_DAMAGED, {
      playerId: this.playerState.id,
      damage,
      currentHealth: this.playerState.health,
      maxHealth: this.playerState.maxHealth,
    });
    
    if (this.playerState.health <= 0) {
      this.handlePlayerDeath();
    }
  }

  /**
   * @method handlePlayerDeath
   * @private
   * @description Handles player death and game over state.
   * @returns {void}
   */
  private handlePlayerDeath(): void {
    this.playerState.isAlive = false;
    this.player.setTint(0x888888);
    this.player.setVelocity(0, 0);
    
    eventBus.emit(GameEvents.PLAYER_DIED, {
      playerId: this.playerState.id,
      score: this.playerState.score,
    });
    
    this.time.delayedCall(2000, () => {
      this.showGameOver();
    });
  }

  /**
   * @method collectItem
   * @private
   * @description Handles item collection and applies effects.
   * @param {string} itemType - Type of item collected
   * @param {Phaser.Physics.Arcade.Sprite} item - The item sprite
   * @returns {void}
   */
  private collectItem(itemType: string, item: Phaser.Physics.Arcade.Sprite): void {
    switch (itemType) {
      case 'healthPotion': {
        const healAmount = (item.getData('healAmount') as number) || 30;
        this.playerState.health = Math.min(
          this.playerState.health + healAmount,
          this.playerState.maxHealth
        );
        eventBus.emit(GameEvents.PLAYER_HEALED, {
          playerId: this.playerState.id,
          amount: healAmount,
          currentHealth: this.playerState.health,
          maxHealth: this.playerState.maxHealth,
        });
        break;
      }
        
      case 'shurikenPack': {
        const shurikenAmount = (item.getData('shurikenAmount') as number) || 5;
        this.playerState.shurikenCount += shurikenAmount;
        break;
      }
        
      case 'powerUp': {
        const originalDamage = this.playerState.attackDamage;
        this.playerState.attackDamage *= 1.5;
        this.time.delayedCall(10000, () => {
          this.playerState.attackDamage = originalDamage;
        });
        break;
      }
    }
    
    eventBus.emit(GameEvents.ITEM_COLLECTED, {
      itemId: item.getData('id') || 'item',
      itemType,
      collectorId: this.playerState.id,
    });
    
    item.destroy();
  }

  /**
   * @method showGameOver
   * @private
   * @description Displays the game over screen.
   * @returns {void}
   */
  private showGameOver(): void {
    const { width, height } = this.cameras.main;
    
    const overlay = this.add.rectangle(width / 2, height / 2, width, height, 0x000000, 0.8);
    overlay.setScrollFactor(0);
    overlay.setDepth(200);
    
    const gameOverText = this.add.text(width / 2, height / 2 - 50, 'GAME OVER', {
      font: 'bold 48px monospace',
      color: '#ff4444',
    });
    gameOverText.setOrigin(0.5, 0.5);
    gameOverText.setScrollFactor(0);
    gameOverText.setDepth(201);
    
    const scoreText = this.add.text(width / 2, height / 2 + 20, `Score: ${this.playerState.score}`, {
      font: '24px monospace',
      color: '#ffffff',
    });
    scoreText.setOrigin(0.5, 0.5);
    scoreText.setScrollFactor(0);
    scoreText.setDepth(201);
    
    const restartText = this.add.text(width / 2, height / 2 + 80, 'Press ENTER to return to menu', {
      font: '18px monospace',
      color: '#aaaaaa',
    });
    restartText.setOrigin(0.5, 0.5);
    restartText.setScrollFactor(0);
    restartText.setDepth(201);
    
    this.input.keyboard?.once('keydown-ENTER', () => {
      this.scene.start('MenuScene');
    });
  }

  /**
   * @method pauseGame
   * @private
   * @description Pauses the game and shows pause UI.
   * @returns {void}
   */
  private pauseGame(): void {
    this.scene.pause();
    this.scene.launch('UIScene', { paused: true });
  }
}
