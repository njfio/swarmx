/**
 * Enemy - Individual enemy entity with behavior
 */

import { CONFIG } from '../config.js';

export class Enemy {
  constructor() {
    this.reset();
  }

  /**
   * Reset enemy state for reuse from pool
   */
  reset() {
    this.active = false;
    this.type = null;
    this.x = 0;
    this.y = 0;
    this.health = 0;
    this.maxHealth = 0;
    this.speed = 0;
    this.damage = 0;
    this.xpValue = 0;
    this.color = 0xffffff;
    this.isBoss = false;
    this.shootsProjectile = false;
    this.shootTimer = 0;
    this.shootCooldown = 2000;
    this.frozen = false;
    this.frozenTimer = 0;
    this.poisoned = false;
    this.poisonTimer = 0;
    this.poisonDamage = 0;
    this.burning = false;
    this.burnTimer = 0;
    this.burnDamage = 0;
    this.width = CONFIG.ENEMY.SIZE;
    this.height = CONFIG.ENEMY.SIZE;
    this.targetX = 0;
    this.targetY = 0;
    this._poolId = -1;
  }

  /**
   * Initialize enemy for spawning
   * @param {string} type - Enemy type
   * @param {number} wave - Current wave number
   * @param {number} x - Spawn X position
   * @param {number} y - Spawn Y position
   */
  init(type, wave, x, y) {
    const config = CONFIG.ENEMY.TYPES[type];
    if (!config) {
      console.error(`Unknown enemy type: ${type}`);
      return;
    }

    const difficultyScale = Math.pow(CONFIG.WAVES.DIFFICULTY_SCALE, wave - 1);

    this.active = true;
    this.type = type;
    this.x = x;
    this.y = y;
    this.maxHealth = Math.floor(config.health * difficultyScale);
    this.health = this.maxHealth;
    this.speed = config.speed * Math.min(difficultyScale, 2); // Cap speed scaling
    this.damage = Math.floor(config.damage * difficultyScale);
    this.xpValue = config.xp + Math.floor(wave * 2);
    this.color = config.color;
    this.isBoss = config.isBoss || false;
    this.shootsProjectile = config.shootsProjectile || false;
    
    if (this.isBoss) {
      this.width = CONFIG.ENEMY.SIZE * 2;
      this.height = CONFIG.ENEMY.SIZE * 2;
    }
  }

  /**
   * Update enemy state
   * @param {number} delta - Time since last update (ms)
   * @param {number} playerX - Player/grid center X
   * @param {number} playerY - Player/grid center Y
   * @returns {Object|null} Projectile to fire, or null
   */
  update(delta, playerX, playerY) {
    if (!this.active) return null;

    // Update status effects
    this.updateStatusEffects(delta);

    // Skip movement if frozen
    if (this.frozen) {
      return null;
    }

    // Move toward player
    this.moveToward(playerX, playerY, delta);

    // Handle projectile shooting
    if (this.shootsProjectile) {
      return this.tryShoot(delta, playerX, playerY);
    }

    return null;
  }

  /**
   * Move toward target position
   * @param {number} targetX - Target X position
   * @param {number} targetY - Target Y position
   * @param {number} delta - Time delta
   */
  moveToward(targetX, targetY, delta) {
    const dx = targetX - this.x;
    const dy = targetY - this.y;
    const distance = Math.sqrt(dx * dx + dy * dy);

    if (distance > 0) {
      const speedMultiplier = this.frozen ? 0.3 : 1;
      const moveDistance = (this.speed * speedMultiplier * delta) / 1000;
      
      this.x += (dx / distance) * moveDistance;
      this.y += (dy / distance) * moveDistance;
    }

    this.targetX = targetX;
    this.targetY = targetY;
  }

  /**
   * Try to shoot a projectile
   * @param {number} delta - Time delta
   * @param {number} playerX - Player X
   * @param {number} playerY - Player Y
   * @returns {Object|null} Projectile data or null
   */
  tryShoot(delta, playerX, playerY) {
    this.shootTimer -= delta;

    if (this.shootTimer <= 0) {
      this.shootTimer = this.shootCooldown;

      const dx = playerX - this.x;
      const dy = playerY - this.y;
      const distance = Math.sqrt(dx * dx + dy * dy);

      if (distance > 0) {
        return {
          x: this.x,
          y: this.y,
          vx: (dx / distance) * 200,
          vy: (dy / distance) * 200,
          damage: Math.floor(this.damage * 0.5),
          color: this.color
        };
      }
    }

    return null;
  }

  /**
   * Update status effects (poison, burn, freeze)
   * @param {number} delta - Time delta
   */
  updateStatusEffects(delta) {
    // Update freeze
    if (this.frozen) {
      this.frozenTimer -= delta;
      if (this.frozenTimer <= 0) {
        this.frozen = false;
      }
    }

    // Update poison
    if (this.poisoned) {
      this.poisonTimer -= delta;
      if (this.poisonTimer <= 0) {
        this.poisoned = false;
      } else {
        // Apply poison damage
        this.takeDamage(this.poisonDamage * delta / 1000);
      }
    }

    // Update burn
    if (this.burning) {
      this.burnTimer -= delta;
      if (this.burnTimer <= 0) {
        this.burning = false;
      } else {
        // Apply burn damage
        this.takeDamage(this.burnDamage * delta / 1000);
      }
    }
  }

  /**
   * Take damage
   * @param {number} amount - Damage amount
   * @returns {boolean} True if enemy died
   */
  takeDamage(amount) {
    if (!this.active) return false;

    this.health -= amount;

    if (this.health <= 0) {
      this.health = 0;
      this.active = false;
      return true;
    }

    return false;
  }

  /**
   * Apply freeze effect
   * @param {number} duration - Freeze duration in ms
   */
  applyFreeze(duration) {
    this.frozen = true;
    this.frozenTimer = duration;
  }

  /**
   * Apply poison effect
   * @param {number} duration - Poison duration in ms
   * @param {number} damage - Damage per second
   */
  applyPoison(duration, damage) {
    this.poisoned = true;
    this.poisonTimer = duration;
    this.poisonDamage = damage;
  }

  /**
   * Apply burn effect
   * @param {number} duration - Burn duration in ms
   * @param {number} damage - Damage per second
   */
  applyBurn(duration, damage) {
    this.burning = true;
    this.burnTimer = duration;
    this.burnDamage = damage;
  }

  /**
   * Check if enemy is in range of a point
   * @param {number} x - Point X
   * @param {number} y - Point Y
   * @param {number} range - Range to check
   * @returns {boolean} True if in range
   */
  isInRange(x, y, range) {
    const dx = this.x - x;
    const dy = this.y - y;
    return Math.sqrt(dx * dx + dy * dy) <= range;
  }

  /**
   * Check collision with a rectangle
   * @param {number} rx - Rectangle X
   * @param {number} ry - Rectangle Y
   * @param {number} rw - Rectangle width
   * @param {number} rh - Rectangle height
   * @returns {boolean} True if colliding
   */
  collidesWithRect(rx, ry, rw, rh) {
    return (
      this.x < rx + rw &&
      this.x + this.width > rx &&
      this.y < ry + rh &&
      this.y + this.height > ry
    );
  }

  /**
   * Get health percentage
   * @returns {number} Health as percentage (0-1)
   */
  getHealthPercent() {
    return this.maxHealth > 0 ? this.health / this.maxHealth : 0;
  }

  /**
   * Get XP reward value
   * @returns {number} XP value
   */
  getXPReward() {
    return this.xpValue;
  }
}
