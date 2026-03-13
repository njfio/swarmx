/**
 * HUD.js
 * Heads-Up Display for game UI
 */

import Phaser from 'phaser';
import { BossHealthBar } from './BossHealthBar';

export class HUD {
  constructor(scene) {
    this.scene = scene;
    this.elements = {};
    this.bossHealthBar = null;
    
    this.createHUD();
  }
  
  createHUD() {
    const { width, height } = this.scene.scale;
    
    // HP Bar Background
    this.elements.hpBarBg = this.scene.add.rectangle(20, 20, 204, 24, 0x2a2a2a)
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(100);
    
    // HP Bar Fill
    this.elements.hpBar = this.scene.add.rectangle(22, 22, 200, 20, 0xff6b6b)
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(101);
    
    // HP Text
    this.elements.hpText = this.scene.add.text(120, 22, 'HP: 100/100', {
      fontSize: '14px',
      color: '#ffffff',
      fontFamily: 'monospace'
    })
      .setOrigin(0.5, 0)
      .setScrollFactor(0)
      .setDepth(102);
    
    // Energy Bar Background
    this.elements.energyBarBg = this.scene.add.rectangle(20, 50, 154, 18, 0x2a2a2a)
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(100);
    
    // Energy Bar Fill
    this.elements.energyBar = this.scene.add.rectangle(22, 52, 150, 14, 0x4ecdc4)
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(101);
    
    // Energy Text
    this.elements.energyText = this.scene.add.text(95, 52, 'Energy: 100', {
      fontSize: '12px',
      color: '#ffffff',
      fontFamily: 'monospace'
    })
      .setOrigin(0.5, 0)
      .setScrollFactor(0)
      .setDepth(102);
    
    // Score Display
    this.elements.scoreText = this.scene.add.text(width - 20, 20, 'Score: 0', {
      fontSize: '20px',
      color: '#ffe66d',
      fontFamily: 'monospace',
      stroke: '#000000',
      strokeThickness: 3
    })
      .setOrigin(1, 0)
      .setScrollFactor(0)
      .setDepth(100);
    
    // Level Display
    this.elements.levelText = this.scene.add.text(width - 20, 50, 'Level: 1', {
      fontSize: '16px',
      color: '#4ecdc4',
      fontFamily: 'monospace',
      stroke: '#000000',
      strokeThickness: 2
    })
      .setOrigin(1, 0)
      .setScrollFactor(0)
      .setDepth(100);
    
    // Mode indicator
    this.elements.modeText = this.scene.add.text(20, height - 30, 'Mode: Manual', {
      fontSize: '14px',
      color: '#ffffff',
      fontFamily: 'monospace'
    })
      .setOrigin(0, 1)
      .setScrollFactor(0)
      .setDepth(100);
    
    // Boss Health Bar
    this.bossHealthBar = new BossHealthBar(scene);
    this.bossHealthBar.create();
  }
  
  /**
   * Show boss health bar when boss spawns
   * @param {Boss} boss - The boss instance
   */
  showBossHealthBar(boss) {
    if (this.bossHealthBar) {
      this.bossHealthBar.show(boss);
    }
  }
  
  /**
   * Hide boss health bar
   */
  hideBossHealthBar() {
    if (this.bossHealthBar) {
      this.bossHealthBar.hide();
    }
  }
  
  /**
   * Update boss health bar (called from GameScene update)
   * @param {number} delta - Time since last update
   */
  updateBossHealthBar(delta) {
    if (this.bossHealthBar) {
      this.bossHealthBar.update(delta);
    }
  }
  
  /**
   * Flash boss health bar on damage
   */
  flashBossHealthBar() {
    if (this.bossHealthBar) {
      this.bossHealthBar.flash();
    }
  }
  
  updateHP(current, max) {
    const ratio = Math.max(0, current / max);
    this.elements.hpBar.setScale(ratio, 1);
    this.elements.hpText.setText(`HP: ${Math.floor(current)}/${max}`);
    
    // Change color when low
    if (ratio < 0.3) {
      this.elements.hpBar.setFillStyle(0xff0000);
    } else {
      this.elements.hpBar.setFillStyle(0xff6b6b);
    }
  }
  
  updateEnergy(current, max) {
    const ratio = Math.max(0, current / max);
    this.elements.energyBar.setScale(ratio, 1);
    this.elements.energyText.setText(`Energy: ${Math.floor(current)}`);
  }
  
