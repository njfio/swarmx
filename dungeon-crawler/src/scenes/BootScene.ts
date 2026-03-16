import Phaser from 'phaser';

export class BootScene extends Phaser.Scene {
  constructor() {
    super({ key: 'BootScene' });
  }

  preload(): void {
    // Create loading bar graphics
    this.createLoadingGraphics();

    // Load placeholder assets (we'll generate sprites programmatically later)
    this.load.on('progress', (value: number) => {
      this.updateLoadingBar(value);
    });

    this.load.on('complete', () => {
      console.log('Asset loading complete');
    });

    // We'll generate sprites programmatically, so just load placeholder data
    this.load.json('gameData', 'assets/data/game.json');
  }

  create(): void {
    // Generate sprite textures programmatically
    this.generateTextures();

    // Generate audio placeholders
    this.generateAudio();

    // Initialize game systems
    this.initializeSystems();

    // Move to menu scene
    this.scene.start('MenuScene');
  }

  private createLoadingGraphics(): void {
    const width = this.cameras.main.width;
    const height = this.cameras.main.height;

    // Loading text
    const loadingText = this.add.text(width / 2, height / 2 - 50, 'Loading...', {
      font: '20px monospace',
      color: '#ffffff',
    });
    loadingText.setOrigin(0.5, 0.5);

    // Progress bar background
    const progressBarBg = this.add.graphics();
    progressBarBg.fillStyle(0x222222, 0.8);
    progressBarBg.fillRect(width / 2 - 160, height / 2, 320, 30);

    // Store for updates
    this.registry.set('progressBarBg', progressBarBg);
    this.registry.set('loadingText', loadingText);
  }

  private updateLoadingBar(progress: number): void {
    const progressBarBg = this.registry.get('progressBarBg') as Phaser.GameObjects.Graphics;
    if (progressBarBg) {
      progressBarBg.clear();
      progressBarBg.fillStyle(0x222222, 0.8);
      progressBarBg.fillRect(
        this.cameras.main.width / 2 - 160,
        this.cameras.main.height / 2,
        320,
        30
      );
      progressBarBg.fillStyle(0x667eea, 1);
      progressBarBg.fillRect(
        this.cameras.main.width / 2 - 155,
        this.cameras.main.height / 2 + 5,
        310 * progress,
        20
      );
    }
  }

  private generateTextures(): void {
    // Generate player sprite
    this.generatePlayerTexture();
    
    // Generate enemy sprites
    this.generateEnemyTextures();
    
    // Generate item sprites
    this.generateItemTextures();
    
    // Generate tile sprites
    this.generateTileTextures();
    
    // Generate UI elements
    this.generateUITextures();
    
    // Generate projectile sprites
    this.generateProjectileTextures();

    console.log('All textures generated');
  }

  private generatePlayerTexture(): void {
    // Create a simple ninja character
    const graphics = this.make.graphics({ x: 0, y: 0 });
    
    // Body (dark blue/black)
    graphics.fillStyle(0x1a1a4a);
    graphics.fillRect(8, 8, 16, 20);
    
    // Head
    graphics.fillStyle(0x2a2a6a);
    graphics.fillRect(10, 2, 12, 10);
    
    // Mask/face covering
    graphics.fillStyle(0x333366);
    graphics.fillRect(10, 6, 12, 4);
    
    // Eyes
    graphics.fillStyle(0xff3333);
    graphics.fillRect(12, 6, 2, 2);
    graphics.fillRect(18, 6, 2, 2);
    
    // Belt
    graphics.fillStyle(0x884422);
    graphics.fillRect(8, 18, 16, 3);
    
    // Legs
    graphics.fillStyle(0x1a1a4a);
    graphics.fillRect(8, 21, 6, 10);
    graphics.fillRect(18, 21, 6, 10);
    
    // Feet
    graphics.fillStyle(0x222233);
    graphics.fillRect(6, 28, 8, 4);
    graphics.fillRect(18, 28, 8, 4);

    graphics.generateTexture('player', 32, 32);
    graphics.destroy();

    // Create player attack frames
    this.generatePlayerAttackTextures();
  }

  private generatePlayerAttackTextures(): void {
    // Melee attack frame (sword swing)
    const graphics = this.make.graphics({ x: 0, y: 0 });
    
    // Body
    graphics.fillStyle(0x1a1a4a);
    graphics.fillRect(8, 8, 16, 20);
    
    // Head
    graphics.fillStyle(0x2a2a6a);
    graphics.fillRect(10, 2, 12, 10);
    
    // Eyes
    graphics.fillStyle(0xff3333);
    graphics.fillRect(12, 6, 2, 2);
    graphics.fillRect(18, 6, 2, 2);
    
    // Extended arm with sword
    graphics.fillStyle(0x333366);
    graphics.fillRect(20, 10, 12, 4);
    
    // Sword blade
    graphics.fillStyle(0xcccccc);
    graphics.fillRect(28, 8, 8, 2);
    graphics.fillRect(32, 6, 4, 6);
    
    // Sword handle
    graphics.fillStyle(0x663311);
    graphics.fillRect(26, 10, 4, 2);

    graphics.generateTexture('player_attack', 40, 32);
    graphics.destroy();
  }

