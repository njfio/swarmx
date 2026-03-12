/**
 * FlyingEnemy.js
 * Flying enemy type - aerial combat enemy
 */

import Phaser from 'phaser';
import { GameConfig } from '../config';

export class FlyingEnemy extends Phaser.Physics.Arcade.Sprite {
  constructor(scene, x, y) {
    super(scene, x, y, 'flying_enemy_idle');
    
    scene.add.existing(this);
    scene.physics.add.existing(this);
    
    // Enemy stats
    this.hp = 30;
    this.maxHP = 30;
    this.damage = 8;
    this.speed = 100;
    this.attackRange = 50;
    this.attackCooldown = 0;
    this.attackRate = 800;
    
    // AI state
    this.state = 'idle';
    this.detectionRange = 300;
    this.facing = 1;
    this.floatOffset = 0;
    this.floatSpeed = 0.05;
    this.baseY = y;
    
    // Setup physics
    this.setCollideWorldBounds(true);
    this.body.setSize(28, 24);
    this.body.setOffset(2, 12);
    this.body.setAllowGravity(false);
    
    // Set data
    this.setData('type', 'flying');
    this.setData('contactDamage', this.damage);
    this.setData('scoreValue', 20);
    
    // Create placeholder texture if not exists
    if (!scene.textures.exists('flying_enemy_idle')) {
      this.createPlaceholderTexture(scene);
    }
    
    this.play('flying_idle');
  }
  
  createPlaceholderTexture(scene) {
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 48;
    const ctx = canvas.getContext('2d');
    
    // Simple placeholder green enemy
    ctx.fillStyle = '#228b22';
    ctx.fillRect(4, 12, 24, 24);
    ctx.fillStyle = '#ffff00';
    ctx.fillRect(10, 18, 4, 4);
    ctx.fillRect(18, 18, 4, 4);
    
    scene.textures.addCanvas('flying_enemy_idle', canvas);
    
    // Create simple animation
    scene.anims.create({
      key: 'flying_idle',
      frames: [{ key: 'flying_enemy_idle' }],
      frameRate: 8,
      repeat: -1
    });
  }

  update(delta) {
    if (!this.active) return;
    
    // Floating animation
    this.floatOffset += this.floatSpeed;
    this.y = this.baseY + Math.sin(this.floatOffset) * 10;
    
    // Update cooldowns
    if (this.attackCooldown > 0) {
      this.attackCooldown -= delta;
    }
    
    const player = this.scene.player;
    if (!player) return;
    
    const distance = Phaser.Math.Distance.Between(this.x, this.y, player.x, player.y);
    
    switch (this.state) {
      case 'idle':
        if (distance < this.detectionRange) {
          this.state = 'chase';
        }
        break;
      case 'chase':
        this.updateChase(player, distance);
        break;
      case 'attack':
        this.updateAttack(player, distance);
        break;
    }
    
    // Face player
    if (player.x < this.x) {
      this.setFlipX(true);
      this.facing = -1;
    } else {
      this.setFlipX(false);
      this.facing = 1;
    }
  }
  
  updateChase(player, distance) {
    if (distance < this.attackRange) {
      this.state = 'attack';
      this.attack();
      return;
    }
    
    if (distance > this.detectionRange * 1.5) {
      this.state = 'idle';
      return;
    }
    
    // Move towards player
    const angle = Phaser.Math.Angle.Between(this.x, this.y, player.x, player.y);
    this.setVelocityX(Math.cos(angle) * this.speed);
  }
  
  updateAttack(player, distance) {
    if (distance > this.attackRange * 1.5) {
      this.state = 'chase';
      return;
    }
    
    if (this.attackCooldown <= 0) {
      this.attack();
    }
  }
  
  attack() {
    if (this.attackCooldown > 0) return;
    
    this.attackCooldown = this.attackRate;
    
    const player = this.scene.player;
    if (!player) return;
    
    const distance = Phaser.Math.Distance.Between(this.x, this.y, player.x, player.y);
    if (distance < this.attackRange) {
      player.takeDamage(this.damage);
    }
  }
  
  takeDamage(amount) {
    this.hp -= amount;
    
    this.setTint(0xffffff);
    this.scene.time.delayedCall(100, () => this.clearTint());
    
    if (this.hp <= 0) {
      this.die();
    }
  }
  
  die() {
    this.state = 'dead';
    this.body.enable = false;
    
    this.scene.enemyManager?.removeEnemy(this);
  }
}

export default FlyingEnemy;