  updateScore(score) {
    this.elements.scoreText.setText(`Score: ${score}`);
  }
  
  updateLevel(level) {
    this.elements.levelText.setText(`Level: ${level}`);
  }
  
  setMode(mode) {
    this.elements.modeText.setText(`Mode: ${mode}`);
  }
  
  /**
   * Show pause menu overlay
   */
  showPauseMenu() {
    if (this.pauseOverlay) return;
    
    const { width, height } = this.scene.scale;
    
    this.pauseOverlay = this.scene.add.container(width / 2, height / 2);
    this.pauseOverlay.setScrollFactor(0);
    this.pauseOverlay.setDepth(300);
    
    // Background
    const bg = this.scene.add.rectangle(0, 0, width, height, 0x000000, 0.7);
    this.pauseOverlay.add(bg);
    
    // Pause text
    const text = this.scene.add.text(0, 0, 'PAUSED', {
      fontSize: '48px',
      fontFamily: 'monospace',
      color: '#ffffff',
      stroke: '#000000',
      strokeThickness: 4
    }).setOrigin(0.5);
    this.pauseOverlay.add(text);
  }
  
  /**
   * Hide pause menu overlay
   */
  hidePauseMenu() {
    if (this.pauseOverlay) {
      this.pauseOverlay.destroy();
      this.pauseOverlay = null;
    }
  }
  
  /**
   * Update mode indicator
   * @param {string} mode - Current game mode
   */
  updateModeIndicator(mode) {
    const modeNames = {
      'manual': 'Manual',
      'ai_play': 'AI Playing',
      'ai_train': 'AI Training'
    };
    this.setMode(modeNames[mode] || mode);
  }
  
  /**
   * Update AI statistics display
   * @param {Object} stats - AI agent statistics
   */
  updateAIStats(stats) {
    // Optional: Could add AI stats display here
    // For now, just log to console
    if (stats && stats.epsilon) {
      // Could display exploration rate, episodes, etc.
    }
  }
  
  /**
   * Show game over screen
   * @param {number} score - Final score
   * @param {number} level - Level reached
   */
  showGameOver(score, level) {
    if (this.gameOverOverlay) return;
    
    const { width, height } = this.scene.scale;
    
    this.gameOverOverlay = this.scene.add.container(width / 2, height / 2);
    this.gameOverOverlay.setScrollFactor(0);
    this.scene.add.rectangle(0, 0, width, height, 0x000000, 0.8);
    this.gameOverOverlay.add(this.scene.add.rectangle(0, 0, width, height, 0x000000, 0.8));
    
    // Game Over text
    const gameOverText = this.scene.add.text(0, -80, 'GAME OVER', {
      fontSize: '48px',
      fontFamily: 'monospace',
      color: '#ff6b6b',
      stroke: '#000000',
      strokeThickness: 4
    }).setOrigin(0.5);
    this.gameOverOverlay.add(gameOverText);
    
    // Score text
    const scoreText = this.scene.add.text(0, 0, `Score: ${score}`, {
      fontSize: '24px',
      fontFamily: 'monospace',
      color: '#ffe66d'
    }).setOrigin(0.5);
    this.gameOverOverlay.add(scoreText);
    
    // Level text
    const levelText = this.scene.add.text(0, 40, `Level: ${level}`, {
      fontSize: '20px',
      fontFamily: 'monospace',
      color: '#4ecdc4'
    }).setOrigin(0.5);
    this.gameOverOverlay.add(levelText);
    
    // Restart instruction
    const restartText = this.scene.add.text(0, 100, 'Press R to Restart', {
      fontSize: '18px',
      fontFamily: 'monospace',
      color: '#ffffff'
    }).setOrigin(0.5);
    this.gameOverOverlay.add(restartText);
  }
  
  destroy() {
    // Destroy boss health bar
    if (this.bossHealthBar) {
      this.bossHealthBar.destroy();
      this.bossHealthBar = null;
    }
    
    // Destroy pause overlay
    if (this.pauseOverlay) {
      this.pauseOverlay.destroy();
    }
    
    // Destroy game over overlay
    if (this.gameOverOverlay) {
      this.gameOverOverlay.destroy();
    }
    
    // Destroy regular HUD elements
    Object.values(this.elements).forEach(element => {
      if (element && element.destroy) {
        element.destroy();
      }
    });
  }
}

export default HUD;
