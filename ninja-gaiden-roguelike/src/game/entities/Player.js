import Phaser from 'phaser';
import { GameConfig } from '../config';

export class Player extends Phaser.Physics.Arcade.Sprite {
  constructor(scene, x, y) {
    super(scene, x, y, 'player_idle');
    
    scene.add.existing(this);
    scene.physics.add.existing(this);
    
    // Player stats
    this.hp = GameConfig.player.maxHP;
    this.maxHP = GameConfig.player.maxHP;
    this.energy = GameConfig.player.maxEnergy;
    this.maxEnergy = GameConfig.player.maxEnergy;
    
    // Combat state
    this.isAttacking = false;
    this.attackCooldown = 0;
    this.isInvulnerable = false;
    this.invulnerabilityTimer = null;
    
    // Movement state
    this.canDoubleJump = true;
    this.jumpCount = 0;
    this.facing = 1; // 1 = right, -1 = left
    this.wasInAir = false;
    
    // Setup physics
    this.setCollideWorldBounds(true);
    this.body.setSize(24, 40);
    this.body.setOffset(4, 8);
    
    // Create animations
    this.createAnimations();
    
    // Play idle animation
    this.play('player_idle');
  }

  createAnimations() {
    // Idle animation
    this.anims.create({
      key: 'player_idle',
      frames: this.anims.generateFrameNumbers('player_idle', { start: 0, end: 3 }),
      frameRate: 8,
      repeat: -1
    });
    
    // Run animation
    this.anims.create({
      key: 'player_run',
      frames: this.anims.generateFrameNumbers('player_run', { start: 0, end: 7 }),
      frameRate: 12,
      repeat: -1
    });
    
    // Jump animation
    this.anims.create({
      key: 'player_jump',
      frames: this.anims.generateFrameNumbers('player_jump', { start: 0, end: 2 }),
      frameRate: 10,
      repeat: 0
    });
    
    // Attack animation
    this.anims.create({
      key: 'player_attack',
      frames: this.anims.generateFrameNumbers('player_attack', { start: 0, end: 5 }),
      frameRate: 15,
      repeat: 0
    });
    
    // Death animation
    this.anims.create({
      key: 'player_death',
      frames: this.anims.generateFrameNumbers('player_death', { start: 0, end: 7 }),
      frameRate: 10,
      repeat: 0
    });
  }

  update(delta) {
    // Update cooldowns
    if (this.attackCooldown > 0) {
      this.attackCooldown -= delta;
    }
    
    // Regenerate energy
    if (this.energy < this.maxEnergy) {
      this.energy = Math.min(this.maxEnergy, this.energy + delta * 0.01);
    }
    
    // Check for landing (was in air, now touching down)
    const wasInAir = !this.body.touching.down && this.body.velocity.y > 0;
    const isNowGrounded = this.body.touching.down;
    
    // Reset jump count when grounded
    if (isNowGrounded) {
      // Trigger landing effect if we were falling
      if (this.wasInAir && this.body.velocity.y > 100) {
        this.createLandingEffect();
      }
      this.jumpCount = 0;
      this.canDoubleJump = true;
      this.wasInAir = false;
    } else {
      this.wasInAir = true;
    }
    
    // Update animation based on state
    this.updateAnimation();
  }

  updateAnimation() {
    if (this.isAttacking) return;
    
    if (!this.body.touching.down) {
      // In air
      if (this.anims.currentAnim?.key !== 'player_jump') {
        this.play('player_jump');
      }
    } else if (Math.abs(this.body.velocity.x) > 10) {
      // Running
      if (this.anims.currentAnim?.key !== 'player_run') {
        this.play('player_run');
      }
    } else {
      // Idle
      if (this.anims.currentAnim?.key !== 'player_idle') {
        this.play('player_idle');
      }
    }
  }

  moveLeft() {
    this.setVelocityX(-GameConfig.player.speed);
    this.setFlipX(true);
    this.facing = -1;
  }

  moveRight() {
    this.setVelocityX(GameConfig.player.speed);
    this.setFlipX(false);
    this.facing = 1;
  }

  jump() {
    if (this.body.touching.down) {
      // First jump
      this.setVelocityY(GameConfig.player.jumpForce);
      this.jumpCount = 1;
      this.play('player_jump');
    } else if (this.canDoubleJump && this.jumpCount < 2) {
      // Double jump
      this.setVelocityY(GameConfig.player.doubleJumpForce);
      this.jumpCount = 2;
      this.canDoubleJump = false;
      this.play('player_jump');
      
      // Visual effect for double jump using ParticleManager
      if (this.scene.particleManager) {
        this.scene.particleManager.createDoubleJumpEffect(this.x, this.y + 20);
      }
    }
  }

  attack() {
    if (this.isAttacking || this.attackCooldown > 0) return;
    
    this.isAttacking = true;
    this.attackCooldown = 300;
    
    this.play('player_attack');
    
    // Create attack hitbox
    this.createAttackHitbox();
    
    // Reset attack state when animation completes
    this.once('animationcomplete', (animation) => {
      if (animation.key === 'player_attack') {
        this.isAttacking = false;
      }
    });
  }

