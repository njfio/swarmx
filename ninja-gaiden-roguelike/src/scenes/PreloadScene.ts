/**
 * PreloadScene - Loading screen shown after asset generation
 * 
 * This scene handles:
 * 1. Loading any external assets (audio files, fonts, etc.)
 * 2. Displaying a polished loading screen with progress indication
 * 3. Fading transition to the menu scene
 * 4. Initializing the audio system
 * 
 * @module scenes/PreloadScene
 */

import Phaser from 'phaser';
import { GAME_CONFIG } from '../config/game.config';

/**
 * Asset loading phases
 */
enum LoadPhase {
  AUDIO = 'audio',
  FONTS = 'fonts',
  DATA = 'data',
  FINALIZE = 'finalize',
  COMPLETE = 'complete',
}

/**
 * PreloadScene - Second scene in the game lifecycle
 */
export class PreloadScene extends Phaser.Scene {
  /** Current loading phase */
  private currentPhase: LoadPhase = LoadPhase.AUDIO;
  
  /** Progress percentage (0-100) */
  private loadProgress: number = 0;
  
  /** Phase text display */
  private phaseText!: Phaser.GameObjects.Text;
  
  /** Progress percentage text */
  private progressText!: Phaser.GameObjects.Text;
  
  /** Loading bar graphics */
  private loadingBar!: Phaser.GameObjects.Graphics;
  
  /** Loading bar background */
  private loadingBarBg!: Phaser.GameObjects.Graphics;
  
  /** Loading bar border */
  private loadingBarBorder!: Phaser.GameObjects.Graphics;
  
  /** Skip button for fast loading */
  private skipButton!: Phaser.GameObjects.Text;
  
  /** Whether to skip animations */
  private skipAnimations: boolean = false;
  
  /** Fade overlay for transition */
  private fadeOverlay!: Phaser.GameObjects.Rectangle;
  
  /** Animated ninja sprite */
  private ninjaSprite!: Phaser.GameObjects.Sprite;
  
  /** Smoke particles */
  private smokeEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;

  constructor() {
    super({ key: 'PreloadScene' });
  }

  /**
   * Preload - Load external assets
   */
  preload(): void {
    this.createLoadingUI();
    this.setPhase(LoadPhase.AUDIO);
    
    // Load audio files (if they exist)
    this.loadAudioAssets();
    
    // Load any additional data files
    this.loadDataAssets();
    
    // Set up load progress events
    this.setupLoadEvents();
  }

  /**
   * Create - Transition to menu after loading
   */
  create(): void {
    // Hide the HTML loading screen
    this.hideHTMLLoadingScreen();
    
    // Mark as complete
    this.setPhase(LoadPhase.COMPLETE);
    this.updateProgress(100);
    
    // Wait a moment then transition
    const delay = this.skipAnimations ? 100 : 800;
    this.time.delayedCall(delay, () => {
      this.transitionToMenu();
    });
  }

  /**
   * Update loop - smooth animations
   */
  update(_time: number, delta: number): void {
    // Animate loading bar smoothly
    if (this.loadingBar) {
      this.animateLoadingBar(delta);
    }
    
    // Animate ninja sprite
    if (this.ninjaSprite) {
      this.animateNinja(delta);
    }
  }

  // ==================== Loading UI ====================

  /**
   * Create the loading screen UI elements
   */
  private createLoadingUI(): void {
    const centerX = this.cameras.main.centerX;
    const centerY = this.cameras.main.centerY;
    
    // Background
    const bg = this.add.rectangle(centerX, centerY, 800, 600, 0x0a0a0a);
    
    // Decorative background pattern
    this.createBackgroundPattern();
    
    // Title section
    this.add.text(centerX, centerY - 180, 'NINJA GAIDEN', {
      fontSize: '48px',
      color: '#c0392b',
      fontFamily: '"Press Start 2P", monospace',
    }).setOrigin(0.5);
    
    this.add.text(centerX, centerY - 130, 'ROGUELIKE', {
      fontSize: '32px',
      color: '#ffffff',
      fontFamily: '"Press Start 2P", monospace',
    }).setOrigin(0.5);
    
    // Subtitle
    this.add.text(centerX, centerY - 80, 'AI Dungeon Crawler', {
      fontSize: '12px',
      color: '#666666',
      fontFamily: '"Press Start 2P", monospace',
    }).setOrigin(0.5);
    
    // Create animated ninja
    this.createNinjaSprite(centerX, centerY - 20);
    
    // Loading bar background
    this.loadingBarBg = this.add.graphics();
    this.loadingBarBg.fillStyle(0x1a1a2e, 1);
    this.loadingBarBg.fillRect(centerX - 160, centerY + 60, 320, 24);
    
    // Loading bar border
    this.loadingBarBorder = this.add.graphics();
    this.loadingBarBorder.lineStyle(2, 0x4a4a6a, 1);
    this.loadingBarBorder.strokeRect(centerX - 162, centerY + 58, 324, 28);
    
    // Loading bar fill
    this.loadingBar = this.add.graphics();
    
    // Phase text
    this.phaseText = this.add.text(centerX, centerY + 100, 'Loading...', {
      fontSize: '12px',
      color: '#888888',
      fontFamily: '"Press Start 2P", monospace',
    }).setOrigin(0.5);
    
    // Progress text
    this.progressText = this.add.text(centerX + 180, centerY + 72, '0%', {
      fontSize: '10px',
      color: '#4a90d9',
      fontFamily: '"Press Start 2P", monospace',
    }).setOrigin(0.5);
    
    // Tips section
    this.createTipsSection(centerX, centerY + 150);
    
    // Skip button
    this.createSkipButton(centerX, centerY + 220);
    
    // Version info
    this.add.text(centerX, centerY + 260, 'v1.0.0 | Phaser 3.60', {
      fontSize: '8px',
      color: '#444444',
      fontFamily: '"Press Start 2P", monospace',
    }).setOrigin(0.5);
    
    // Fade overlay for transition
    this.fadeOverlay = this.add.rectangle(centerX, centerY, 800, 600, 0x000000, 0);
    this.fadeOverlay.setDepth(1000);
  }

