import Phaser from 'phaser';
import * as tf from '@tensorflow/tfjs';
import { GameConfig } from './game/config';
import { BootScene } from './game/scenes/BootScene';
import { MenuScene } from './game/scenes/MenuScene';
import { GameScene } from './game/scenes/GameScene';
import { TrainingScene } from './game/scenes/TrainingScene';
import { saveManager } from './utils/SaveManager';
import './styles/main.css';

// Initialize TensorFlow.js backend
async function initTF() {
  await tf.ready();
  console.log('TensorFlow.js initialized with backend:', tf.getBackend());
}

// Initialize SaveManager (IndexedDB)
async function initSaveManager() {
  try {
    await saveManager.init();
    console.log('SaveManager initialized successfully');
    
    // Create automatic backup on startup
    await saveManager.createBackup('auto_startup');
  } catch (error) {
    console.warn('SaveManager initialization warning:', error.message);
    // Non-fatal: game can continue without persistence
  }
}

// Initialize and start the game
async function initGame() {
  try {
    // Initialize TensorFlow.js
    await initTF();
    
    // Initialize SaveManager
    await initSaveManager();
    
    // Remove loading screen
    const loading = document.getElementById('loading');
    if (loading) {
      loading.remove();
    }
    
    // Create Phaser game instance
    const config = {
      type: Phaser.AUTO,
      parent: 'game-container',
      width: GameConfig.width,
      height: GameConfig.height,
      backgroundColor: GameConfig.backgroundColor,
      pixelArt: true,
      physics: {
        default: 'arcade',
        arcade: {
          gravity: { y: GameConfig.physics.gravity },
          debug: GameConfig.physics.debug
        }
      },
      scene: [BootScene, MenuScene, GameScene, TrainingScene],
      scale: {
        mode: Phaser.Scale.FIT,
        autoCenter: Phaser.Scale.CENTER_BOTH
      },
      input: {
        keyboard: true,
        touch: true
      }
    };
    
    const game = new Phaser.Game(config);
    
    // Store game instance and saveManager globally for AI access
    window.gameInstance = game;
    window.saveManager = saveManager;
    
    console.log('Ninja Gaiden Roguelike initialized successfully');
  } catch (error) {
    console.error('Failed to initialize game:', error);
    const loading = document.getElementById('loading');
    if (loading) {
      loading.innerHTML = `<div>Error: ${error.message}</div>`;
    }
  }
}

// Start the game when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initGame);
} else {
  initGame();
}