  private generateEnemyTextures(): void {
    // Slime enemy (green blob)
    const slime = this.make.graphics({ x: 0, y: 0 });
    slime.fillStyle(0x22aa44);
    slime.fillEllipse(16, 20, 24, 16);
    slime.fillStyle(0x33cc55);
    slime.fillEllipse(16, 16, 20, 14);
    slime.fillStyle(0x111111);
    slime.fillRect(10, 14, 3, 3);
    slime.fillRect(19, 14, 3, 3);
    slime.generateTexture('enemy_slime', 32, 32);
    slime.destroy();

    // Skeleton enemy
    const skeleton = this.make.graphics({ x: 0, y: 0 });
    // Skull
    skeleton.fillStyle(0xdddddd);
    skeleton.fillRect(8, 2, 16, 12);
    skeleton.fillStyle(0x111111);
    skeleton.fillRect(10, 6, 4, 4);
    skeleton.fillRect(18, 6, 4, 4);
    skeleton.fillRect(13, 10, 6, 2);
    // Spine
    skeleton.fillStyle(0xcccccc);
    skeleton.fillRect(14, 14, 4, 8);
    // Ribs
    skeleton.fillRect(8, 16, 16, 2);
    skeleton.fillRect(8, 20, 16, 2);
    // Arms
    skeleton.fillRect(4, 16, 4, 8);
    skeleton.fillRect(24, 16, 4, 8);
    // Legs
    skeleton.fillRect(10, 24, 4, 8);
    skeleton.fillRect(18, 24, 4, 8);
    skeleton.generateTexture('enemy_skeleton', 32, 32);
    skeleton.destroy();

    // Demon enemy (red creature)
    const demon = this.make.graphics({ x: 0, y: 0 });
    // Body
    demon.fillStyle(0x881111);
    demon.fillRect(6, 8, 20, 18);
    // Head
    demon.fillStyle(0xaa2222);
    demon.fillRect(8, 2, 16, 10);
    // Horns
    demon.fillStyle(0x444444);
    demon.fillRect(6, 0, 4, 6);
    demon.fillRect(22, 0, 4, 6);
    // Eyes
    demon.fillStyle(0xffff00);
    demon.fillRect(10, 6, 4, 2);
    demon.fillRect(18, 6, 4, 2);
    // Mouth
    demon.fillStyle(0x111111);
    demon.fillRect(12, 10, 8, 2);
    // Claws
    demon.fillStyle(0x333333);
    demon.fillRect(2, 14, 4, 6);
    demon.fillRect(26, 14, 4, 6);
    // Legs
    demon.fillStyle(0x881111);
    demon.fillRect(8, 26, 6, 6);
    demon.fillRect(18, 26, 6, 6);
    demon.generateTexture('enemy_demon', 32, 32);
    demon.destroy();

    // Boss enemy (large demon lord)
    const boss = this.make.graphics({ x: 0, y: 0 });
    // Large body
    boss.fillStyle(0x550000);
    boss.fillRect(12, 16, 40, 36);
    // Head
    boss.fillStyle(0x771111);
    boss.fillRect(16, 4, 32, 18);
    // Crown/horns
    boss.fillStyle(0xffaa00);
    boss.fillRect(14, 0, 6, 8);
    boss.fillRect(24, -4, 4, 10);
    boss.fillRect(36, -4, 4, 10);
    boss.fillRect(44, 0, 6, 8);
    // Eyes (glowing)
    boss.fillStyle(0xff0000);
    boss.fillRect(20, 10, 6, 4);
    boss.fillRect(38, 10, 6, 4);
    // Mouth
    boss.fillStyle(0x000000);
    boss.fillRect(24, 16, 16, 4);
    // Teeth
    boss.fillStyle(0xffffff);
    boss.fillRect(26, 16, 2, 2);
    boss.fillRect(32, 16, 2, 2);
    boss.fillRect(38, 16, 2, 2);
    // Arms
    boss.fillStyle(0x550000);
    boss.fillRect(0, 20, 12, 24);
    boss.fillRect(52, 20, 12, 24);
    // Claws
    boss.fillStyle(0x333333);
    boss.fillRect(0, 40, 4, 8);
    boss.fillRect(4, 44, 4, 4);
    boss.fillRect(56, 40, 4, 8);
    boss.fillRect(60, 44, 4, 4);
    // Legs
    boss.fillRect(16, 52, 12, 12);
    boss.fillRect(36, 52, 12, 12);
    boss.generateTexture('enemy_boss', 64, 64);
    boss.destroy();
  }

