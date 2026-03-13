import Phaser from 'phaser';
import { GameConfig } from '../config';
import { ParticleManager } from '../graphics/Particles';

export class CombatSystem {
  constructor(scene) {
    this.scene = scene;
    
    // Track active hitboxes
    this.activeHitboxes = [];
  }

  update() {
    // Clean up expired hitboxes
    this.activeHitboxes = this.activeHitboxes.filter(hitbox => hitbox.active);
    
    // Check collisions with spatial optimization
    if (this.scene.frameCount % 2 === 0) { // Only check every other frame
      this.checkHitboxCollisions();
    }
  }

  createPlayerAttackHitbox(player) {
    const hitboxWidth = GameConfig.player.attackRange;
    const hitboxHeight = 30;
    const hitboxX = player.x + (player.facing * hitboxWidth / 2);
    const hitboxY = player.y;
    
    // Create hitbox zone
    const hitbox = this.scene.add.zone(hitboxX, hitboxY, hitboxWidth, hitboxHeight);
    this.scene.physics.add.existing(hitbox, false);
    
    // Add to active hitboxes
    this.activeHitboxes.push({
      zone: hitbox,
      damage: GameConfig.player.attackDamage,
      active: true,
      owner: 'player'
    });
    
    // Visual effect using ParticleManager
    this.scene.particleManager.createSlashEffect(hitboxX, hitboxY, player.facing);
    
    // Destroy after delay
    this.scene.time.delayedCall(100, () => {
      hitbox.destroy();
      const index = this.activeHitboxes.findIndex(h => h.zone === hitbox);
      if (index !== -1) {
        this.activeHitboxes[index].active = false;
      }
    });
    
    return hitbox;
  }

  createEnemyAttackHitbox(enemy, damage, width = 40, height = 30) {
    const hitbox = this.scene.add.zone(
      enemy.x + (enemy.facing * 30),
      enemy.y,
      width,
      height
    );
    this.scene.physics.add.existing(hitbox, false);
    
    // Add to active hitboxes
    this.activeHitboxes.push({
      zone: hitbox,
      damage: damage,
      active: true,
      owner: 'enemy'
    });
    
    // Destroy after delay
    this.scene.time.delayedCall(100, () => {
      hitbox.destroy();
      const index = this.activeHitboxes.findIndex(h => h.zone === hitbox);
      if (index !== -1) {
        this.activeHitboxes[index].active = false;
      }
    });
    
    return hitbox;
  }

  checkHitboxCollisions() {
    const player = this.scene.player;
    const enemies = this.scene.enemyManager?.getActiveEnemies() || [];
    
    this.activeHitboxes.forEach(hitbox => {
      if (!hitbox.active || !hitbox.zone.active) return;
      
      if (hitbox.owner === 'player') {
        // Check player hitbox against enemies
        enemies.forEach(enemy => {
          if (Phaser.Geom.Intersects.RectangleToRectangle(
            hitbox.zone.getBounds(),
            enemy.getBounds()
          )) {
            this.applyDamage(enemy, hitbox.damage);
            
            // Knockback effect
            const knockback = 150;
            enemy.setVelocityX(player.facing * knockback);
            
            // Hit effect using ParticleManager
            this.createHitEffect(enemy.x, enemy.y, hitbox.damage);
          }
        });
      } else if (hitbox.owner === 'enemy') {
        // Check enemy hitbox against player
        if (Phaser.Geom.Intersects.RectangleToRectangle(
          hitbox.zone.getBounds(),
          player.getBounds()
        )) {
          if (!player.isInvulnerable) {
            this.applyDamage(player, hitbox.damage);
          }
        }
      }
    });
  }

  applyDamage(target, amount) {
    if (target.takeDamage) {
      target.takeDamage(amount);
    }
  }

  /**
   * Create hit effect using ParticleManager
   * @param {number} x - X position
   * @param {number} y - Y position
   * @param {number} damage - Damage amount (affects intensity)
   */
  createHitEffect(x, y, damage = 10) {
    if (!this.scene.particleManager) {
      console.warn('ParticleManager not available');
      return;
    }
    
    // Scale intensity with damage
    const intensity = Math.min(15, Math.max(5, Math.floor(damage / 5)));
    
    this.scene.particleManager.createHitEffect(x, y, { intensity });
  }

  cleanup() {
    // Destroy all active hitboxes
    this.activeHitboxes.forEach(hitbox => {
      if (hitbox.zone && hitbox.zone.active) {
        hitbox.zone.destroy();
      }
    });
    this.activeHitboxes = [];
  }
}
