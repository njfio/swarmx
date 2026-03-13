/**
 * PreloadScene - Loading screen shown after asset generation
 * 
 * This scene handles any additional asset loading and displays
 * a polished loading screen with progress indication.
 */

import Phaser from 'phaser';

export class PreloadScene extends Phaser.Scene {
  constructor() {
    super({ key: 'PreloadScene' });
  }

  /**
   * Preload additional assets
   * Since we generate most assets procedurally in BootScene,
   * this mainly serves as a transition/loading screen
   */
  preload(): void {
    // Update the loading bar
    const loadingBar = document.getElementById('loading-bar');
    if (loadingBar) {
      loadingBar.style.width = '100%';
    }

    // Here we would load any external assets (audio files, etc.)
    // For now, we're generating everything procedurally
  }

  /**
   * Create - transition to menu after a brief delay
   */
  create(): void {
    // Hide the loading screen with a fade effect
    const loadingScreen = document.getElementById('loading-screen');
    if (loadingScreen) {
      loadingScreen.style.transition = 'opacity 0.5s';
      loadingScreen.style.opacity = '0';
      
      setTimeout(() => {
        loadingScreen.style.display = 'none';
      }, 500);
    }

    // Transition to menu scene
    this.time.delayedCall(600, () => {
      this.scene.start('MenuScene');
    });
  }
}
