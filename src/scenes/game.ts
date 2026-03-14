/**
 * Ninja Dungeon RL - Game Scene
 * 
 * Core gameplay scene handling player controls, enemy AI,
 * dungeon rendering, and collision detection.
 */

import Phaser from 'phaser';
import { GameSceneData, GameConfig, GameSession, InputState, EMPTY_INPUT } from '@types/index';
import { TILE_SIZE, GRAVITY, PLAYER_SPEED, JUMP_VELOCITY, INVINCIBILITY_DURATION } from '@core/config';
import { generateDungeon } from '@dungeon/generator';

export class GameScene extends Phaser.Scene {
  private gameSession: GameSession | null = null;
  private config!: GameConfig;
  private inputState: InputState = { ...EMPTY_INPUT };
  
  // Sprite groups
  private player!: Phaser.Physics.Arcade.Sprite;
  private enemies!: Phaser.Physics.Arcade.Group;
  private items!: Phaser.Physics.Arcade.Group;
  private tilemap!: Phaser.Tilemaps.Tilemap;
  
  // Input handling
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private wasd!: {
    W: Phaser.Input.Keyboard.Key;
    A: Phaser.Input.Keyboard.Key;
    S: Phaser.Input.Keyboard.Key;
    D: Phaser.Input.Keyboard.Key;
  };
  private actionKeys!: {
    jump: Phaser.Input.Keyboard.Key;
    attack: Phaser.Input.Keyboard.Key;
    special: Phaser.Input.Keyboard.Key;
    useItem: Phaser.Input.Keyboard.Key;
    pause: Phaser.Input.Keyboard.Key;
  };
  
  // Game state
  private isPaused: boolean = false;
  private playerInvincible: boolean = false;
  private invincibleTimer: number = 0;
  
  constructor() {
    super({ key: 'GameScene' });
  }
  
  /**
   * Initialize scene with data
   */
  init(data: GameSceneData): void {
    this.config = data.config;
    
    if (data.session) {
      this.gameSession = data.session;
    }
  }
  
  /**
   * Create game scene
   */
  create(): void {
    // Setup physics
    this.physics.world.gravity.y = GRAVITY;
    this.physics.world.setBounds(0, 0, 1600, 1200);
    
    // Create dungeon
    this.createDungeon();
    
    // Create player
    this.createPlayer();
    
    // Create enemies
    this.createEnemies();
    
    // Create items
    this.createItems();
    
    // Setup camera
    this.setupCamera();
    
    // Setup input
    this.setupInput();
    
    // Setup collision
    this.setupCollisions();
    
    // Launch UI scene as overlay
    this.scene.launch('UIScene', { gameScene: this });
    
    // Emit level start event
    this.events.emit('levelStart');
  }
  
