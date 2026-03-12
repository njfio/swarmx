/**
 * UpgradeSystem
 * Manages player upgrades, level-up choices, and upgrade effects
 */

import { CONFIG } from '../js/config.js';

export class UpgradeSystem {
  constructor(scene) {
    this.scene = scene;
    this.upgrades = [];
    this.activeBonuses = {};
  }
  
  reset() {
    this.upgrades = [];
    this.activeBonuses = {
      damageMultiplier: 0,
      dropSpeedMultiplier: 0,
      maxHealth: 0,
      xpMultiplier: 0,
      cooldownMultiplier: 0,
      lineDamageMultiplier: 0,
      multiShot: 0,
      piercing: false,
      magnetRange: 0,
      healthRegen: 0,
      critChance: 0,
      critDamage: 1,
      comboWindow: 0,
      damageReduction: 0
    };
  }
  
  getRandomUpgrades() {
    const available = [...CONFIG.UPGRADES];
    const choices = [];
    
    // Select random upgrades
    for (let i = 0; i < CONFIG.UPGRADE_CHOICES && available.length > 0; i++) {
      const index = Math.floor(Math.random() * available.length);
      choices.push(available.splice(index, 1)[0]);
    }
    
    return choices;
  }
  
  showUpgradeChoices() {
    const choices = this.getRandomUpgrades();
    
    // Pause game
    this.scene.isRunning = false;
    
    // Create upgrade popup
    const popup = document.createElement('div');
    popup.id = 'upgrade-popup';
    popup.innerHTML = `
      <h2>Level Up! Choose an Upgrade</h2>
      <div class="upgrade-options">
        ${choices.map((upgrade, i) => `
          <div class="upgrade-card" data-index="${i}">
            <h3>${upgrade.name}</h3>
            <p>${upgrade.description}</p>
          </div>
        `).join('')}
      </div>
    `;
    
    document.body.appendChild(popup);
    popup.style.display = 'block';
    
    // Add click handlers
    const cards = popup.querySelectorAll('.upgrade-card');
    cards.forEach((card, index) => {
      card.addEventListener('click', () => {
        this.selectUpgrade(choices[index]);
        popup.remove();
        this.scene.isRunning = true;
      });
    });
  }
  
  selectUpgrade(upgrade) {
    this.upgrades.push(upgrade);
    
    // Apply upgrade effect
    Object.entries(upgrade.effect).forEach(([key, value]) => {
      if (typeof value === 'boolean') {
        this.activeBonuses[key] = value;
      } else if (typeof value === 'number') {
        if (key.endsWith('Multiplier')) {
          this.activeBonuses[key] = (this.activeBonuses[key] || 0) + value;
        } else {
          this.activeBonuses[key] = (this.activeBonuses[key] || 0) + value;
        }
      }
    });
    
    // Apply immediate effects
    if (upgrade.effect.maxHealth) {
      this.scene.playerMaxHealth += upgrade.effect.maxHealth;
      this.scene.playerHealth += upgrade.effect.maxHealth;
    }
    
    // Log upgrade
    console.log(`Upgrade selected: ${upgrade.name}`);
  }
  
  getBonus(bonusKey) {
    return this.activeBonuses[bonusKey] || 0;
  }
  
  hasUpgrade(upgradeId) {
    return this.upgrades.some(u => u.id === upgradeId);
  }
  
  getUpgradeCount() {
    return this.upgrades.length;
  }
  
  getActiveUpgradeIds() {
    return this.upgrades.map(u => u.id);
  }
}

/**
 * WeaponEffect class for tetromino-based weapons
 */
export class WeaponEffect {
  constructor(type, config) {
    this.type = type;
    this.config = config;
    this.lastFiredTime = 0;
  }
  
  canFire(currentTime) {
    return currentTime - this.lastFiredTime >= this.config.cooldown;
  }
  
  fire(scene, x, y, enemies) {
    if (!this.canFire(scene.time.now)) return;
    
    this.lastFiredTime = scene.time.now;
    const damage = this.config.damage * (1 + scene.upgradeSystem.getBonus('damageMultiplier'));
    
    switch (this.config.range) {
      case 'line':
        this.fireLineEffect(scene, x, y, damage);
        break;
      case 'area':
        this.fireAreaEffect(scene, x, y, damage);
        break;
      case 'chain':
        this.fireChainEffect(scene, x, y, damage, enemies);
        break;
      case 'self':
        this.fireSelfEffect(scene, damage);
        break;
    }
  }
  