  private generateItemTextures(): void {
    // Health potion (red bottle)
    const healthPotion = this.make.graphics({ x: 0, y: 0 });
    healthPotion.fillStyle(0x333333);
    healthPotion.fillRect(10, 2, 4, 4);
    healthPotion.fillStyle(0xdddddd);
    healthPotion.fillRect(8, 6, 8, 4);
    healthPotion.fillStyle(0xff2222);
    healthPotion.fillRect(6, 10, 12, 18);
    healthPotion.fillStyle(0xff4444);
    healthPotion.fillRect(8, 12, 8, 14);
    healthPotion.fillStyle(0xffffff);
    healthPotion.fillRect(10, 16, 4, 2);
    healthPotion.generateTexture('item_health_potion', 24, 32);
    healthPotion.destroy();

    // Shuriken pack
    const shurikenPack = this.make.graphics({ x: 0, y: 0 });
    // Pouch
    shurikenPack.fillStyle(0x885533);
    shurikenPack.fillRect(4, 8, 24, 20);
    shurikenPack.fillStyle(0x996644);
    shurikenPack.fillRect(6, 10, 20, 16);
    // Shuriken sticking out
    shurikenPack.fillStyle(0xaaaaaa);
    shurikenPack.fillRect(14, 0, 4, 12);
    shurikenPack.fillRect(8, 4, 16, 4);
    // Strap
    shurikenPack.fillStyle(0x664422);
    shurikenPack.fillRect(10, 6, 12, 4);
    shurikenPack.generateTexture('item_shuriken_pack', 32, 32);
    shurikenPack.destroy();

    // Power up (glowing orb)
    const powerUp = this.make.graphics({ x: 0, y: 0 });
    powerUp.fillStyle(0x4444ff);
    powerUp.fillCircle(16, 16, 12);
    powerUp.fillStyle(0x6666ff);
    powerUp.fillCircle(16, 16, 8);
    powerUp.fillStyle(0xaaaaff);
    powerUp.fillCircle(16, 16, 4);
    powerUp.fillStyle(0xffffff);
    powerUp.fillRect(14, 10, 4, 4);
    powerUp.generateTexture('item_power_up', 32, 32);
    powerUp.destroy();

    // Speed boost (boot)
    const speedBoost = this.make.graphics({ x: 0, y: 0 });
    speedBoost.fillStyle(0x44aa44);
    speedBoost.fillRect(6, 4, 16, 20);
    speedBoost.fillStyle(0x55bb55);
    speedBoost.fillRect(4, 20, 20, 8);
    speedBoost.fillStyle(0x338833);
    speedBoost.fillRect(8, 8, 4, 12);
    speedBoost.generateTexture('item_speed_boost', 28, 28);
    speedBoost.destroy();
  }

  private generateTileTextures(): void {
    // Floor tile
    const floor = this.make.graphics({ x: 0, y: 0 });
    floor.fillStyle(0x3a3a4a);
    floor.fillRect(0, 0, 32, 32);
    floor.fillStyle(0x4a4a5a);
    floor.fillRect(2, 2, 13, 13);
    floor.fillRect(17, 17, 13, 13);
    floor.lineStyle(1, 0x2a2a3a);
    floor.strokeRect(0, 0, 32, 32);
    floor.generateTexture('tile_floor', 32, 32);
    floor.destroy();

    // Wall tile
    const wall = this.make.graphics({ x: 0, y: 0 });
    wall.fillStyle(0x5a4a3a);
    wall.fillRect(0, 0, 32, 32);
    wall.fillStyle(0x6a5a4a);
    wall.fillRect(2, 2, 28, 12);
    wall.fillRect(2, 18, 28, 12);
    wall.lineStyle(2, 0x4a3a2a);
    wall.strokeRect(1, 1, 30, 15);
    wall.strokeRect(1, 16, 30, 15);
    wall.fillStyle(0x3a2a1a);
    wall.fillRect(0, 15, 32, 2);
    wall.generateTexture('tile_wall', 32, 32);
    wall.destroy();

    // Door tile
    const door = this.make.graphics({ x: 0, y: 0 });
    door.fillStyle(0x5a3a1a);
    door.fillRect(4, 0, 24, 32);
    door.fillStyle(0x6a4a2a);
    door.fillRect(6, 2, 20, 28);
    door.fillStyle(0x886644);
    door.fillCircle(22, 16, 3);
    door.lineStyle(2, 0x3a2a0a);
    door.strokeRect(4, 0, 24, 32);
    door.generateTexture('tile_door', 32, 32);
    door.destroy();

    // Stairs tile
    const stairs = this.make.graphics({ x: 0, y: 0 });
    stairs.fillStyle(0x4a4a5a);
    stairs.fillRect(0, 0, 32, 32);
    stairs.fillStyle(0x5a5a6a);
    for (let i = 0; i < 4; i++) {
      stairs.fillRect(4 + i * 2, 4 + i * 7, 24 - i * 4, 6);
    }
    stairs.lineStyle(1, 0x3a3a4a);
    stairs.strokeRect(0, 0, 32, 32);
    stairs.generateTexture('tile_stairs', 32, 32);
    stairs.destroy();

    // Treasure chest
    const chest = this.make.graphics({ x: 0, y: 0 });
    chest.fillStyle(0x885522);
    chest.fillRect(4, 12, 24, 16);
    chest.fillStyle(0x996633);
    chest.fillRect(6, 14, 20, 12);
    chest.fillStyle(0xffaa00);
    chest.fillRect(14, 14, 4, 8);
    chest.fillRect(12, 16, 8, 4);
    chest.lineStyle(2, 0x664411);
    chest.strokeRect(4, 12, 24, 16);
    chest.generateTexture('tile_chest', 32, 32);
    chest.destroy();
  }

