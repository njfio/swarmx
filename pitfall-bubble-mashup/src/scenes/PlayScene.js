import Phaser from 'phaser';
import { GAME_WIDTH, GAME_HEIGHT, PLAYER_SPEED, PLAYER_JUMP_VELOCITY, BUBBLE_SPEED, BUBBLE_LIFETIME, INVINCIBILITY_TIME, POINTS, STARTING_LIVES, AI_CONFIG } from '../constants.js';
import { AIController } from '../ai/AIController.js';
import { AudioManager } from '../utils/AudioManager.js';

/**
 * Events emitted by PlayScene for external systems (AI, UI, etc.)
 * @typedef {Object} PlaySceneEvents
 * @property {string} PLAYER_JUMP - Emitted when player jumps
 * @property {string} PLAYER_BUBBLE - Emitted when player shoots bubble
 * @property {string} PLAYER_DAMAGE - Emitted when player takes damage
 * @property {string} PLAYER_DEATH - Emitted when player dies
 * @property {string} ENEMY_TRAPPED - Emitted when enemy trapped in bubble
 * @property {string} ENEMY_DEFEATED - Emitted when trapped enemy pops
 * @property {string} ITEM_COLLECTED - Emitted when item collected
 * @property {string} LEVEL_COMPLETE - Emitted when level cleared
 * @property {string} GAME_OVER - Emitted when all lives lost
 */
const EVENTS = {
  PLAYER_JUMP: 'player:jump',
  PLAYER_BUBBLE: 'player:bubble',
  PLAYER_DAMAGE: 'player:damage',
  PLAYER_DEATH: 'player:death',
  ENEMY_TRAPPED: 'enemy:trapped',
  ENEMY_DEFEATED: 'enemy:defeated',
  ITEM_COLLECTED: 'item:collected',
  LEVEL_COMPLETE: 'level:complete',
  GAME_OVER: 'game:over'
};

/**
 * PlayScene - Main gameplay scene combining Pitfall and Bubble Bobble mechanics
 * 
 * This scene manages all core gameplay including:
 * - Player movement, jumping, and bubble shooting
 * - Enemy spawning, patrol AI, and trapping mechanics
 * - Item collection and scoring
 * - Vine swinging physics
 * - AI integration for autonomous play and training
 * - Collision detection and response
 * 
 * @class PlayScene
 * @extends Phaser.Scene
 */
export class PlayScene extends Phaser.Scene {
  constructor() {
    super({ key: 'PlayScene' });
  }

  /**
   * Initialize scene with configuration data
   * @param {Object} data - Scene initialization data
   * @param {boolean} [data.aiMode=false] - Enable AI control (watch mode)
   * @param {boolean} [data.trainingMode=false] - Enable AI training mode
   */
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
    
