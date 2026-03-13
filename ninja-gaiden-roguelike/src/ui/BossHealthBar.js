/**
 * BossHealthBar.js
 * UI component for displaying boss health during boss encounters
 */

import Phaser from 'phaser';
import { ColorPalette } from '../game/graphics/ColorPalette';

export class BossHealthBar {
  constructor(scene) {
    this.scene = scene;
    this.container = null;
    this.elements = {};
    this.isVisible = false;
    this.boss = null;
    
    // Animation state
    this.targetHP = 0;
    this.currentHP = 0;
    this.smoothingSpeed = 5; // For smooth HP bar animation
    
    // Phase colors
    this.phaseColors = {
      1: Phaser.Display.Color.HexStringToColor(ColorPalette.boss.primary).color,
      2: Phaser.Display.Color.HexStringToColor(ColorPalette.boss.phase2).color,
      3: Phaser.Display.Color.HexStringToColor(ColorPalette.boss.enraged).color
    };
  }
  
  /**
   * Create the boss health bar UI
   */
  create() {
    const { width } = this.scene.scale;
    
    // Container for all elements (positioned at top center)
    this.container = this.scene.add.container(width / 2, 30);
    this.container.setScrollFactor(0);
    this.container.setDepth(200);
    this.container.setAlpha(0); // Start hidden
    
    // Boss name background
    this.elements.nameBg = this.scene.add.rectangle(0, -25, 250, 30, 0x000000, 0.7)
      .setOrigin(0.5, 0.5);
    
    // Boss name text
    this.elements.name = this.scene.add.text(0, -25, 'DEMON SAMURAI', {
      fontSize: '18px',
      fontFamily: 'monospace',
      color: '#ffd700',
      stroke: '#000000',
      strokeThickness: 3,
      shadow: { offsetX: 1, offsetY: 1, color: '#000', blur: 2, fill: true }
    }).setOrigin(0.5, 0.5);
    
    // Health bar background
    this.elements.barBg = this.scene.add.rectangle(0, 0, 400, 28, 0x1a1a1a)
      .setOrigin(0.5, 0.5);
    
    // Health bar border
    this.elements.barBorder = this.scene.add.rectangle(0, 0, 404, 32, 0x444444)
      .setOrigin(0.5, 0.5);
    
    // Health bar fill
    this.elements.barFill = this.scene.add.rectangle(-198, 0, 396, 24, this.phaseColors[1])
      .setOrigin(0, 0.5);
    
    // Health bar gloss/shine effect
    this.elements.barGloss = this.scene.add.rectangle(-198, -4, 396, 8, 0xffffff, 0.1)
      .setOrigin(0, 0.5);
    
    // Phase indicator
    this.elements.phaseIndicator = this.scene.add.text(0, 35, 'PHASE 1', {
      fontSize: '14px',
      fontFamily: 'monospace',
      color: '#ff6b6b',
      stroke: '#000000',
      strokeThickness: 2
    }).setOrigin(0.5, 0.5).setAlpha(0);
    
    // Add all elements to container
    this.container.add([
      this.elements.barBorder,
      this.elements.barBg,
      this.elements.barFill,
      this.elements.barGloss,
      this.elements.nameBg,
      this.elements.name,
      this.elements.phaseIndicator
    ]);
    
    // Initial hide
    this.container.setAlpha(0);
  }
  
  /**
   * Show the health bar for a specific boss
   * @param {Boss} boss - The boss instance to track
   */
  show(boss) {
    if (this.isVisible) return;
    
    this.boss = boss;
    this.targetHP = boss.hp;
    this.currentHP = boss.hp;
    this.isVisible = true;
    
    // Update name if boss has custom name
    if (boss.getData('name')) {
      this.elements.name.setText(boss.getData('name'));
    }
    
    // Entrance animation
    this.scene.tweens.add({
      targets: this.container,
      alpha: 1,
      y: 40,
      duration: 500,
      ease: 'Back.easeOut'
    });
    
    // Camera shake for dramatic effect
    this.scene.cameras.main.shake(300, 0.005);
  }
  
  /**
   * Hide the health bar
   */
  hide() {
    if (!this.isVisible) return;
    
    this.isVisible = false;
    
    this.scene.tweens.add({
      targets: this.container,
      alpha: 0,
      y: 30,
      duration: 300,
      ease: 'Power2',
      onComplete: () => {
        this.boss = null;
      }
    });
  }
  
  /**
   * Update the health bar display
   * @param {number} delta - Time since last update
   */
  update(delta) {
    if (!this.isVisible || !this.boss) return;
    
    // Update target HP
    this.targetHP = this.boss.hp;
    
    // Smooth HP bar animation
    if (Math.abs(this.currentHP - this.targetHP) > 0.1) {
      this.currentHP = Phaser.Math.Linear(
        this.currentHP,
        this.targetHP,
        delta * 0.01 * this.smoothingSpeed
      );
      this.updateBarFill();
    }
    
    // Update phase indicator based on boss phase
    this.updatePhaseDisplay();
  }
  
  /**
   * Update the health bar fill width
   */
  updateBarFill() {
    if (!this.boss) return;
    
    const maxHP = this.boss.maxHP || 500;
    const ratio = Math.max(0, this.currentHP / maxHP);
    
    // Update bar width
    this.elements.barFill.setScale(ratio, 1);
    
    // Update color based on phase
    const phase = this.boss.phase || 1;
    this.elements.barFill.setFillStyle(this.phaseColors[phase]);
  }
  
  /**
   * Update phase display
   */
  updatePhaseDisplay() {
    if (!this.boss) return;
    
    const phase = this.boss.phase || 1;
    const phaseText = `PHASE ${phase}`;
    
    if (this.elements.phaseIndicator.text !== phaseText) {
      this.elements.phaseIndicator.setText(phaseText);
      
      // Flash effect on phase change
      this.scene.tweens.add({
        targets: this.elements.phaseIndicator,
        alpha: 1,
        duration: 200,
        yoyo: true,
        hold: 1000,
        onComplete: () => {
          this.elements.phaseIndicator.setAlpha(0);
        }
      });
      
      // Color the phase indicator
      const phaseColor = phase === 3 ? '#ff0000' : phase === 2 ? '#ff8800' : '#ff6b6b';
      this.elements.phaseIndicator.setColor(phaseColor);
    }
  }
  
  /**
   * Flash the health bar (on damage)
   */
  flash() {
    if (!this.isVisible) return;
    
    // Flash the bar fill white
    this.scene.tweens.add({
      targets: this.elements.barFill,
      alpha: 0.5,
      duration: 50,
      yoyo: true,
      repeat: 2
    });
  }
  
  /**
   * Show critical health warning
   */
  showCriticalWarning() {
    if (!this.isVisible) return;
    
    // Pulsing red effect
    this.scene.tweens.add({
      targets: this.elements.barFill,
      alpha: 0.3,
      duration: 200,
      yoyo: true,
      repeat: 3
    });
  }
  
  /**
   * Clean up resources
   */
  destroy() {
    if (this.container) {
      this.container.destroy();
    }
    this.boss = null;
    this.elements = {};
    this.isVisible = false;
  }
}

export default BossHealthBar;