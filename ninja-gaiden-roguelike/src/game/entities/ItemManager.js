import Phaser from 'phaser';
import { GameConfig } from '../config';

export class ItemManager {
  constructor(scene) {
    this.scene = scene;
    this.items = this.scene.physics.add.group();
    this.dropChance = 0.3; // 30% chance to drop item
  }

  update(delta) {
    const player = this.scene.player;
    
    // Check for item collection
    this.items.getChildren().forEach(item => {
      if (!item.active) return;
      
      // Check distance to player
      const distance = Phaser.Math.Distance.Between(
        item.x, item.y,
        player.x, player.y
      );
      
      // Collect if close enough
      if (distance < 30) {
        this.collectItem(item);
      }
      
      // Magnetic pull when very close
      if (distance < 60) {
        const angle = Phaser.Math.Angle.Between(item.x, item.y, player.x, player.y);
        const speed = 150 * (1 - distance / 60);
        item.setVelocity(
          Math.cos(angle) * speed,
          Math.sin(angle) * speed
        );
      }
    });
  }

  dropItem(x, y) {
    // Random chance to drop
    if (Math.random() > this.dropChance) return;
    
    // Determine item type
    const itemType = this.getRandomItemType();
    
    // Create item
    const item = this.items.create(x, y - 20, `${itemType}_item`);
    item.setData('type', itemType);
    
    // Add floating animation
    this.scene.tweens.add({
      targets: item,
      y: item.y - 10,
      duration: 500,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut'
    });
    
    // Setup collision with platforms
    this.scene.physics.add.collider(item, this.scene.platforms);
    
    // Auto-destroy after 10 seconds
    this.scene.time.delayedCall(10000, () => {
      if (item.active) {
        this.scene.tweens.add({
          targets: item,
          alpha: 0,
          duration: 500,
          onComplete: () => item.destroy()
        });
      }
    });
    
    return item;
  }

  getRandomItemType() {
    const types = ['health', 'energy', 'power', 'score'];
    const weights = [0.4, 0.3, 0.1, 0.2]; // Probability weights
    
    const random = Math.random();
    let cumulative = 0;
    
    for (let i = 0; i < types.length; i++) {
      cumulative += weights[i];
      if (random <= cumulative) {
        return types[i];
      }
    }
    
    return 'score';
  }

  collectItem(item) {
    const type = item.getData('type');
    const player = this.scene.player;
    
    // Apply item effect
    switch (type) {
      case 'health':
        player.heal(GameConfig.items.healthPotion.healAmount);
        this.createCollectEffect(item.x, item.y, GameConfig.items.healthPotion.color);
        break;
        
      case 'energy':
        player.addEnergy(GameConfig.items.energyPotion.energyAmount);
        this.createCollectEffect(item.x, item.y, GameConfig.items.energyPotion.color);
        break;
        
      case 'power':
        this.applyPowerUp(player);
        this.createCollectEffect(item.x, item.y, GameConfig.items.powerUp.color);
        break;
        
      case 'score':
        this.scene.score += GameConfig.items.scoreGem.points;
        this.createCollectEffect(item.x, item.y, GameConfig.items.scoreGem.color);
        break;
    }
    
    // Add score for AI training
    if (this.scene.gameMode !== GameConfig.modes.MANUAL) {
      this.scene.rewardFunction?.addImmediateReward(GameConfig.rewards.collectItem);
    }
    
    // Update HUD
    this.scene.hud?.updateScore(this.scene.score);
    
    // Remove item
    item.destroy();
  }

  applyPowerUp(player) {
    // Temporarily boost attack damage
    const originalDamage = GameConfig.player.attackDamage;
    GameConfig.player.attackDamage *= GameConfig.items.powerUp.damageBoost;
    
    // Visual effect
    player.setTint(0xffe66d);
    
    // Reset after duration
    this.scene.time.delayedCall(GameConfig.items.powerUp.duration, () => {
      GameConfig.player.attackDamage = originalDamage;
      player.clearTint();
    });
  }

  createCollectEffect(x, y, color) {
    // Use ParticleManager if available
    if (this.scene.particleManager) {
      // Determine item type from color for particle effect
      let itemType = 'score';
      if (color === GameConfig.items.healthPotion.color) itemType = 'health';
      else if (color === GameConfig.items.energyPotion.color) itemType = 'energy';
      else if (color === GameConfig.items.powerUp.color) itemType = 'powerUp';
      
      this.scene.particleManager.createItemPickupEffect(x, y, itemType);
    } else {
      // Fallback to inline particles if ParticleManager not available
      const particles = this.scene.add.particles(x, y, 'particle', {
        speed: { min: 50, max: 100 },
        scale: { start: 0.5, end: 0 },
        lifespan: 400,
        quantity: 10,
        emitting: false,
        tint: Phaser.Display.Color.HexStringToColor(color).color
      });
      
      particles.explode();
      this.scene.time.delayedCall(500, () => particles.destroy());
    }
    
    // Score popup
    const popup = this.scene.add.text(x, y - 20, '+', {
      fontSize: '16px',
      fontFamily: 'monospace',
      color: color
    }).setOrigin(0.5);
    
    this.scene.tweens.add({
      targets: popup,
      y: y - 50,
      alpha: 0,
      duration: 800,
      onComplete: () => popup.destroy()
    });
  }

  getItemData() {
    return this.items.getChildren()
      .filter(item => item.active)
      .map(item => ({
        type: item.getData('type'),
        x: item.x,
        y: item.y
      }));
  }

  clear() {
    this.items.clear(true, true);
  }

  spawnItemAt(x, y, type) {
    const item = this.items.create(x, y, `${type}_item`);
    item.setData('type', type);
    
    // Add floating animation
    this.scene.tweens.add({
      targets: item,
      y: item.y - 10,
      duration: 500,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut'
    });
    
    return item;
  }

  getItemCounts() {
    const counts = { health: 0, energy: 0, power: 0, score: 0 };
    this.items.getChildren().forEach(item => {
      if (item.active) {
        const type = item.getData('type');
        if (counts[type] !== undefined) {
          counts[type]++;
        }
      }
    });
    return counts;
  }
}