    // Initialize audio manager (get from registry or create new)
    this.audioManager = this.registry.get('audioManager');
    if (!this.audioManager) {
      this.audioManager = new AudioManager(this);
      this.registry.set('audioManager', this.audioManager);
    }
  }

  create() {
    // Initialize audio (needs user interaction first)
    this.input.once('pointerdown', () => {
      this.audioManager.init();
      if (!this.aiMode && !this.trainingMode) {
        this.audioManager.startMusic();
      }
    });
    
    // Initialize audio immediately if context exists
    if (!this.audioManager.initialized) {
      this.audioManager.init();
    }
    
    // Background
    this.cameras.main.setBackgroundColor('#0f380f');
    
    // Create level geometry (walls, platforms, vines)
    this.createLevel();
    
    // Create player sprite and physics body
    this.createPlayer();
    
    // Spawn initial enemies
    this.createEnemies();
    
    // Place collectible items
    this.createItems();
    
    // Create environmental hazards (spikes)
    this.createHazards();
    
    // Setup HUD elements
    this.createUI();
    
    // Configure collision detection between all entities
    this.setupCollisions();
    
    // Setup keyboard input bindings
    this.setupInput();
    
    // Initialize AI Controller for autonomous play
    this.aiController = new AIController(this);
    if (this.aiMode || this.trainingMode) {
      this.aiController.init(true);
      this.aiController.enable(this.trainingMode);
    }
    
    // Create groups for dynamic entities
    this.bubbles = this.add.group();
    this.trappedEnemies = this.add.group();
    
    // Initialize player state flags
    this.player.bubbleCooldown = 0;
    this.player.onVine = false;
    
    // Training mode episode tracking (30 second episodes)
    this.episodeTimer = 0;
    this.maxEpisodeTime = 30000;
  }

  /**
   * Create the level geometry including walls, platforms, and vines
   * Layout combines Bubble Bobble's enclosed arena with Pitfall's multi-level platforms
   * 
   * Arena structure:
   * - 4 walls forming enclosure (left, right, floor, ceiling)
   * - 11 platforms across 4 vertical levels
   * - 3 vines for climbing/swinging
   * 
   * @private
   */
  createLevel() {
    // Create walls (Bubble Bobble style enclosed arena)
    this.walls = this.physics.add.staticGroup();
    
    // Left wall - 16px wide, full height
    this.walls.create(8, GAME_HEIGHT / 2, 'wall').setScale(1, 1).refreshBody();
    // Right wall - 16px wide, full height
    this.walls.create(GAME_WIDTH - 8, GAME_HEIGHT / 2, 'wall').setScale(1, 1).refreshBody();
    // Floor - 16px tall, full width (with spikes on top)
    this.walls.create(GAME_WIDTH / 2, GAME_HEIGHT - 8, 'platform').setScale(13, 1).refreshBody();
    // Ceiling - 16px tall, full width (prevents escape)
    this.walls.create(GAME_WIDTH / 2, 8, 'platform').setScale(13, 1).refreshBody();

    // Create platforms (Pitfall style with multiple levels)
    this.platforms = this.physics.add.staticGroup();
    
    // Platform layout - 4 rows of platforms for vertical traversal
    // Row 1 (bottom): 3 platforms at y=480
    // Row 2: 3 platforms at y=380
    // Row 3: 2 platforms at y=280
    // Row 4 (top): 3 platforms at y=180
    const platformPositions = [
      { x: 150, y: 480 },  // Bottom left
      { x: 400, y: 480 },  // Bottom center
      { x: 650, y: 480 },  // Bottom right
      { x: 100, y: 380 },  // Mid-low left
      { x: 350, y: 380 },  // Mid-low center
      { x: 600, y: 380 },  // Mid-low right
      { x: 200, y: 280 },  // Mid-high left
      { x: 500, y: 280 },  // Mid-high right
      { x: 150, y: 180 },  // Top left
      { x: 400, y: 180 },  // Top center
      { x: 650, y: 180 }   // Top right
    ];

    // Each platform is 2x scale (64px wide)
    platformPositions.forEach(pos => {
      this.platforms.create(pos.x, pos.y, 'platform').setScale(2, 1).refreshBody();
    });

    // Create vines for swinging/climbing mechanics
    this.vines = this.physics.add.staticGroup();
    
    // Vine positions chosen to enable traversal between platform levels
    const vinePositions = [
      { x: 250, y: 200 },  // Connects top to mid-high
      { x: 550, y: 150 },  // Connects top to mid-high
      { x: 700, y: 300 }   // Connects mid-high to mid-low
    ];

    // Each vine stores top/bottom Y for climbing bounds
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
    // Hitbox slightly smaller than sprite for fair collision
    this.player.body.setSize(12, 14);
  }

  /**
   * Create initial enemies with different behavior types
   * 
   * Enemy Types:
   * - Scorpion: Medium speed (80), patrols small area, standard difficulty
   * - Crocodile: Slow (50), patrols wider area, more dangerous contact
   * - Ghost: Fast (120), aggressive patrol, hardest to avoid
   * 
   * Each enemy has:
   * - patrolStart/patrolEnd: X boundaries for left-right movement
   * - direction: 1 (right) or -1 (left)
   * - isTrapped: Flag for bubble-trapped state
   * 
   * @private
   */
  createEnemies() {
    this.enemies = this.physics.add.group();
    
    // Create different enemy types with varying speeds and positions
    // Scorpions patrol bottom/mid levels, Croc patrols mid, Ghost patrols top
    const enemyConfigs = [
      { type: 'scorpion', x: 300, y: 350, speed: 80, patrolRange: 100 },
      { type: 'scorpion', x: 500, y: 450, speed: 80, patrolRange: 100 },
      { type: 'croc', x: 600, y: 250, speed: 50, patrolRange: 150 },
      { type: 'ghost', x: 400, y: 150, speed: 120, patrolRange: 80 }
    ];

    enemyConfigs.forEach(config => {
      const enemy = this.enemies.create(config.x, config.y, config.type);
      enemy.enemyType = config.type;
      enemy.speed = config.speed;
      enemy.direction = 1;  // Start moving right
      enemy.isTrapped = false;
      // Patrol boundaries centered on spawn point
      enemy.patrolStart = config.x - config.patrolRange;
      enemy.patrolEnd = config.x + config.patrolRange;
      enemy.body.setBounce(0);
      enemy.body.setCollideWorldBounds(true);
    });
  }

  createItems() {
    this.items = this.physics.add.group();
    
    // Collectible items placed at strategic locations
    // - Treasures on bottom platforms (easy to reach)
    // - Diamond on mid-high platform (requires skill)
    // - Food/powerup scattered for variety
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
      // Items float in place (no gravity)
      item.body.setAllowGravity(false);
    });
  }

  /**
   * Create environmental hazards
   * Currently implements spike pit along the floor (Pitfall-style)
   * Spikes deal instant damage on contact
   * 
   * @private
   */
  createHazards() {
    this.hazards = this.physics.add.staticGroup();
    
    // Spikes placed along bottom of arena (above floor platform)
    // Spaced every 32 pixels to cover the playable width
    for (let x = 50; x < GAME_WIDTH - 50; x += 32) {
      const spike = this.hazards.create(x, GAME_HEIGHT - 25, 'spikes');
      spike.hazardType = 'spikes';
    }
  }

  /**
   * Create HUD elements for score, lives, level, and AI stats
   * Uses retro Game Boy-style green palette
   * 
   * @private
   */
  createUI() {
    // Score display (top-left)
    this.scoreText = this.add.text(20, 20, 'SCORE: 0', {
      fontSize: '16px',
      color: '#9bbc0f',
      fontFamily: 'monospace'
    });

    // Lives display (below score)
    this.livesText = this.add.text(20, 45, 'LIVES: ' + this.lives, {
      fontSize: '16px',
      color: '#9bbc0f',
      fontFamily: 'monospace'
    });

    // Level display (top-right)
    this.levelText = this.add.text(GAME_WIDTH - 100, 20, 'LEVEL: ' + this.level, {
      fontSize: '16px',
      color: '#9bbc0f',
      fontFamily: 'monospace'
    });

    // AI Training Statistics (only shown in AI/training mode)
    // Displays: episode count, exploration rate, average reward
    if (this.aiMode || this.trainingMode) {
      this.aiStatsText = this.add.text(GAME_WIDTH - 200, 45, '', {
        fontSize: '12px',
        color: '#4ecca3',
        fontFamily: 'monospace'
      });
    }

    // Pause overlay (hidden until pause triggered)
    this.pauseText = this.add.text(GAME_WIDTH / 2, GAME_HEIGHT / 2, 'PAUSED', {
      fontSize: '48px',
      color: '#4ecca3',
      fontFamily: 'monospace'
    }).setOrigin(0.5).setVisible(false);
  }

  /**
   * Setup collision detection between all game entities
   * 
   * Collision Matrix:
   * - Player ↔ Platforms/Walls: Solid collision (player stands on platforms)
   * - Player ↔ Enemies: Overlap detection (damage or stomp)
   * - Player ↔ Items: Overlap detection (collection)
   * - Player ↔ Hazards: Overlap detection (damage)
   * - Player ↔ Vines: Overlap detection (grab for climbing)
   * - Enemies ↔ Platforms/Walls: Solid collision (enemies walk on platforms)
   * - Bubbles ↔ Enemies: Overlap detection (trap enemy)
   * - Bubbles ↔ Platforms/Walls: Solid collision (bubbles bounce)
   * 
   * @private
   */
  setupCollisions() {
    // Player ↔ Environment collisions
    this.physics.add.collider(this.player, this.platforms);
    this.physics.add.collider(this.player, this.walls);
    
    // Enemy ↔ Environment collisions (enemies walk on platforms)
    this.physics.add.collider(this.enemies, this.platforms);
    this.physics.add.collider(this.enemies, this.walls);
    
    // Player ↔ Enemy overlap (triggers damage or stomp logic)
    this.physics.add.overlap(this.player, this.enemies, this.playerHitEnemy, null, this);
    
    // Player ↔ Item overlap (triggers collection)
    this.physics.add.overlap(this.player, this.items, this.collectItem, null, this);
    
    // Player ↔ Hazard overlap (triggers damage)
    this.physics.add.overlap(this.player, this.hazards, this.playerHitHazard, null, this);
    
    // Player ↔ Vine overlap (enables climbing when pressing up)
    this.physics.add.overlap(this.player, this.vines, this.playerTouchVine, null, this);
  }

  /**
   * Setup keyboard input bindings
   * Uses Phaser's keyboard system for reliable key detection
   * 
   * Key bindings:
   * - Arrow keys: Movement (left/right/up/down)
   * - Space: Jump
   * - Z: Bubble shoot
   * - P/ESC: Pause toggle
   * 
   * @private
   */
  setupInput() {
    this.cursors = this.input.keyboard.createCursorKeys();
    this.spaceKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
    this.zKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.Z);
    this.pKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.P);
    this.escKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ESC);
  }

  /**
   * Main game loop - called every frame (~60fps)
   * 
   * Update order:
   * 1. Handle pause toggle
   * 2. Reset per-frame counters
   * 3. Update cooldowns
   * 4. Process input (AI or player)
   * 5. Update enemy AI (patrol behavior)
   * 6. Update bubble physics
   * 7. Update AI statistics display
   * 8. Check training episode timer
   * 9. Check for player death (fall off screen)
   * 10. Update HUD
   * 
   * @param {number} time - Total elapsed time in ms
   * @param {number} delta - Time since last frame in ms
   */
  update(time, delta) {
    // Handle pause toggle (P or ESC key)
    if (Phaser.Input.Keyboard.JustDown(this.pKey) || Phaser.Input.Keyboard.JustDown(this.escKey)) {
      this.togglePause();
    }

    // Skip update if paused
    if (this.isPaused) return;

    // Reset per-frame counters (used by AI reward system)
    this.enemiesDefeatedThisFrame = 0;
    this.itemsCollectedThisFrame = 0;

    // Update player cooldowns
    if (this.player.bubbleCooldown > 0) {
      this.player.bubbleCooldown -= delta;
    }

    // Process input: AI controller or manual player input
    if (this.aiMode || this.trainingMode) {
      this.updateAI();
    } else {
      this.updatePlayerInput();
    }

    // Update enemy patrol behavior and trapped state
    this.updateEnemies();

    // Update bubble physics and lifetime
    this.updateBubbles();

    // Display AI training statistics (episode count, exploration rate, reward)
    if ((this.aiMode || this.trainingMode) && this.aiStatsText) {
      const stats = this.aiController.getStats();
      this.aiStatsText.setText(
        `AI: ${stats.episodeCount} eps | ` +
        `Explore: ${(stats.explorationRate * 100).toFixed(1)}% | ` +
        `Reward: ${stats.averageReward.toFixed(1)}`
      );
    }

    // Training mode: end episode after timeout (30 seconds)
    if (this.trainingMode) {
      this.episodeTimer += delta;
      if (this.episodeTimer >= this.maxEpisodeTime) {
        this.endEpisode();
      }
    }

    // Check if player fell off bottom of screen (death)
    if (this.player.y > GAME_HEIGHT + 50) {
      this.playerDeath('fell');
    }

    // Update HUD displays
    this.scoreText.setText('SCORE: ' + this.score);
    this.livesText.setText('LIVES: ' + this.lives);
  }

  /**
   * Process manual player input (keyboard controls)
   * 
   * Movement:
   * - Left/Right arrows: Move at PLAYER_SPEED (200 px/s)
   * - Space (on ground): Jump with PLAYER_JUMP_VELOCITY (-400)
   * - Space (on vine): Jump off vine
   * - Z: Shoot bubble (with cooldown)
   * - Up/Down (on vine): Climb vine
   * 
   * @private
   */
  updatePlayerInput() {
    // Horizontal movement (left/right arrows)
    if (this.cursors.left.isDown) {
      this.player.body.setVelocityX(-PLAYER_SPEED);
      this.player.setFlipX(true);  // Face left
    } else if (this.cursors.right.isDown) {
      this.player.body.setVelocityX(PLAYER_SPEED);
      this.player.setFlipX(false); // Face right
    } else {
      // Stop horizontal movement when no key pressed
      this.player.body.setVelocityX(0);
    }

    // Jump (Space key)
    if (Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
      // Jump from ground
      if (this.player.body.touching.down || this.player.body.blocked.down) {
        this.player.body.setVelocityY(PLAYER_JUMP_VELOCITY);
        this.audioManager.playSFX('jump');
      } 
      // Jump off vine (releases vine grab)
      else if (this.player.onVine) {
        this.player.onVine = false;
        this.player.body.setVelocityY(PLAYER_JUMP_VELOCITY);
        this.audioManager.playSFX('jump');
      }
    }

    // Shoot bubble (Z key)
    if (Phaser.Input.Keyboard.JustDown(this.zKey)) {
      this.shootBubble();
    }

    // Vine climbing (Up/Down arrows when on vine)
    if (this.player.onVine) {
      if (this.cursors.up.isDown) {
        this.player.body.setVelocityY(-150);  // Climb up
      } else if (this.cursors.down.isDown) {
        this.player.body.setVelocityY(100);   // Climb down
      } else {
        // Hang still on vine
        this.player.body.setVelocityY(0);
      }
    }
  }

  /**
   * Update AI controller - delegates to AIController for decision making
   * AI processes current game state and executes chosen action
   * 
   * @private
   */
  updateAI() {
    const result = this.aiController.update();
    // Result contains action, state, reward for debugging
  }

  /**
   * Update all enemies each frame
   * 
   * Enemy Behavior States:
   * 1. Normal (isTrapped=false): Patrol left-right between boundaries
   *    - Reverses direction at patrolStart/patrolEnd X coordinates
   *    - Flips sprite to face movement direction
   *    - Moves at enemy-specific speed
   * 
   * 2. Trapped (isTrapped=true): Float upward after bubble trap
   *    - Velocity set to -50 px/s (upward)
   *    - Gravity disabled
   *    - Pops when reaching y < 50 (near ceiling)
   * 
   * @private
   */
  updateEnemies() {
    this.enemies.getChildren().forEach(enemy => {
      if (!enemy.active) return;

      if (enemy.isTrapped) {
        // Trapped state: Float upward toward ceiling
        enemy.body.setVelocityY(-50);
        enemy.body.setAllowGravity(false);
        
        // Pop enemy when reaches top of screen
        // This awards bonus points and drops an item
        if (enemy.y < 50) {
          this.popTrappedEnemy(enemy);
        }
      } else {
        // Normal patrol behavior: Move left-right between boundaries
        
        // Reverse direction at patrol boundaries
        if (enemy.x <= enemy.patrolStart) {
          enemy.direction = 1;  // Start moving right
          enemy.setFlipX(false);
        } else if (enemy.x >= enemy.patrolEnd) {
          enemy.direction = -1; // Start moving left
          enemy.setFlipX(true);
        }
        
        // Apply velocity based on direction and enemy speed
        enemy.body.setVelocityX(enemy.speed * enemy.direction);
      }
    });
  }

  /**
   * Update all active bubbles
   * 
   * Bubble Physics:
   * - Bubbles have a limited lifetime (BUBBLE_LIFETIME = 5 seconds)
   * - After lifetime expires, bubble is destroyed
   * - Bubbles float upward slightly each frame (velocity.y decreases by 2)
   * - This creates the characteristic Bubble Bobble arc trajectory
   * 
   * @private
   */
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

  /**
   * Create and launch a bubble projectile from the player
   * 
   * Bubble Mechanics:
   * - Spawns 20 pixels in front of player (based on facing direction)
   * - Initial velocity: BUBBLE_SPEED (300) horizontal, -100 vertical (arc)
   * - No gravity (setAllowGravity(false)) - floats naturally
   * - 500ms cooldown between shots to prevent spam
   * - Bubble group created lazily on first use with collision setup
   * 
   * Collision Setup (first bubble only):
   * - Bubbles overlap enemies → bubbleHitEnemy() traps them
   * - Bubbles collide with platforms/walls (bounce off)
   * 
   * @private
   */
  shootBubble() {
    // Check cooldown (500ms between shots)
    if (this.player.bubbleCooldown > 0) return;

    // Create bubble physics group on first use (lazy initialization)
    // This sets up bubble-enemy overlap and bubble-wall collision
    if (!this.bubbles) {
      this.bubbles = this.physics.add.group();
      // Overlap: bubble touches enemy → trap enemy
      this.physics.add.overlap(this.bubbles, this.enemies, this.bubbleHitEnemy, null, this);
      // Collider: bubble bounces off platforms/walls
      this.physics.add.collider(this.bubbles, this.platforms);
      this.physics.add.collider(this.bubbles, this.walls);
    }

    // Determine spawn position based on player facing direction
    const direction = this.player.flipX ? -1 : 1;
    const bubble = this.bubbles.create(
      this.player.x + (direction * 20),  // Spawn in front of player
      this.player.y,                      // Same Y as player
      'bubble'
    );

    // Configure bubble physics
    bubble.body.setAllowGravity(false);   // Float without falling
    bubble.body.setVelocityX(direction * BUBBLE_SPEED);  // 300 px/s horizontal
    bubble.body.setVelocityY(-100);       // Initial upward arc
    bubble.createdAt = Date.now();        // Track creation time for lifetime

    // Set cooldown (500ms = 30 frames at 60fps)
    this.player.bubbleCooldown = 500;
    
    // Play bubble sound
    this.audioManager.playSFX('bubble');
  }

  /**
   * Handle collision between bubble and enemy
   * 
   * Trapping Algorithm:
   * 1. Check if enemy already trapped (ignore if so)
   * 2. Destroy the bubble on contact
   * 3. Mark enemy as trapped (isTrapped = true)
   * 4. Change enemy texture to 'trapped' visual
   * 5. Disable gravity (enemy floats upward)
   * 6. Award ENEMY_TRAPPED points (50)
   * 7. Increment enemiesDefeatedThisFrame for AI reward
   * 
   * @param {Phaser.Physics.Arcade.Sprite} bubble - The bubble projectile
   * @param {Phaser.Physics.Arcade.Sprite} enemy - The enemy hit
   * @private
   */
  bubbleHitEnemy(bubble, enemy) {
    // Already trapped enemies can't be trapped again
    if (enemy.isTrapped) return;

    // Trap the enemy
    bubble.destroy();
    enemy.isTrapped = true;
    
    // Visual change to trapped state
    enemy.setTexture('trapped');
    enemy.body.setAllowGravity(false);  // Start floating upward
    
    // Award points for trapping
    this.score += POINTS.ENEMY_TRAPPED;  // 50 points
    this.enemiesDefeatedThisFrame++;     // For AI reward calculation
    
    // Play trap sound
    this.audioManager.playSFX('pop');
  }

  /**
   * Pop a trapped enemy when it reaches the top of the screen
   * 
   * Pop Algorithm:
   * 1. Award ENEMY_DEFEATED points (100)
   * 2. Increment enemiesDefeatedThisFrame counter
   * 3. Randomly select item type (food, treasure, or powerup)
   * 4. Spawn item at enemy position (y=100, near ceiling)
   * 5. Item falls with gravity (velocity 100 px/s)
   * 6. Destroy the enemy sprite
   * 
   * Item Drop Rates (equal probability):
   * - Food: 200 points
   * - Treasure: 500 points  
   * - Powerup: 300 points
   * 
   * @param {Phaser.Physics.Arcade.Sprite} enemy - The trapped enemy to pop
   * @private
   */
  popTrappedEnemy(enemy) {
    // Award points for defeating enemy
    this.score += POINTS.ENEMY_DEFEATED;  // 100 points
    this.enemiesDefeatedThisFrame++;      // For AI reward calculation
    
    // Randomly select dropped item type
    const itemTypes = ['food', 'treasure', 'powerup'];
    const itemType = Phaser.Utils.Array.GetRandom(itemTypes);
    const points = itemType === 'food' ? POINTS.FOOD : 
                   itemType === 'treasure' ? POINTS.TREASURE : POINTS.POWERUP;
    
    // Create item that falls from ceiling
    const item = this.items.create(enemy.x, 100, itemType);
    item.points = points;
    item.body.setAllowGravity(true);   // Item falls down
    item.body.setVelocityY(100);       // Fall speed
    
    // Remove the enemy
    enemy.destroy();
  }

  /**
   * Handle collision between player and enemy
   * 
   * Collision Logic:
   * - If player is invincible (recently hit): ignore collision
   * - If enemy is trapped: ignore collision (can't hurt player)
   * - If player is ABOVE enemy (stomp): stun enemy, bounce player, +50 points
   * - Otherwise: player takes damage
   * 
   * Stomp Detection:
   * Uses Phaser's touching flags:
   * - player.body.touching.down: Player's bottom touching something
   * - enemy.body.touching.up: Enemy's top touching something
   * Both true = player landed on enemy's head
   * 
   * @param {Phaser.Physics.Arcade.Sprite} player - The player sprite
   * @param {Phaser.Physics.Arcade.Sprite} enemy - The enemy sprite
   * @private
   */
  playerHitEnemy(player, enemy) {
    // Ignore if player invincible or enemy already trapped
    if (this.invincible || enemy.isTrapped) return;

    // Check if player stomped enemy (landing on top)
    if (player.body.touching.down && enemy.body.touching.up) {
      // Stomp successful: stun enemy, bounce player
      enemy.body.setVelocityX(0);  // Enemy stops moving
      player.body.setVelocityY(PLAYER_JUMP_VELOCITY / 2);  // Small bounce
      this.score += 50;  // Stomp bonus
    } else {
      // Side/bottom collision: player takes damage
      this.playerHit();
    }
  }

  /**
   * Handle collision between player and hazard (spikes)
   * Spikes always deal damage (no stomp mechanic)
   * 
   * @param {Phaser.Physics.Arcade.Sprite} player - The player sprite
   * @param {Phaser.Physics.Arcade.Sprite} hazard - The hazard sprite
   * @private
   */
  playerHitHazard(player, hazard) {
    // Ignore if player is invincible
    if (this.invincible) return;
    this.playerHit();
  }

  /**
   * Process player taking damage
   * 
   * Damage Sequence:
   * 1. Check invincibility (prevent rapid damage)
   * 2. Decrement lives
   * 3. Enable invincibility (2 seconds)
   * 4. Flash effect: alpha oscillates 0.3-1.0 for 1.1 seconds
   * 5. Knockback: upward velocity -200
   * 6. If lives <= 0: trigger death
   * 
   * Invincibility frames prevent damage stacking and give
   * player time to recover after being hit.
   * 
   * @private
   */
  playerHit() {
    if (this.invincible) return;

    this.lives--;
    this.invincible = true;

    // Play damage sound
    this.audioManager.playSFX('damage');

    // Flash effect: player blinks for ~1.1 seconds
    // 10 yoyo cycles * 100ms * 2 (up+down) = 2000ms total
    this.tweens.add({
      targets: this.player,
      alpha: 0.3,          // Flash to 30% opacity
      duration: 100,       // 100ms per half-cycle
      yoyo: true,          // Return to original alpha
      repeat: 10,          // 10 full cycles
      onComplete: () => {
        this.player.alpha = 1;
        this.invincible = false;  // Invincibility ends
      }
    });

    // Knockback: push player upward
    this.player.body.setVelocityY(-200);

    // Check for death
    if (this.lives <= 0) {
      this.playerDeath('hit');
    }
  }

  /**
   * Handle player touching a vine
   * 
   * Vine Grab Logic:
   * - Only grab if player pressing UP or moving upward (jumping into vine)
   * - Sets player.onVine = true (enables climbing in updatePlayerInput)
   * - Stops horizontal movement
   * - Snaps player X to vine X (center on vine)
   * 
   * @param {Phaser.Physics.Arcade.Sprite} player - The player sprite
   * @param {Phaser.Physics.Arcade.Sprite} vine - The vine sprite
   * @private
   */
  playerTouchVine(player, vine) {
    // Only grab vine if pressing up or jumping into it
    if (this.cursors?.up?.isDown || player.body.velocity.y < 0) {
      player.onVine = true;
      player.body.setVelocityX(0);  // Stop horizontal movement
      player.x = vine.x;            // Center on vine
    }
  }

  /**
   * Handle player collecting an item
   * 
   * Collection Logic:
   * 1. Add item.points to score
   * 2. Increment itemsCollectedThisFrame (for AI reward)
   * 3. Destroy item sprite
   * 4. Show floating points popup
   * 
   * @param {Phaser.Physics.Arcade.Sprite} player - The player sprite
   * @param {Phaser.Physics.Arcade.Sprite} item - The collected item
   * @private
   */
  collectItem(player, item) {
    this.score += item.points;
    this.itemsCollectedThisFrame++;  // For AI reward calculation
    item.destroy();

    // Play collect sound
    this.audioManager.playSFX('collect');

    // Show floating "+points" text
    this.showPointsPopup(item.x, item.y, item.points);
  }

  /**
   * Display floating points popup at collection location
   * 
   * Animation:
   * - Text floats upward 30 pixels
   * - Fades out over 1 second
   * - Auto-destroys when complete
   * 
   * @param {number} x - X position for popup
   * @param {number} y - Y position for popup
   * @param {number} points - Points value to display
   * @private
   */
  showPointsPopup(x, y, points) {
    const text = this.add.text(x, y, '+' + points, {
      fontSize: '16px',
      color: '#4ecca3',
      fontFamily: 'monospace'
    }).setOrigin(0.5);

    // Animate: float up and fade out
    this.tweens.add({
      targets: text,
      y: y - 30,       // Float upward
      alpha: 0,        // Fade out
      duration: 1000,  // 1 second
      onComplete: () => text.destroy()
    });
  }

  /**
   * Handle player death
   * 
   * Death Handling:
   * - Training mode: End episode immediately (AI learns from death)
   * - Normal mode: Decrement lives
   *   - If lives > 0: Respawn at starting position
   *   - If lives = 0: Transition to GameOver scene
   * 
   * @param {string} reason - Death cause ('fell' or 'hit')
   * @private
   */
  playerDeath(reason) {
    // Training mode: end episode for AI learning
    if (this.trainingMode) {
      this.endEpisode();
      return;
    }

    this.lives--;
    
    if (this.lives <= 0) {
      // Play game over sound
      this.audioManager.playSFX('gameOver');
      this.audioManager.stopMusic();
      
      // Game over: transition to GameOver scene
      this.scene.start('GameOverScene', {
        score: this.score,
        level: this.level
      });
    } else {
      // Respawn at starting position
      this.player.setPosition(100, 400);
      this.player.body.setVelocity(0, 0);
    }
  }

  /**
   * Toggle pause state
   * 
   * Pause Behavior:
   * - Flips isPaused flag
   * - Shows/hides "PAUSED" overlay text
   * - Pauses/resumes Phaser physics engine
   * - All game objects freeze when paused
   * 
   * @private
   */
  togglePause() {
    this.isPaused = !this.isPaused;
    this.pauseText.setVisible(this.isPaused);
    
    if (this.isPaused) {
      this.physics.pause();  // Freeze all physics
    } else {
      this.physics.resume(); // Resume all physics
    }
  }

  /**
   * End current training episode
   * 
   * Episode End Sequence:
   * 1. Notify AI controller (triggers Q-Learning update)
   * 2. Pass final score to AI for reward calculation
   * 3. Restart scene with same configuration (new episode)
   * 
   * Called when:
   * - Player dies (any reason)
   * - Episode timer expires (30 seconds)
   * 
   * @private
   */
  endEpisode() {
    // Notify AI controller of episode end
    if (this.aiController) {
      this.aiController.onEpisodeEnd(this.score);
    }

    // Restart scene for next episode (preserves AI mode settings)
    this.scene.restart({
      aiMode: this.aiMode,
      trainingMode: this.trainingMode
    });
  }

  /**
   * Clean up when scene shuts down
   * Disables AI controller to prevent memory leaks
   * 
   * @private
   */
  shutdown() {
    // Clean up AI controller
    if (this.aiController) {
      this.aiController.disable();
    }
  }
}

export default PlayScene;