  createAttackHitbox() {
    const hitboxWidth = GameConfig.player.attackRange;
    const hitboxHeight = 30;
    const hitboxX = this.x + (this.facing * hitboxWidth / 2);
    const hitboxY = this.y;
    
    // Create hitbox zone
    const hitbox = this.scene.add.zone(hitboxX, hitboxY, hitboxWidth, hitboxHeight);
    this.scene.physics.add.existing(hitbox, false);
    
    // Use CombatSystem to create slash effect
    if (this.scene.combatSystem) {
      this.scene.combatSystem.createPlayerAttackHitbox(this);
    }
    
    // Check for enemy collisions
    const enemies = this.scene.enemyManager?.getActiveEnemies() || [];
    enemies.forEach(enemy => {
      if (Phaser.Geom.Intersects.RectangleToRectangle(
        hitbox.getBounds(),
        enemy.getBounds()
      )) {
        enemy.takeDamage(GameConfig.player.attackDamage);
        
        // Knockback
        const knockback = 150;
        enemy.setVelocityX(this.facing * knockback);
        
        // Hit effect using ParticleManager
        if (this.scene.particleManager) {
          this.scene.particleManager.createHitEffect(enemy.x, enemy.y, { intensity: 8 });
        }
      }
    });
    
    // Destroy hitbox after short delay
    this.scene.time.delayedCall(100, () => {
      hitbox.destroy();
    });
  }

  /**
   * Create landing dust effect based on fall velocity
   */
  createLandingEffect() {
    if (!this.scene.particleManager) return;
    
    // Intensity based on fall velocity
    const velocity = Math.abs(this.body.velocity.y);
    const intensity = Math.min(1, velocity / 400);
    
    this.scene.particleManager.createLandingEffect(this.x, this.y + 16, intensity);
  }

  useAbility() {
    if (this.energy < 25) return;
    
    this.energy -= 25;
    
    // Ninja star throw ability
    const star = this.scene.physics.add.sprite(this.x, this.y - 10, 'ninja_star');
    star.setVelocityX(this.facing * 400);
    star.setAngularVelocity(720);
    
    // Add collision with enemies
    const enemies = this.scene.enemyManager?.getActiveEnemies() || [];
    this.scene.physics.add.overlap(star, enemies, (star, enemy) => {
      enemy.takeDamage(35);
      // Create hit effect using ParticleManager
      if (this.scene.particleManager) {
        this.scene.particleManager.createHitEffect(enemy.x, enemy.y, { intensity: 10 });
      }
      star.destroy();
    });
    
    // Destroy after 2 seconds if no collision
    this.scene.time.delayedCall(2000, () => {
      if (star.active) star.destroy();
    });
    
    // Energy burst effect using ParticleManager
    if (this.scene.particleManager) {
      this.scene.particleManager.createEnergyBurstEffect(this.x, this.y, this.facing);
    }
  }

  takeDamage(amount) {
    if (this.isInvulnerable) return;
    
    this.hp -= amount;
    this.hp = Math.max(0, this.hp);
    
    // Create hit effect when player takes damage
    if (this.scene.particleManager) {
      this.scene.particleManager.createHitEffect(this.x, this.y - 10, { intensity: 5 });
    }
    
    // Invulnerability frames
    this.isInvulnerable = true;
    this.setAlpha(0.5);
    
    // Flash effect
    this.scene.tweens.add({
      targets: this,
      alpha: 0.3,
      duration: 100,
      yoyo: true,
      repeat: 5,
      onComplete: () => {
        this.setAlpha(1);
        this.isInvulnerable = false;
      }
    });
    
    // Check for death
    if (this.hp <= 0) {
      this.die();
    }
    
    // Update HUD
    if (this.scene.hud) {
      this.scene.hud.updateHP(this.hp, this.maxHP);
    }
  }

  die() {
    this.play('player_death');
    this.body.enable = false;
    
    // Death effect using ParticleManager
    if (this.scene.particleManager) {
      this.scene.particleManager.createDeathEffect(this.x, this.y);
    }
    
    this.once('animationcomplete', () => {
      this.scene.gameOver();
    });
  }

  heal(amount) {
    this.hp = Math.min(this.maxHP, this.hp + amount);
    
    // Heal effect using ParticleManager
    if (this.scene.particleManager) {
      this.scene.particleManager.createItemPickupEffect(this.x, this.y, 'health');
    }
    
    // Update HUD
    if (this.scene.hud) {
      this.scene.hud.updateHP(this.hp, this.maxHP);
    }
  }

  addEnergy(amount) {
    this.energy = Math.min(this.maxEnergy, this.energy + amount);
    
    // Update HUD
    if (this.scene.hud) {
      this.scene.hud.updateEnergy(this.energy, this.maxEnergy);
    }
  }

  reset() {
    this.hp = this.maxHP;
    this.energy = this.maxEnergy;
    this.isAttacking = false;
    this.attackCooldown = 0;
    this.isInvulnerable = false;
    this.jumpCount = 0;
    this.canDoubleJump = true;
    this.body.enable = true;
    this.setAlpha(1);
  }
}
