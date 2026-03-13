/**
 * Main Entry Point for Ninja Gaiden Roguelike
 * 
 * This file initializes the Phaser game engine with our configuration
 * and registers all scenes. The game starts with the BootScene which
 * handles asset generation and loading.
 * 
 * @module main
 */

import Phaser from 'phaser';
import { GAME_CONFIG, DEFAULT_CONFIG } from './config/game.config';

// Import scenes
import { BootScene } from './scenes/BootScene';
import { PreloadScene } from './scenes/PreloadScene';
import { MenuScene } from './scenes/MenuScene';
import { GameScene } from './scenes/GameScene';
import { GameOverScene } from './scenes/GameOverScene';
import { AIDashboardScene } from './scenes/AIDashboardScene';
import { UIScene } from './scenes/UIScene';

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
    UIScene,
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
    (window as any).Phaser = Phaser;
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

  // Handle window resize
  window.addEventListener('resize', () => {
    game.scale.refresh();
  });

  // Log successful initialization
  console.log('🥷 Ninja Gaiden Roguelike initialized');
  console.log('📐 Resolution:', DEFAULT_CONFIG.render.width, 'x', DEFAULT_CONFIG.render.height);
  console.log('🎯 Target FPS:', DEFAULT_CONFIG.render.targetFPS);
  console.log('🤖 AI System:', DEFAULT_CONFIG.ai.hiddenLayers.join('x'), 'neural network');
}

// Start the game when the page loads
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', startGame);
} else {
  startGame();
}