  /**
   * Create decorative background pattern
   */
  private createBackgroundPattern(): void {
    const graphics = this.add.graphics();
    graphics.setDepth(-1);
    
    // Grid pattern
    graphics.lineStyle(1, 0x1a1a2e, 0.3);
    for (let x = 0; x < 800; x += 40) {
      graphics.lineBetween(x, 0, x, 600);
    }
    for (let y = 0; y < 600; y += 40) {
      graphics.lineBetween(0, y, 800, y);
    }
    
    // Decorative corners
    graphics.lineStyle(2, 0xc0392b, 0.5);
    // Top-left
    graphics.lineBetween(20, 20, 80, 20);
    graphics.lineBetween(20, 20, 20, 80);
    // Top-right
    graphics.lineBetween(720, 20, 780, 20);
    graphics.lineBetween(780, 20, 780, 80);
    // Bottom-left
    graphics.lineBetween(20, 580, 20, 520);
    graphics.lineBetween(20, 580, 80, 580);
    // Bottom-right
    graphics.lineBetween(720, 580, 780, 580);
    graphics.lineBetween(780, 520, 780, 580);
  }

  /**
   * Create animated ninja sprite
   */
  private createNinjaSprite(x: number, y: number): void {
    // Use existing player idle sprite if available
    if (this.textures.exists('player_idle')) {
      this.ninjaSprite = this.add.sprite(x, y, 'player_idle');
      this.ninjaSprite.setScale(3);
      this.ninjaSprite.play('player_idle');
    } else {
      // Fallback: create a simple ninja shape
      const graphics = this.add.graphics();
      graphics.fillStyle(0x2a2a3a, 1);
      graphics.fillRect(x - 12, y - 16, 24, 32);
      graphics.fillStyle(0xffcc99, 1);
      graphics.fillRect(x - 8, y - 24, 16, 12);
      graphics.fillStyle(0x333333, 1);
      graphics.fillRect(x - 8, y - 18, 16, 4);
      graphics.destroy();
    }
  }

  /**
   * Create tips section
   */
  private createTipsSection(x: number, y: number): void {
    const tips = [
      '⚔️ Chain attacks for devastating combos',
      '🏃 Wall jump to reach hidden areas',
      '⭐ Collect power-ups for temporary boosts',
      '🤖 Press F1 to toggle AI learning mode',
      '💾 Game auto-saves on each floor',
    ];
    
    const tipIndex = Math.floor(Math.random() * tips.length);
    
    this.add.text(x, y, 'TIP:', {
      fontSize: '10px',
      color: '#f1c40f',
      fontFamily: '"Press Start 2P", monospace',
    }).setOrigin(0.5);
    
    this.add.text(x, y + 20, tips[tipIndex], {
      fontSize: '8px',
      color: '#666666',
      fontFamily: '"Press Start 2P", monospace',
      wordWrap: { width: 400 },
      align: 'center',
    }).setOrigin(0.5);
  }

  /**
   * Create skip button
   */
  private createSkipButton(x: number, y: number): void {
    this.skipButton = this.add.text(x, y, '[ Press SPACE to skip ]', {
      fontSize: '10px',
      color: '#4a4a6a',
      fontFamily: '"Press Start 2P", monospace',
    }).setOrigin(0.5);
    
    this.skipButton.setInteractive({ useHandCursor: true });
    this.skipButton.on('pointerover', () => {
      this.skipButton.setColor('#6a6a8a');
    });
    this.skipButton.on('pointerout', () => {
      this.skipButton.setColor('#4a4a6a');
    });
    this.skipButton.on('pointerdown', () => {
      this.skipLoading();
    });
    
    // Keyboard shortcut
    this.input.keyboard?.once('keydown-SPACE', () => {
      this.skipLoading();
    });
    
    // Blink animation
    this.tweens.add({
      targets: this.skipButton,
      alpha: 0.5,
      duration: 500,
      yoyo: true,
      repeat: -1,
    });
  }

