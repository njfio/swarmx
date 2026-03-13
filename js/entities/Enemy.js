import { TILE_SIZE, ENEMY_TYPES } from '../utils/Constants.js';

export default class Enemy {
    constructor(scene, x, y, type, level = 1) {
        this.scene = scene;
        this.type = type;
        this.x = x;
        this.y = y;
        
        const enemyType = ENEMY_TYPES[type];
        const levelMultiplier = 1 + (level - 1) * 0.2;
        
        this.health = Math.floor(enemyType.health * levelMultiplier);
        this.maxHealth = this.health;
        this.damage = Math.floor(enemyType.damage * levelMultiplier);
        this.speed = enemyType.speed;
        this.xp = enemyType.xp;
        this.color = enemyType.color;
        
        // Create sprite
        const textureKey = type.toLowerCase();
        this.sprite = scene.add.image(x * TILE_SIZE, y * TILE_SIZE, textureKey).setOrigin(0);
        this.sprite.setDepth(5);
        
        // Create health bar
        this.healthBar = scene.add.graphics();
        this.healthBar.setDepth(6);
        
        this.updateHealthBar();
    }

    moveTo(x, y) {
        this.x = x;
        this.y = y;
        this.sprite.setPosition(x * TILE_SIZE, y * TILE_SIZE);
        this.updateHealthBar();
    }

    takeDamage(amount) {
        this.health -= amount;
        this.updateHealthBar();
        return this.health <= 0;
    }

    updateHealthBar() {
        const bar = this.healthBar;
        bar.clear();
        
        const width = TILE_SIZE;
        const height = 3;
        const x = this.x * TILE_SIZE;
        const y = this.y * TILE_SIZE - 5;
        
        // Background
        bar.fillStyle(0x333333);
        bar.fillRect(x, y, width, height);
        
        // Health
        const healthPercent = this.health / this.maxHealth;
        bar.fillStyle(0xff4444);
        bar.fillRect(x, y, width * healthPercent, height);
    }

    destroy() {
        this.sprite.destroy();
        this.healthBar.destroy();
    }
}
