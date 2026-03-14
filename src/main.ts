/**
 * Ninja Dungeon RL - Main Entry Point
 * A roguelike dungeon crawler with Ninja Gaiden gameplay and AI learning
 */

import Phaser from 'phaser';
import { GameConfig } from './types/index';
import { BootScene } from './scenes/boot';
import { MenuScene } from './scenes/menu';
import { GameScene } from './scenes/game';
import { UIScene } from './scenes/ui';
import { TrainingScene } from './scenes/training';

// Default game configuration
const DEFAULT_CONFIG: GameConfig = {
  width: 800,
  height: 600,
  pixelArt: true,
  antialias: false,
  backgroundColor: '#1a1a2e',
  physics: {
    default: 'arcade',
    arcade: {
      gravity: { x: 0, y: 800 },
      debug: false
    }
  }
};

/**
 * Initialize the Phaser game instance
 */
function initGame(): Phaser.Game {
  const gameConfig: Phaser.Types.Core.GameConfig = {
    type: Phaser.AUTO,
    width: DEFAULT_CONFIG.width,
    height: DEFAULT_CONFIG.height,
    parent: 'game-container',
    pixelArt: DEFAULT_CONFIG.pixelArt,
    antialias: DEFAULT_CONFIG.antialias,
    backgroundColor: DEFAULT_CONFIG.backgroundColor,
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
      min: {
        width: 400,
        height: 300
      },
      max: {
        width: 1600,
        height: 1200
      }
    },
    physics: DEFAULT_CONFIG.physics,
    scene: [BootScene, MenuScene, GameScene, UIScene, TrainingScene],
    render: {
      pixelArt: true,
      roundPixels: true
    },
    audio: {
      disableWebAudio: false
    },
    input: {
      keyboard: true,
      gamepad: true
    }
  };

  return new Phaser.Game(gameConfig);
}

/**
 * Update loading progress bar
 */
function updateLoadingProgress(progress: number): void {
  const progressBar = document.getElementById('loading-progress');
  if (progressBar) {
    progressBar.style.width = `${progress * 100}%`;
  }
}

/**
 * Hide loading overlay
 */
function hideLoadingOverlay(): void {
  const overlay = document.getElementById('loading-overlay');
  if (overlay) {
    overlay.classList.add('hidden');
    setTimeout(() => {
      overlay.remove();
    }, 500);
  }
}

/**
 * Bootstrap the application
 */
async function bootstrap(): Promise<void> {
  console.log('[Ninja Dungeon RL] Initializing...');
  
  // Show initial progress
  updateLoadingProgress(0.1);
  
  try {
    // Create game instance
    updateLoadingProgress(0.3);
    const game = initGame();
    
    // Wait for game to be ready
    updateLoadingProgress(0.7);
    
    // Listen for when the first scene starts
    game.events.on('ready', () => {
      console.log('[Ninja Dungeon RL] Game ready!');
      updateLoadingProgress(1);
      
      // Hide loading overlay after a short delay
      setTimeout(hideLoadingOverlay, 300);
    });
    
    // Handle visibility changes
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        game.scene.scenes.forEach(scene => {
          if (scene.scene.isActive()) {
            scene.scene.pause();
          }
        });
      } else {
        game.scene.scenes.forEach(scene => {
          if (scene.scene.isPaused()) {
            scene.scene.resume();
          }
        });
      }
    });
    
    // Store game instance globally for debugging
    (window as any).__NINJA_DUNGEON_GAME__ = game;
    
    console.log('[Ninja Dungeon RL] Bootstrap complete');
    
  } catch (error) {
    console.error('[Ninja Dungeon RL] Failed to initialize:', error);
    
    // Show error message to user
    const loadingText = document.querySelector('.loading-text');
    if (loadingText) {
      loadingText.textContent = 'Failed to load game. Please refresh the page.';
      (loadingText as HTMLElement).style.color = '#e94560';
    }
  }
}

// Start the application when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}

// Export for testing purposes
export { initGame, bootstrap, DEFAULT_CONFIG };