  /**
   * Create dungeon from generated data
   */
  private createDungeon(): void {
    const seed = this.config.seed || Date.now();
    const width = 51;
    const height = 51;
    
    // Generate dungeon data
    const dungeonData = generateDungeon(seed, width, height, this.config.theme);
    
    // Create tilemap
    this.tilemap = this.make.tilemap({
      tileWidth: TILE_SIZE,
      tileHeight: TILE_SIZE,
      width: width,
      height: height
    });
    
    // Add tileset
    const tileset = this.tilemap.addTilesetImage('tiles', 'tiles', TILE_SIZE, TILE_SIZE, 0, 0);
    
    if (!tileset) return;
    
    // Create layers
    const groundLayer = this.tilemap.createBlankLayer('ground', tileset);
    const wallLayer = this.tilemap.createBlankLayer('walls', tileset);
    
    if (!groundLayer || !wallLayer) return;
    
    // Fill tiles from dungeon data
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const tileIndex = y * width + x;
        const tileType = dungeonData.tiles[tileIndex];
        
        if (tileType === 1) { // FLOOR
          groundLayer.putTileAt(1, x, y);
        } else if (tileType >= 2 && tileType <= 4) { // WALL
          wallLayer.putTileAt(tileType, x, y);
        } else if (tileType === 7) { // EXIT
          groundLayer.putTileAt(7, x, y);
        }
      }
    }
    
    // Set collision for walls
    wallLayer.setCollision([2, 3, 4, 8]);
    
    // Set tile properties for exit
    groundLayer.setTileIndexCallback(7, this.onReachExit, this);
  }
  
  /**
   * Create player sprite
   */
  private createPlayer(): void {
    // Find spawn point (entry position or first floor tile)
    const spawnX = 100;
    const spawnY = 100;
    
    // Create player sprite
    this.player = this.physics.add.sprite(spawnX, spawnY, 'player');
    this.player.setCollideWorldBounds(true);
    this.player.setBounce(0);
    this.player.setSize(12, 24);
    this.player.setOffset(2, 0);
    
    // Play idle animation
    this.player.play('player_idle');
    
    // Setup player properties
    this.player.setData('health', 100);
    this.player.setData('maxHealth', 100);
    this.player.setData('attackPower', 25);
    this.player.setData('state', 'idle');
    this.player.setData('facing', 1);
  }
  
  /**
   * Create enemy sprites
   */
  private createEnemies(): void {
    this.enemies = this.physics.add.group({
      defaultKey: 'enemies',
      maxSize: 20
    });
    
    // Spawn some test enemies
    const enemyPositions = [
      { x: 300, y: 200, type: 'SOLDIER' },
      { x: 500, y: 300, type: 'ARCHER' },
      { x: 700, y: 250, type: 'SOLDIER' }
    ];
    
    enemyPositions.forEach(pos => {
      const enemy = this.enemies.create(pos.x, pos.y, 'enemies');
      if (enemy) {
        enemy.setCollideWorldBounds(true);
        enemy.setData('type', pos.type);
        enemy.setData('health', pos.type === 'SOLDIER' ? 50 : 30);
        enemy.setData('state', 'idle');
        enemy.setData('id', Phaser.Math.RND.uuid());
      }
    });
  }
  
  /**
   * Create item sprites
   */
  private createItems(): void {
    this.items = this.physics.add.group({
      defaultKey: 'items',
      maxSize: 15
    });
    
    // Spawn some test items
    const itemPositions = [
      { x: 200, y: 300, type: 'HEALTH_POTION' },
      { x: 450, y: 250, type: 'POWER_UP' },
      { x: 600, y: 350, type: 'KEY' }
    ];
    
    itemPositions.forEach(pos => {
      const item = this.items.create(pos.x, pos.y, 'items');
      if (item) {
        item.setImmovable(true);
        item.body!.allowGravity = false;
        item.setData('type', pos.type);
        item.setData('id', Phaser.Math.RND.uuid());
        
        // Floating animation
        this.tweens.add({
          targets: item,
          y: pos.y - 5,
          duration: 1000,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut'
        });
      }
    });
  }
  
  /**
   * Setup camera to follow player
   */
  private setupCamera(): void {
    this.cameras.main.startFollow(this.player, true, 0.1, 0.1);
    this.cameras.main.setDeadzone(64, 64);
    this.cameras.main.setBounds(0, 0, 1600, 1200);
    this.cameras.main.setZoom(2);
  }
  
  /**
   * Setup input handling
   */
  private setupInput(): void {
    // Arrow keys
    this.cursors = this.input.keyboard!.createCursorKeys();
    
    // WASD keys
    this.wasd = {
      W: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.W),
      A: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.A),
      S: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.S),
      D: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.D)
    };
    
    // Action keys
    this.actionKeys = {
      jump: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE),
      attack: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.J),
      special: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.K),
      useItem: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.I),
      pause: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.ESC)
    };
    
    // Pause handler
    this.actionKeys.pause.on('down', () => this.togglePause());
  }
  
  /**
   * Setup collision handlers
   */
  private setupCollisions(): void {
    // Player vs walls
    const walls = this.tilemap.getLayer('walls')?.tilemapLayer;
    if (walls) {
      this.physics.add.collider(this.player, walls);
      this.physics.add.collider(this.enemies, walls);
    }
    
    // Player vs enemies
    this.physics.add.overlap(
      this.player,
      this.enemies,
      this.handlePlayerEnemyCollision,
      undefined,
      this
    );
    
    // Player vs items
    this.physics.add.overlap(
      this.player,
      this.items,
      this.handleItemCollection,
      undefined,
      this
    );
  }
  
  /**
   * Main update loop
   */
  update(_time: number, delta: number): void {
    if (this.isPaused) return;
    
    // Update invincibility timer
    if (this.playerInvincible) {
      this.invincibleTimer -= delta;
      if (this.invincibleTimer <= 0) {
        this.playerInvincible = false;
        this.player.setAlpha(1);
      } else {
        // Flash effect
        this.player.setAlpha(Math.sin(this.invincibleTimer * 0.01) > 0 ? 1 : 0.5);
      }
    }
    
    // Handle input
    this.handleInput();
    
    // Update player
    this.updatePlayer();
    
    // Update enemies
    this.updateEnemies(delta);
    
    // Update items
    this.updateItems(delta);
  }
  
  /**
   * Handle player input
   */
  private handleInput(): void {
    this.inputState = {
      left: this.cursors.left.isDown || this.wasd.A.isDown,
      right: this.cursors.right.isDown || this.wasd.D.isDown,
      jump: this.cursors.up.isDown || this.wasd.W.isDown || this.actionKeys.jump.isDown,
      attack: Phaser.Input.Keyboard.JustDown(this.actionKeys.attack),
      special: Phaser.Input.Keyboard.JustDown(this.actionKeys.special),
      useItem: Phaser.Input.Keyboard.JustDown(this.actionKeys.useItem),
      pause: false
    };
  }
  
  /**
   * Update player state and physics
   */
  private updatePlayer(): void {
    const body = this.player.body as Phaser.Physics.Arcade.Body;
    const onGround = body.blocked.down;
    const onWall = body.blocked.left || body.blocked.right;
    
    // Movement
    if (this.inputState.left) {
      this.player.setVelocityX(-PLAYER_SPEED);
      this.player.setFlipX(true);
      this.player.setData('facing', -1);
    } else if (this.inputState.right) {
      this.player.setVelocityX(PLAYER_SPEED);
      this.player.setFlipX(false);
      this.player.setData('facing', 1);
    } else {
      this.player.setVelocityX(0);
    }
    
    // Jumping
    if (this.inputState.jump && onGround) {
      this.player.setVelocityY(JUMP_VELOCITY);
      this.player.play('player_jump', true);
    }
    
    // Wall jump
    if (this.inputState.jump && onWall && !onGround) {
      const wallDirection = body.blocked.left ? 1 : -1;
      this.player.setVelocityX(wallDirection * 200);
      this.player.setVelocityY(JUMP_VELOCITY * 0.8);
    }
    
    // Animation updates
    if (!onGround) {
      if (body.velocity.y < 0) {
        this.player.play('player_jump', true);
      } else {
        this.player.play('player_fall', true);
      }
    } else if (this.inputState.left || this.inputState.right) {
      this.player.play('player_run', true);
    } else {
      this.player.play('player_idle', true);
    }
    
    // Attack
    if (this.inputState.attack) {
      this.playerAttack();
    }
    
    // Use item
    if (this.inputState.useItem) {
      this.useItem();
    }
  }
  
  /**
   * Player attack action
   */
  private playerAttack(): void {
    const facing = this.player.getData('facing');
    const attackX = this.player.x + facing * 32;
    const attackY = this.player.y;
    
    // Create attack hitbox visual
    const hitbox = this.add.rectangle(attackX, attackY, 24, 16, 0xe94560, 0.5);
    
    // Check for enemy hits
    this.enemies.getChildren().forEach(enemy => {
      const e = enemy as Phaser.Physics.Arcade.Sprite;
      if (Phaser.Math.Distance.Between(attackX, attackY, e.x, e.y) < 40) {
        this.damageEnemy(e, this.player.getData('attackPower'));
      }
    });
    
    // Remove hitbox after short delay
    this.time.delayedCall(100, () => hitbox.destroy());
    
    // Play attack animation
    this.player.play('player_attack_1', true);
  }
  
  /**
   * Use inventory item
   */
  private useItem(): void {
    // TODO: Implement item usage from inventory
    console.log('[Game] Use item - not yet implemented');
  }
  
  /**
   * Update enemy AI
   */
  private updateEnemies(delta: number): void {
    this.enemies.getChildren().forEach(enemy => {
      const e = enemy as Phaser.Physics.Arcade.Sprite;
      const distance = Phaser.Math.Distance.Between(
        this.player.x, this.player.y,
        e.x, e.y
      );
      
      const state = e.getData('state');
      
      if (state === 'dead') return;
      
      // Simple AI: chase player if close
      if (distance < 200) {
        const direction = this.player.x < e.x ? -1 : 1;
        e.setVelocityX(direction * 60);
        e.setFlipX(direction < 0);
        e.setData('state', 'chase');
      } else {
        // Patrol/idle
        e.setVelocityX(0);
        e.setData('state', 'idle');
      }
    });
  }
  
  /**
   * Update items (timers, animations)
   */
  private updateItems(delta: number): void {
    this.items.getChildren().forEach(item => {
      const i = item as Phaser.Physics.Arcade.Sprite;
      let despawnTimer = i.getData('despawnTimer') || 0;
      
      if (despawnTimer > 0) {
        despawnTimer -= delta;
        i.setData('despawnTimer', despawnTimer);
        
        if (despawnTimer <= 0) {
          i.destroy();
        } else if (despawnTimer < 3000) {
          // Flash when about to despawn
          i.setAlpha(Math.sin(despawnTimer * 0.01) > 0 ? 1 : 0.3);
        }
      }
    });
  }
  
  /**
   * Handle player-enemy collision
   */
  private handlePlayerEnemyCollision(
    player: Phaser.Types.Physics.Arcade.GameObjectWithBody,
    enemy: Phaser.Types.Physics.Arcade.GameObjectWithBody
  ): void {
    const p = player as Phaser.Physics.Arcade.Sprite;
    const e = enemy as Phaser.Physics.Arcade.Sprite;
    
    if (this.playerInvincible || e.getData('state') === 'dead') return;
    
    // Player takes damage
    this.damagePlayer(15);
    
    // Knockback
    const direction = p.x < e.x ? -1 : 1;
    p.setVelocityX(direction * 200);
    p.setVelocityY(-150);
  }
  
  /**
   * Handle item collection
   */
  private handleItemCollection(
    _player: Phaser.Types.Physics.Arcade.GameObjectWithBody,
    item: Phaser.Types.Physics.Arcade.GameObjectWithBody
  ): void {
    const i = item as Phaser.Physics.Arcade.Sprite;
    const itemType = i.getData('type');
    
    switch (itemType) {
      case 'HEALTH_POTION':
        this.healPlayer(25);
        break;
      case 'POWER_UP':
        // TODO: Implement power-up effect
        break;
      case 'KEY':
        // TODO: Implement key collection
        break;
    }
    
    // Emit collection event
    this.events.emit('itemCollected', {
      type: itemType,
      position: { x: i.x, y: i.y }
    });
    
    // Remove item
    i.destroy();
  }
  
  /**
   * Apply damage to player
   */
  private damagePlayer(amount: number): void {
    let health = this.player.getData('health');
    health = Math.max(0, health - amount);
    this.player.setData('health', health);
    
    // Set invincibility
    this.playerInvincible = true;
    this.invincibleTimer = INVINCIBILITY_DURATION;
    
    // Emit damage event
    this.events.emit('playerDamaged', { amount, health });
    
    // Check death
    if (health <= 0) {
      this.playerDeath();
    }
  }
  
  /**
   * Heal player
   */
  private healPlayer(amount: number): void {
    const maxHealth = this.player.getData('maxHealth');
    let health = this.player.getData('health');
    health = Math.min(maxHealth, health + amount);
    this.player.setData('health', health);
    
    this.events.emit('playerHealed', { amount, health });
  }
  
  /**
   * Player death
   */
  private playerDeath(): void {
    this.player.setData('state', 'dead');
    this.player.setTint(0xff0000);
    this.physics.pause();
    
    this.events.emit('playerDied');
    
    // Game over after delay
    this.time.delayedCall(2000, () => {
      this.gameOver();
    });
  }
  
  /**
   * Apply damage to enemy
   */
  private damageEnemy(enemy: Phaser.Physics.Arcade.Sprite, amount: number): void {
    let health = enemy.getData('health');
    health -= amount;
    enemy.setData('health', health);
    
    if (health <= 0) {
      this.enemyDeath(enemy);
    } else {
      enemy.setTint(0xff0000);
      this.time.delayedCall(200, () => {
        if (enemy.active) {
          enemy.clearTint();
        }
      });
    }
  }
  
  /**
   * Enemy death
   */
  private enemyDeath(enemy: Phaser.Physics.Arcade.Sprite): void {
    enemy.setData('state', 'dead');
    enemy.setTint(0x808080);
    
    // Maybe drop item
    if (Math.random() < 0.3) {
      this.spawnItem(enemy.x, enemy.y);
    }
    
    // Death animation then destroy
    this.tweens.add({
      targets: enemy,
      alpha: 0,
      y: enemy.y - 20,
      duration: 500,
      onComplete: () => {
        enemy.destroy();
      }
    });
    
    this.events.emit('enemyDied', {
      type: enemy.getData('type'),
      id: enemy.getData('id')
    });
  }
  
  /**
   * Spawn random item at position
   */
  private spawnItem(x: number, y: number): void {
    const types = ['HEALTH_POTION', 'POWER_UP', 'KEY'];
    const type = Phaser.Utils.Array.GetRandom(types);
    
    const item = this.items.create(x, y, 'items');
    if (item) {
      item.setImmovable(true);
      item.body!.allowGravity = false;
      item.setData('type', type);
      item.setData('despawnTimer', 30000);
    }
  }
  
  /**
   * Handle reaching exit
   */
  private onReachExit(): void {
    this.events.emit('levelComplete');
    this.levelComplete();
  }
  
  /**
   * Level complete logic
   */
  private levelComplete(): void {
    // Victory effect
    this.cameras.main.flash(500, 0, 255, 0);
    
    this.time.delayedCall(1000, () => {
      // Advance to next level
      this.scene.restart({
        config: {
          ...this.config,
          seed: Date.now()
        }
      });
    });
  }
  
  /**
   * Game over logic
   */
  private gameOver(): void {
    this.events.emit('gameOver');
    
    // Return to menu
    this.time.delayedCall(2000, () => {
      this.scene.stop('UIScene');
      this.scene.start('MenuScene');
    });
  }
  
  /**
   * Toggle pause state
   */
  private togglePause(): void {
    this.isPaused = !this.isPaused;
    
    if (this.isPaused) {
      this.physics.pause();
      this.events.emit('gamePaused');
    } else {
      this.physics.resume();
      this.events.emit('gameResumed');
    }
  }
}