  // ==================== Asset Loading ====================

  /**
   * Load audio assets
   */
  private loadAudioAssets(): void {
    // Audio files would be loaded here
    // For now, we'll generate audio programmatically in the AudioManager
    
    // Example of how external audio would be loaded:
    // this.load.audio('bgm_cave', 'assets/audio/bgm_cave.mp3');
    // this.load.audio('sfx_attack', 'assets/audio/sfx_attack.wav');
    // this.load.audio('sfx_jump', 'assets/audio/sfx_jump.wav');
    
    console.log('[Preload] Audio assets would be loaded here');
  }

  /**
   * Load data assets (JSON configs, etc.)
   */
  private loadDataAssets(): void {
    // Data files would be loaded here
    // Example:
    // this.load.json('enemyData', 'data/enemies.json');
    // this.load.json('itemData', 'data/items.json');
    
    console.log('[Preload] Data assets would be loaded here');
  }

  /**
   * Set up load progress events
   */
  private setupLoadEvents(): void {
    // Progress event
    this.load.on('progress', (value: number) => {
      this.updateProgress(value * 100);
    });
    
    // File complete event
    this.load.on('filecomplete', (key: string) => {
      console.log(`[Preload] Loaded: ${key}`);
    });
    
    // Load complete event
    this.load.on('complete', () => {
      this.setPhase(LoadPhase.FINALIZE);
    });
    
    // Error handling
    this.load.on('loaderror', (file: Phaser.Loader.File) => {
      console.warn(`[Preload] Failed to load: ${file.key}`);
    });
  }

  // ==================== Animation ====================

  /**
   * Animate the loading bar smoothly
   */
  private animateLoadingBar(delta: number): void {
    const centerX = this.cameras.main.centerX;
    const centerY = this.cameras.main.centerY;
    
    const targetWidth = (this.loadProgress / 100) * 320;
    const currentWidth = this.loadingBar.width || 0;
    
    if (Math.abs(targetWidth - currentWidth) > 1) {
      const newWidth = Phaser.Math.Linear(currentWidth, targetWidth, delta * 0.01);
      
      this.loadingBar.clear();
      
      // Gradient effect
      const gradient = this.loadingBar;
      gradient.fillStyle(0xc0392b, 1);
      gradient.fillRect(centerX - 160, centerY + 60, newWidth, 24);
      
      // Shine effect
      gradient.fillStyle(0xe74c3c, 0.5);
      gradient.fillRect(centerX - 160, centerY + 60, newWidth, 8);
      
      // Update progress text
      if (this.progressText) {
        this.progressText.setText(`${Math.floor(this.loadProgress)}%`);
      }
    }
  }

  /**
   * Animate the ninja sprite
   */
  private animateNinja(delta: number): void {
    if (!this.ninjaSprite) return;
    
    // Breathing animation
    const time = this.time.now;
    const breathe = Math.sin(time * 0.003) * 2;
    this.ninjaSprite.y = this.cameras.main.centerY - 20 + breathe;
  }

  // ==================== Phase Management ====================

  /**
   * Set the current loading phase
   */
  private setPhase(phase: LoadPhase): void {
    this.currentPhase = phase;
    
    if (this.phaseText) {
      const phaseNames: Record<LoadPhase, string> = {
        [LoadPhase.AUDIO]: 'Loading audio...',
        [LoadPhase.FONTS]: 'Loading fonts...',
        [LoadPhase.DATA]: 'Loading game data...',
        [LoadPhase.FINALIZE]: 'Finalizing...',
        [LoadPhase.COMPLETE]: 'Ready!',
      };
      this.phaseText.setText(phaseNames[phase]);
    }
  }

  /**
   * Update the loading progress
   */
  private updateProgress(percent: number): void {
    this.loadProgress = Math.min(100, Math.max(0, percent));
  }

  /**
   * Skip loading animations
   */
  private skipLoading(): void {
    this.skipAnimations = true;
    this.transitionToMenu();
  }

  // ==================== Transition ====================

  /**
   * Transition to the menu scene with fade effect
   */
  private transitionToMenu(): void {
    // Fade out effect
    this.tweens.add({
      targets: this.fadeOverlay,
      alpha: 1,
      duration: this.skipAnimations ? 100 : 500,
      ease: 'Power2',
      onComplete: () => {
        // Hide HTML loading screen
        this.hideHTMLLoadingScreen();
        
        // Start menu scene
        this.scene.start('MenuScene');
      },
    });
  }

  /**
   * Hide the HTML loading screen
   */
  private hideHTMLLoadingScreen(): void {
    const loadingScreen = document.getElementById('loading-screen');
    if (loadingScreen) {
      loadingScreen.style.transition = 'opacity 0.5s';
      loadingScreen.style.opacity = '0';
      
      setTimeout(() => {
        loadingScreen.style.display = 'none';
      }, 500);
    }
    
    const loadingText = document.getElementById('loading-text');
    if (loadingText) {
      loadingText.style.display = 'none';
    }
  }
}
