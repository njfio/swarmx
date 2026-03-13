import { TILE_SIZE, PLAYER } from '../utils/Constants.js';

export default class Player {
    constructor(scene, x, y) {
        this.scene = scene;
        this.x = x;
        this.y = y;
        this.health = PLAYER.health;
        this.maxHealth = PLAYER.health;
        this.damage = PLAYER.damage;
        
        // Create sprite
        this.sprite = scene.add.image(x * TILE_SIZE, y * TILE_SIZE, 'player').setOrigin(0);
        this.sprite.setDepth(10);
        
        // Create health bar
        this.healthBar = scene.add.graphics();
        this.healthBar.setDepth(11);
        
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
        if (this.health < 0) this.health = 0;
        this.updateHealthBar();
        return this.health <= 0;
    }

    heal(amount) {
        this.health = Math.min(this.maxHealth, this.health + amount);
        this.updateHealthBar();
    }

    updateHealthBar() {
        const bar = this.healthBar;
        bar.clear();
        
        const width = TILE_SIZE;
        const height = 4;
        const x = this.x * TILE_SIZE;
        const y = this.y * TILE_SIZE - 6;
        
        // Background
        bar.fillStyle(0x333333);
        bar.fillRect(x, y, width, height);
        
        // Health
        const healthPercent = this.health / this.maxHealth;
        const healthColor = healthPercent > 0.5 ? 0x00ff00 : (healthPercent > 0.25 ? 0xffff00 : 0xff0000);
        bar.fillStyle(healthColor);
        bar.fillRect(x, y, width * healthPercent, height);
    }

    destroy() {
        this.sprite.destroy();
        this.healthBar.destroy();
    }
}
