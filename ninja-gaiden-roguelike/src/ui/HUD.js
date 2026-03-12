/**
 * HUD.js
 * Heads-Up Display for game UI
 */

import Phaser from 'phaser';

export class HUD {
  constructor(scene) {
    this.scene = scene;
    this.elements = {};
    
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
  
  destroy() {
    Object.values(this.elements).forEach(element => {
      if (element && element.destroy) {
        element.destroy();
      }
    });
  }
}

export default HUD;