  fireLineEffect(scene, x, y, damage) {
    // Fire projectiles in cardinal directions
    const directions = [
      { vx: 0, vy: -500 },  // Up
      { vx: 0, vy: 500 },   // Down
      { vx: -500, vy: 0 },  // Left
      { vx: 500, vy: 0 }    // Right
    ];
    
    const multiShot = scene.upgradeSystem.getBonus('multiShot');
    const shots = 1 + multiShot;
    
    for (let i = 0; i < shots; i++) {
      directions.forEach(dir => {
        scene.fireProjectile(x, y, dir.vx, dir.vy, damage, this.type);
      });
    }
  }
  
  fireAreaEffect(scene, x, y, damage) {
    const radius = this.config.radius * (1 + scene.upgradeSystem.getBonus('magnetRange'));
    const enemies = scene.enemyManager.getEnemiesInRadius(x, y, radius);
    
    enemies.forEach(enemy => {
      enemy.takeDamage(damage);
      
      // Apply additional effects
      if (this.config.duration && this.type === 'poison') {
        // Apply poison DOT
        this.applyPoison(scene, enemy, damage, this.config.duration);
      }
      
      if (this.config.slow && this.type === 'ice') {
        // Apply slow effect
        enemy.speed *= this.config.slow;
        setTimeout(() => {
          enemy.speed /= this.config.slow;
        }, this.config.duration || 3000);
      }
    });
    
    // Visual effect
    scene.createExplosion(x, y, radius);
  }
  
  fireChainEffect(scene, x, y, damage, enemies) {
    const chains = this.config.chains;
    let currentX = x;
    let currentY = y;
    let chainedEnemies = [];
    
    for (let i = 0; i < chains; i++) {
      // Find nearest unchained enemy
      let nearestEnemy = null;
      let nearestDist = Infinity;
      
      enemies.forEach(enemy => {
        if (!chainedEnemies.includes(enemy)) {
          const dx = enemy.x - currentX;
          const dy = enemy.y - currentY;
          const dist = Math.sqrt(dx * dx + dy * dy);
          
          if (dist < nearestDist && dist < 200) {
            nearestDist = dist;
            nearestEnemy = enemy;
          }
        }
      });
      
      if (nearestEnemy) {
        nearestEnemy.takeDamage(damage);
        chainedEnemies.push(nearestEnemy);
        
        // Create lightning visual
        scene.particles.push({
          x: currentX,
          y: currentY,
          vx: 0,
          vy: 0,
          life: 200,
          maxLife: 200,
          color: 0xffff00,
          size: 10,
          alpha: 1,
          targetX: nearestEnemy.x,
          targetY: nearestEnemy.y,
          type: 'lightning'
        });
        
        currentX = nearestEnemy.x;
        currentY = nearestEnemy.y;
      } else {
        break;
      }
    }
  }
  
  fireSelfEffect(scene, damage) {
    // Shield effect - absorbs damage
    scene.playerShield = {
      active: true,
      absorbAmount: damage,
      endTime: scene.time.now + this.config.duration
    };
  }
  
  applyPoison(scene, enemy, damage, duration) {
    const tickRate = 500;
    const ticks = duration / tickRate;
    let tickCount = 0;
    
    const poisonInterval = setInterval(() => {
      if (enemy.health <= 0 || tickCount >= ticks) {
        clearInterval(poisonInterval);
        return;
      }
      
      enemy.takeDamage(damage * 0.2); // 20% of initial damage per tick
      tickCount++;
    }, tickRate);
  }
}

/**
 * Weapon Manager
 */
export class WeaponManager {
  constructor(scene) {
    this.scene = scene;
    this.weapons = new Map();
    this.initWeapons();
  }
  
  initWeapons() {
    Object.entries(CONFIG.WEAPONS).forEach(([type, config]) => {
      this.weapons.set(type, new WeaponEffect(type, config));
    });
  }
  
  fireWeapon(type, x, y) {
    const weapon = this.weapons.get(type);
    if (weapon) {
      const enemies = this.scene.enemyManager.enemies;
      weapon.fire(this.scene, x, y, enemies);
    }
  }
  
  fireLineClearWeapon(tetrominoType) {
    const weaponType = CONFIG.PIECES[tetrominoType]?.weapon;
    if (weaponType) {
      const x = CONFIG.GRID_OFFSET_X + (CONFIG.GRID_WIDTH * CONFIG.CELL_SIZE) / 2;
      const y = CONFIG.GRID_OFFSET_Y + (CONFIG.GRID_HEIGHT * CONFIG.CELL_SIZE) / 2;
      this.fireWeapon(weaponType, x, y);
    }
  }
}