  private generateUITextures(): void {
    // Health bar background
    const healthBarBg = this.make.graphics({ x: 0, y: 0 });
    healthBarBg.fillStyle(0x222222);
    healthBarBg.fillRect(0, 0, 64, 8);
    healthBarBg.lineStyle(1, 0x444444);
    healthBarBg.strokeRect(0, 0, 64, 8);
    healthBarBg.generateTexture('ui_health_bar_bg', 64, 8);
    healthBarBg.destroy();

    // Health bar fill
    const healthBarFill = this.make.graphics({ x: 0, y: 0 });
    healthBarFill.fillStyle(0x44ff44);
    healthBarFill.fillRect(0, 0, 62, 6);
    healthBarFill.generateTexture('ui_health_bar_fill', 62, 6);
    healthBarFill.destroy();

    // Button
    const button = this.make.graphics({ x: 0, y: 0 });
    button.fillStyle(0x4a4a6a);
    button.fillRect(0, 0, 200, 50);
    button.fillStyle(0x5a5a7a);
    button.fillRect(2, 2, 196, 46);
    button.lineStyle(2, 0x6a6a8a);
    button.strokeRect(0, 0, 200, 50);
    button.generateTexture('ui_button', 200, 50);
    button.destroy();

    // Minimap background
    const minimapBg = this.make.graphics({ x: 0, y: 0 });
    minimapBg.fillStyle(0x000000, 0.7);
    minimapBg.fillRect(0, 0, 150, 150);
    minimapBg.lineStyle(2, 0x444444);
    minimapBg.strokeRect(0, 0, 150, 150);
    minimapBg.generateTexture('ui_minimap_bg', 150, 150);
    minimapBg.destroy();
  }

  private generateProjectileTextures(): void {
    // Shuriken
    const shuriken = this.make.graphics({ x: 0, y: 0 });
    shuriken.fillStyle(0xaaaaaa);
    // Main star shape
    shuriken.fillRect(6, 6, 4, 20);
    shuriken.fillRect(22, 6, 4, 20);
    shuriken.fillRect(6, 6, 20, 4);
    shuriken.fillRect(6, 22, 20, 4);
    // Center
    shuriken.fillStyle(0x888888);
    shuriken.fillCircle(16, 16, 4);
    // Sharp points
    shuriken.fillStyle(0xcccccc);
    shuriken.fillRect(14, 0, 4, 4);
    shuriken.fillRect(14, 28, 4, 4);
    shuriken.fillRect(0, 14, 4, 4);
    shuriken.fillRect(28, 14, 4, 4);
    shuriken.generateTexture('projectile_shuriken', 32, 32);
    shuriken.destroy();

    // Enemy projectile (fireball)
    const fireball = this.make.graphics({ x: 0, y: 0 });
    fireball.fillStyle(0xff4400);
    fireball.fillCircle(12, 12, 10);
    fireball.fillStyle(0xff8800);
    fireball.fillCircle(12, 12, 6);
    fireball.fillStyle(0xffff00);
    fireball.fillCircle(12, 12, 3);
    fireball.generateTexture('projectile_fireball', 24, 24);
    fireball.destroy();
  }

  private generateAudio(): void {
    // Create silent audio buffers as placeholders
    // Real audio would be loaded from files
    const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
    
    // We'll generate simple beep sounds programmatically when needed
    this.registry.set('audioContext', audioContext);
    
    console.log('Audio system initialized');
  }

  private initializeSystems(): void {
    // Initialize game configuration from registry
    const gameConfig = this.registry.get('gameConfig');
    if (!gameConfig) {
      this.registry.set('gameConfig', {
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
      });
    }

    console.log('Game systems initialized');
  }
}
