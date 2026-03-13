import Phaser from 'phaser';
import { GameConfig } from '../config';
import { SpriteGenerator } from '../graphics/SpriteGenerator';
import { registerAnimationManager, getAnimationManager } from '../graphics/AnimationManager';

export class BootScene extends Phaser.Scene {
  constructor() {
    super({ key: 'BootScene' });
  }

  preload() {
    // Create loading bar
    this.createLoadingBar();
    
    // Generate all sprites procedurally
    this.load.on('progress', (value) => {
      this.progressBar.setScale(value, 1);
    });
  }

  create() {
    // Generate all game sprites
    this.generateSprites();
    
    // Initialize AnimationManager and register all animations
    this.initializeAnimations();
    
    // Move to menu scene
    this.scene.start('MenuScene');
  }

  createLoadingBar() {
    const width = 400;
    const height = 30;
    const x = (GameConfig.width - width) / 2;
    const y = (GameConfig.height - height) / 2;

    // Background
    this.add.rectangle(x, y, width, height, 0x333333).setOrigin(0);
    
    // Progress bar
    this.progressBar = this.add.rectangle(x + 2, y + 2, 0, height - 4, 0xe94560).setOrigin(0);
    
    // Loading text
    this.add.text(GameConfig.width / 2, y - 30, 'LOADING...', {
      fontSize: '24px',
      color: '#e94560',
      fontFamily: 'monospace'
    }).setOrigin(0.5);
  }

  generateSprites() {
    const generator = new SpriteGenerator(this);
    
    console.log('Generating game sprites...');
    
    // Generate player sprites
    generator.generatePlayerSprites();
    
    // Generate enemy sprites (melee, ranged, flying, boss)
    generator.generateEnemySprites();
    
    // Generate item sprites
    generator.generateItemSprites();
    
    // Generate tile/platform sprites
    generator.generateTileSprites();
    
    // Generate particle textures (required for particle effects)
    generator.generateParticleTextures();
    
    // Generate specialized particle textures (optional enhancements)
    generator.generateSpecializedParticles();
    
    // Generate UI elements
    generator.generateUISprites();
    
    console.log('Sprite generation complete');
  }

  initializeAnimations() {
    // Create and register AnimationManager in scene registry
    const animationManager = registerAnimationManager(this);
    
    // Register all animations from AnimationConfig
    animationManager.registerAllAnimations(this.anims);
    
    console.log('Animation system initialized with', 
      animationManager.registeredAnimations.size, 'animations');
  }
}
