/**
 * Main Entry Point for Ninja Gaiden Roguelike
 * 
 * This file initializes the Phaser game engine with our configuration
 * and registers all scenes. The game starts with the BootScene which
 * handles asset generation and loading.
 * 
 * @module main
 */

import { initGameApp } from './GameApp';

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

  // Create the game application
  const gameApp = initGameApp();

  // Handle visibility changes (pause when tab is hidden)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      gameApp.pauseGame();
    } else {
      gameApp.resumeGame();
    }
  });

  // Handle window resize
  window.addEventListener('resize', () => {
    // Phaser handles resize automatically
  });

  // Log successful initialization
  console.log('🥷 Ninja Gaiden Roguelike initialized');
}

// Start the game when the page loads
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', startGame);
} else {
  startGame();
}
