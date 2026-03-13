/**
 * Main Entry Point for Ninja Gaiden Roguelike
 * 
 * This file initializes the Phaser game engine with our configuration
 * and registers all scenes. The game starts with the BootScene which
 * handles asset generation and loading.
 */

import Phaser from 'phaser';
import { GAME_CONFIG } from './config/game.config';

// Import available scenes
import { BootScene } from './scenes/BootScene';
import { PreloadScene } from './scenes/PreloadScene';

// Placeholder scenes for missing implementations
class MenuScene extends Phaser.Scene {
  constructor() { super({ key: 'MenuScene' }); }
  create() {
    // Simple menu placeholder
    this.add.text(400, 200, 'NINJA GAIDEN ROGUELIKE', { 
      fontSize: '32px', 
      color: '#fff',
      fontFamily: 'monospace'
    }).setOrigin(0.5);
    
    this.add.text(400, 300, 'Press SPACE to Start', { 
      fontSize: '18px', 
      color: '#888',
      fontFamily: 'monospace'
    }).setOrigin(0.5);
    
    this.add.text(400, 350, 'Press F1 for AI Mode', { 
      fontSize: '14px', 
      color: '#666',
      fontFamily: 'monospace'
    }).setOrigin(0.5);
    
    this.input.keyboard?.once('keydown-SPACE', () => {
      this.scene.start('GameScene');
    });
  }
}

class GameScene extends Phaser.Scene {
  constructor() { super({ key: 'GameScene' }); }
  create() {
    this.add.text(400, 300, 'Game Loading...', { 
      fontSize: '24px', 
      color: '#fff',
      fontFamily: 'monospace'
    }).setOrigin(0.5);
  }
}

class GameOverScene extends Phaser.Scene {
  constructor() { super({ key: 'GameOverScene' }); }
  create() {
    this.add.text(400, 300, 'Game Over', { 
      fontSize: '32px', 
      color: '#f00',
      fontFamily: 'monospace'
    }).setOrigin(0.5);
  }
}

class AIDashboardScene extends Phaser.Scene {
  constructor() { super({ key: 'AIDashboardScene' }); }
  create() {
    this.add.text(400, 300, 'AI Dashboard', { 
      fontSize: '24px', 
      color: '#0ff',
      fontFamily: 'monospace'
    }).setOrigin(0.5);
  }
}

/**
 * Extended game configuration with scene list
 * 
 * Scene order matters - they execute in this sequence:
 * 1. BootScene - Initialize game systems, generate assets
 * 2. PreloadScene - Show loading screen while assets prepare
 * 3. MenuScene - Main menu with options
 * 4. GameScene - Core gameplay
 * 5. GameOverScene - End game screen
 * 6. AIDashboardScene - AI learning metrics display
 */
const gameConfig: Phaser.Types.Core.GameConfig = {
  ...GAME_CONFIG,
  scene: [
    BootScene,
    PreloadScene,
    MenuScene,
    GameScene,
    GameOverScene,
    AIDashboardScene,
  ],
};

/**
 * Initialize and start the game
 * 
 * The game instance is created once the DOM is ready.
 * We also expose it globally for debugging purposes (development only).
 */
function startGame(): void {
  // Update loading bar to show initialization progress
  const loadingBar = document.getElementById('loading-bar');
  if (loadingBar) {
    loadingBar.style.width = '20%';
  }

  // Create the Phaser game instance
  const game = new Phaser.Game(gameConfig);

  // Expose game instance globally for debugging in development
  if (import.meta.env.DEV) {
    (window as any).game = game;
    console.log('🎮 Game instance available as window.game for debugging');
  }

  // Handle visibility changes (pause when tab is hidden)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      game.scene.scenes.forEach((scene) => {
        if (scene.scene.isActive()) {
          scene.scene.pause();
        }
      });
    } else {
      game.scene.scenes.forEach((scene) => {
        if (scene.scene.isPaused()) {
          scene.scene.resume();
        }
      });
    }
  });

  // Log successful initialization
  console.log('🥷 Ninja Gaiden Roguelike initialized');
  console.log('📐 Resolution:', GAME_CONFIG.width, 'x', GAME_CONFIG.height);
}

// Start the game when the page loads
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', startGame);
} else {
  startGame();
}
