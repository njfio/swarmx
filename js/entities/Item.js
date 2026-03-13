import { TILE_SIZE } from '../utils/Constants.js';

export default class Item {
    constructor(scene, x, y, type = 'health_potion') {
        this.scene = scene;
        this.type = type;
        this.x = x;
        this.y = y;
        
        // Different item types
        this.config = {
            health_potion: {
                healAmount: 25,
                score: 5
            }
        }[type] || { healAmount: 25, score: 5 };
        
        // Create sprite
        this.sprite = scene.add.image(x * TILE_SIZE, y * TILE_SIZE, type).setOrigin(0);
        this.sprite.setDepth(3);
        
        // Add a subtle animation (pulsing)
        this.pulseTween = scene.tweens.add({
            targets: this.sprite,
            alpha: 0.7,
            duration: 500,
            yoyo: true,
            repeat: -1,
            ease: 'Sine.easeInOut'
        });
    }

    collect(player) {
        if (this.type === 'health_potion') {
            const oldHealth = player.health;
            player.health = Math.min(player.maxHealth, player.health + this.config.healAmount);
            return {
                type: this.type,
                healAmount: player.health - oldHealth,
                score: this.config.score
            };
        }
        return null;
    }

    destroy() {
        if (this.pulseTween) {
            this.pulseTween.stop();
        }
        this.sprite.destroy();
    }
}
