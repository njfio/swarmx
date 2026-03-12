/**
 * Boss.js
 * Boss enemy type - appears every 5 levels
 */

import Phaser from 'phaser';
import { GameConfig } from '../config';

export class Boss extends Phaser.Physics.Arcade.Sprite {
  constructor(scene, x, y) {
    super(scene, x, y, 'boss_idle');
    
    scene.add.existing(this);
    scene.physics.add.existing(this);
    
    // Boss stats - much stronger than regular enemies
    this.hp = 500;
    this.maxHP = 500;
    this.damage = 25;
    this.speed = 60;
    this.attackRange = 80;
    this.attackCooldown = 0;
    this.attackRate = 1500;
    
    // AI state
    this.state = 'idle';
    this.detectionRange = 400;
    this.facing = 1;
    this.phase = 1; // Boss phases for increased difficulty
    
    // Setup physics - larger hitbox
    this.setCollideWorldBounds(true);
    this.body.setSize(48, 64);
    this.body.setOffset(8, 16);
    
    // Set data
    this.setData('type', 'boss');
    this.setData('contactDamage', this.damage);
    this.setData('scoreValue', 500);
    this.setData('isBoss', true);
    
    // Create placeholder texture if not exists
    if (!scene.textures.exists('boss_idle')) {
      this.createPlaceholderTexture(scene);
    }
    
    this.play('boss_idle');
  }
  
  createPlaceholderTexture(scene) {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 80;
    const ctx = canvas.getContext('2d');
    
    // Large red boss enemy
    ctx.fillStyle = '#8b0000';
    ctx.fillRect(8, 16, 48, 64);
    ctx.fillStyle = '#ffd700';
    ctx.fillRect(16, 24, 8, 8);
    ctx.fillRect(40, 24, 8, 8);
    ctx.fillStyle = '#ff0000';
    ctx.fillRect(20, 28, 4, 4);
    ctx.fillRect(44, 28, 4, 4);
    
    scene.textures.addCanvas('boss_idle', canvas);
    
    // Create simple animation
    scene.anims.create({
      key: 'boss_idle',
      frames: [{ key: 'boss_idle' }],
      frameRate: 8,
      repeat: -1
    });
  }

  update(delta) {
    if (!this.active) return;
    
    // Update cooldowns
    if (this.attackCooldown > 0) {
      this.attackCooldown -= delta;
    }
    
    const player = this.scene.player;
    if (!player) return;
    
    const distance = Phaser.Math.Distance.Between(this.x, this.y, player.x, player.y);
    
    // Phase transitions
    if (this.hp < this.maxHP * 0.3 && this.phase < 3) {
      this.phase = 3;
      this.speed *= 1.3;
      this.attackRate *= 0.7;
      this.setTint(0xff0000);
    } else if (this.hp < this.maxHP * 0.6 && this.phase < 2) {
      this.phase = 2;
      this.speed *= 1.2;
      this.attackRate *= 0.8;
    }
    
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
      case 'special':
        this.updateSpecial(player, distance);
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
      // Random chance for special attack in phase 2+
      if (this.phase >= 2 && Math.random() < 0.3) {
        this.state = 'special';
        this.specialAttack();
        return;
      }
      this.state = 'attack';
      this.attack();
      return;
    }
    
    if (distance > this.detectionRange * 1.5) {
      this.state = 'idle';
      return;
    }
    
    // Move towards player
    const direction = player.x < this.x ? -1 : 1;
    this.setVelocityX(direction * this.speed);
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
  
  updateSpecial(player, distance) {
    // Special attack recovery
    if (this.attackCooldown <= 0) {
      this.state = 'chase';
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
  
  specialAttack() {
    this.attackCooldown = this.attackRate * 1.5;
    
    // Area attack - damages player if in range
    const player = this.scene.player;
    if (!player) return;
    
    const distance = Phaser.Math.Distance.Between(this.x, this.y, player.x, player.y);
    if (distance < this.attackRange * 2) {
      player.takeDamage(this.damage * 1.5);
    }
    
    // Visual effect
    this.setTint(0xff4500);
    this.scene.time.delayedCall(300, () => {
      if (this.active) this.clearTint();
    });
  }
  
  takeDamage(amount) {
    this.hp -= amount;
    
    this.setTint(0xffffff);
    this.scene.time.delayedCall(100, () => {
      if (this.active && this.phase < 3) this.clearTint();
    });
    
    if (this.hp <= 0) {
      this.die();
    }
  }
  
  die() {
    this.state = 'dead';
    this.body.enable = false;
    
    // Boss death gives bonus score
    if (this.scene.events) {
      this.scene.events.emit('bossDefeated', this.getData('scoreValue'));
    }
    
    this.scene.enemyManager?.removeEnemy(this);
  }
}

export default Boss;
