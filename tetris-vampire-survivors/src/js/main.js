/**
 * Main Entry Point
 * Initializes Phaser game and manages game modes
 */

import Phaser from 'phaser';
import { CONFIG } from './config.js';
import { GameScene } from './game/GameScene.js';
import { MenuScene } from './ui/MenuScene.js';

class TetrisVampireSurvivors {
  constructor() {
    this.game = null;
    this.currentMode = null;
    this.isPaused = false;
    this.gameSpeed = 1;
    
    this.init();
    this.setupUIControls();
  }
  
  init() {
    const config = {
      type: Phaser.AUTO,
      width: CONFIG.CANVAS_WIDTH,
      height: CONFIG.CANVAS_HEIGHT,
      parent: 'game-container',
      backgroundColor: '#0a0a1a',
      physics: {
        default: 'arcade',
        arcade: {
          gravity: { y: 0 },
          debug: false
        }
      },
      scene: [MenuScene, GameScene],
      scale: {
        mode: Phaser.Scale.FIT,
        autoCenter: Phaser.Scale.CENTER_BOTH
      }
    };
    
    this.game = new Phaser.Game(config);
    
    // Store reference for global access
    window.tetrisVampireGame = this;
  }
  
  setupUIControls() {
    // Mode buttons
    document.getElementById('btn-train').addEventListener('click', () => this.setMode('train'));
    document.getElementById('btn-watch').addEventListener('click', () => this.setMode('watch'));
    document.getElementById('btn-play').addEventListener('click', () => this.setMode('play'));
    document.getElementById('btn-pause').addEventListener('click', () => this.togglePause());
    
    // Speed slider
    const speedSlider = document.getElementById('speed-slider');
    const speedDisplay = document.getElementById('speed-display');
    speedSlider.addEventListener('input', (e) => {
      this.gameSpeed = parseInt(e.target.value);
      speedDisplay.textContent = this.gameSpeed + 'x';
      this.updateGameSpeed();
    });
    
    // Save/Load buttons
    document.getElementById('btn-save').addEventListener('click', () => this.saveModel());
    document.getElementById('btn-load').addEventListener('click', () => this.loadModel());
  }
  
  setMode(mode) {
    this.currentMode = mode;
    document.getElementById('ai-mode').textContent = mode.toUpperCase();
    
    // Update button states
    document.querySelectorAll('.control-btn').forEach(btn => {
      btn.classList.remove('active');
    });
    document.getElementById('btn-' + mode).classList.add('active');
    document.getElementById('btn-pause').disabled = false;
    
    // Set appropriate speed
    if (mode === 'train') {
      this.gameSpeed = 10;
      document.getElementById('speed-slider').value = 10;
      document.getElementById('speed-display').textContent = '10x';
    } else {
      this.gameSpeed = 1;
      document.getElementById('speed-slider').value = 1;
      document.getElementById('speed-display').textContent = '1x';
    }
    
    // Start or restart game scene with this mode
    const gameScene = this.game.scene.getScene('GameScene');
    if (gameScene) {
      gameScene.startGame(mode, this.gameSpeed);
    } else {
      this.game.scene.start('GameScene', { mode, speed: this.gameSpeed });
    }
    
    this.updateGameSpeed();
  }
  
  togglePause() {
    this.isPaused = !this.isPaused;
    const gameScene = this.game.scene.getScene('GameScene');
    if (gameScene) {
      if (this.isPaused) {
        gameScene.scene.pause();
        document.getElementById('btn-pause').textContent = 'Resume';
      } else {
        gameScene.scene.resume();
        document.getElementById('btn-pause').textContent = 'Pause';
      }
    }
  }
  
  updateGameSpeed() {
    const gameScene = this.game.scene.getScene('GameScene');
    if (gameScene && gameScene.setGameSpeed) {
      gameScene.setGameSpeed(this.gameSpeed);
    }
  }
  
  saveModel() {
    const gameScene = this.game.scene.getScene('GameScene');
    if (gameScene && gameScene.aiAgent) {
      const saved = gameScene.aiAgent.save();
      if (saved) {
        alert('Model saved successfully!');
      } else {
        alert('Failed to save model.');
      }
    } else {
      alert('No AI agent available to save.');
    }
  }
  
  loadModel() {
    const gameScene = this.game.scene.getScene('GameScene');
    if (gameScene && gameScene.aiAgent) {
      const loaded = gameScene.aiAgent.load();
      if (loaded) {
        alert('Model loaded successfully!');
      } else {
        alert('No saved model found.');
      }
    } else {
      alert('No AI agent available to load.');
    }
  }
  
  updateUI(stats) {
    if (stats.score !== undefined) {
      document.getElementById('score').textContent = stats.score;
    }
    if (stats.wave !== undefined) {
      document.getElementById('wave').textContent = stats.wave;
    }
    if (stats.level !== undefined) {
      document.getElementById('level').textContent = stats.level;
    }
    if (stats.lines !== undefined) {
      document.getElementById('lines').textContent = stats.lines;
    }
    if (stats.episode !== undefined) {
      document.getElementById('episode-count').textContent = stats.episode;
    }
    if (stats.epsilon !== undefined) {
      document.getElementById('epsilon-value').textContent = stats.epsilon.toFixed(3);
    }
    if (stats.avgScore !== undefined) {
      document.getElementById('avg-score').textContent = Math.round(stats.avgScore);
    }
    if (stats.bestScore !== undefined) {
      document.getElementById('best-score').textContent = stats.bestScore;
    }
    if (stats.loss !== undefined) {
      document.getElementById('loss-value').textContent = stats.loss !== null ? stats.loss.toFixed(4) : '--';
    }
    if (stats.lastAction !== undefined) {
      document.getElementById('last-action').textContent = stats.lastAction;
    }
  }
}

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
  new TetrisVampireSurvivors();
});

export default TetrisVampireSurvivors;
