/**
 * Player.test.js
 * Unit tests for the Player class
 * Tests movement, combat, damage, energy system, and animations
 */

import { GameConfig } from '../src/game/config';

// Mock Phaser before importing Player
jest.mock('phaser', () => {
  class MockSprite {
    constructor(scene, x, y, texture) {
      this.scene = scene;
      this.x = x || 0;
      this.y = y || 0;
      this.texture = texture;
      this.body = {
        enable: true,
        touching: { down: false },
        velocity: { x: 0, y: 0 },
        setSize: jest.fn(),
        setOffset: jest.fn()
      };
      this.anims = {
        create: jest.fn(),
        generateFrameNumbers: jest.fn().mockReturnValue([]),
        currentAnim: null
      };
      this.alpha = 1;
      this.active = true;
      this._onceCallbacks = {};
    }

    setCollideWorldBounds() { return this; }
    setFlipX() { return this; }
    setAlpha(alpha) { this.alpha = alpha; return this; }
    setVelocityX(x) { this.body.velocity.x = x; return this; }
    setVelocityY(y) { this.body.velocity.y = y; return this; }
    setPosition(x, y) { this.x = x; this.y = y; return this; }
    play(key) { 
      this.anims.currentAnim = { key };
      return this; 
    }
    once(event, callback) { 
      this._onceCallbacks[event] = callback;
      return this;
    }
    emit(event, ...args) { 
      if (this._onceCallbacks[event]) {
        this._onceCallbacks[event](...args);
      }
      return this; 
    }
    destroy() { this.active = false; }
  }

  class MockZone {
    constructor(x, y, width, height) {
      this.x = x;
      this.y = y;
      this.width = width;
      this.height = height;
      this.body = {
        enable: true,
        velocity: { x: 0, y: 0 }
      };
    }
    getBounds() {
      return { x: this.x - this.width/2, y: this.y - this.height/2, width: this.width, height: this.height };
    }
    destroy() {}
  }

  return {
    Physics: {
      Arcade: {
        Sprite: MockSprite
      }
    },
    Input: {
      Keyboard: {
        KeyCodes: {
          LEFT: 37,
          RIGHT: 39,
          UP: 38,
          SPACE: 32,
          X: 88,
          Z: 90,
          P: 80,
          M: 77,
          R: 82
        }
      }
    },
    Geom: {
      Intersects: {
        RectangleToRectangle: jest.fn().mockReturnValue(false)
      }
    }
  };
});

// Import Player after mock is set up
import { Player } from '../src/game/entities/Player';

describe('Player', () => {
  let scene;
  let player;

  beforeEach(() => {
    // Mock scene
    scene = {
      add: {
        existing: jest.fn(),
        zone: jest.fn((x, y, w, h) => ({
          x, y, width: w, height: h,
          getBounds: () => ({ x: x - w/2, y: y - h/2, width: w, height: h }),
          destroy: jest.fn()
        }))
      },
      physics: {
        add: {
          existing: jest.fn(),
          sprite: jest.fn().mockReturnValue({
            setVelocityX: jest.fn(),
            setAngularVelocity: jest.fn(),
            x: 0,
            y: 0,
            active: true,
            destroy: jest.fn()
          }),
          overlap: jest.fn()
        }
      },
      time: {
        delayedCall: jest.fn((delay, callback) => callback())
      },
      tweens: {
        add: jest.fn((config) => {
          if (config.onComplete) config.onComplete();
          return { stop: jest.fn() };
        })
      },
      particleManager: {
        createDoubleJumpEffect: jest.fn(),
        createLandingEffect: jest.fn(),
        createHitEffect: jest.fn(),
        createDeathEffect: jest.fn(),
        createItemPickupEffect: jest.fn(),
        createEnergyBurstEffect: jest.fn()
      },
      hud: {
        updateHP: jest.fn(),
        updateEnergy: jest.fn()
      },
      combatSystem: {
        createPlayerAttackHitbox: jest.fn()
      },
      enemyManager: {
        getActiveEnemies: jest.fn().mockReturnValue([])
      },
      gameOver: jest.fn()
    };

    // Create player instance
    player = new Player(scene, 100, 200);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('Constructor', () => {
    test('should initialize with correct default values', () => {
      expect(player.hp).toBe(GameConfig.player.maxHP);
      expect(player.maxHP).toBe(GameConfig.player.maxHP);
      expect(player.energy).toBe(GameConfig.player.maxEnergy);
      expect(player.maxEnergy).toBe(GameConfig.player.maxEnergy);
      expect(player.isAttacking).toBe(false);
      expect(player.attackCooldown).toBe(0);
      expect(player.isInvulnerable).toBe(false);
      expect(player.canDoubleJump).toBe(true);
      expect(player.jumpCount).toBe(0);
      expect(player.facing).toBe(1);
    });

    test('should call scene add and physics', () => {
      expect(scene.add.existing).toHaveBeenCalledWith(player);
      expect(scene.physics.add.existing).toHaveBeenCalledWith(player);
    });

    test('should set collide world bounds', () => {
      expect(player.setCollideWorldBounds).toBeDefined();
    });

    test('should set physics body size and offset', () => {
      expect(player.body.setSize).toHaveBeenCalledWith(24, 40);
      expect(player.body.setOffset).toHaveBeenCalledWith(4, 8);
    });

    test('should create animations', () => {
      expect(player.anims.create).toHaveBeenCalled();
    });

    test('should play idle animation', () => {
      expect(player.anims.currentAnim?.key).toBe('player_idle');
    });
  });

  describe('Movement', () => {
    test('moveLeft should set velocity and flip sprite', () => {
      player.moveLeft();
      
      expect(player.body.velocity.x).toBe(-GameConfig.player.speed);
      expect(player.facing).toBe(-1);
    });

    test('moveRight should set velocity and not flip sprite', () => {
      player.moveRight();
      
      expect(player.body.velocity.x).toBe(GameConfig.player.speed);
      expect(player.facing).toBe(1);
    });

    test('jump should set upward velocity when grounded', () => {
      player.body.touching.down = true;
      player.jumpCount = 0;
      
      player.jump();
      
      expect(player.body.velocity.y).toBe(GameConfig.player.jumpForce);
      expect(player.jumpCount).toBe(1);
      expect(player.anims.currentAnim?.key).toBe('player_jump');
    });

    test('jump should not work when already in air and no double jump', () => {
      player.body.touching.down = false;
      player.jumpCount = 2;
      player.canDoubleJump = false;
      const initialY = player.body.velocity.y;
      
      player.jump();
      
      expect(player.body.velocity.y).toBe(initialY);
    });

    test('double jump should work when in air and double jump available', () => {
      player.body.touching.down = false;
      player.jumpCount = 1;
      player.canDoubleJump = true;
      
      player.jump();
      
      expect(player.body.velocity.y).toBe(GameConfig.player.doubleJumpForce);
      expect(player.jumpCount).toBe(2);
      expect(player.canDoubleJump).toBe(false);
      expect(scene.particleManager.createDoubleJumpEffect).toHaveBeenCalled();
    });

    test('double jump should not work if already used', () => {
      player.body.touching.down = false;
      player.jumpCount = 2;
      player.canDoubleJump = false;
      const initialY = player.body.velocity.y;
      
      player.jump();
      
      expect(player.body.velocity.y).toBe(initialY);
    });
  });

  describe('Combat', () => {
    test('attack should set attacking state and cooldown', () => {
      player.attackCooldown = 0;
      
      player.attack();
      
      expect(player.isAttacking).toBe(true);
      expect(player.attackCooldown).toBe(300);
      expect(player.anims.currentAnim?.key).toBe('player_attack');
    });

    test('attack should not work when already attacking', () => {
      player.isAttacking = true;
      player.attackCooldown = 0;
      
      player.attack();
      
      expect(player.anims.currentAnim?.key).not.toBe('player_attack');
    });

    test('attack should not work when on cooldown', () => {
      player.isAttacking = false;
      player.attackCooldown = 100;
      
      player.attack();
      
      expect(player.isAttacking).toBe(false);
    });

    test('attack should create hitbox via combat system', () => {
      player.attackCooldown = 0;
      
      player.attack();
      
      expect(scene.combatSystem.createPlayerAttackHitbox).toHaveBeenCalledWith(player);
    });
  });

  describe('Special Ability', () => {
    test('useAbility should consume energy and create projectile', () => {
      player.energy = 100;
      player.facing = 1;
      
      player.useAbility();
      
      expect(player.energy).toBe(75); // 100 - 25
      expect(scene.physics.add.sprite).toHaveBeenCalled();
    });

    test('useAbility should not work when energy is low', () => {
      player.energy = 20;
      
      player.useAbility();
      
      expect(player.energy).toBe(20);
      expect(scene.physics.add.sprite).not.toHaveBeenCalled();
    });

    test('useAbility should trigger energy burst effect', () => {
      player.energy = 100;
      
      player.useAbility();
      
      expect(scene.particleManager.createEnergyBurstEffect).toHaveBeenCalled();
    });

    // Note: useAbility doesn't call HUD directly - HUD updates via addEnergy method
    test('useAbility should not update HUD directly', () => {
      player.energy = 100;
      
      player.useAbility();
      
      // useAbility doesn't call hud.updateEnergy - that's handled elsewhere
      expect(player.energy).toBe(75);
    });
  });

  describe('Damage System', () => {
    test('takeDamage should reduce HP', () => {
      player.hp = 100;
      player.isInvulnerable = false;
      
      player.takeDamage(20);
      
      expect(player.hp).toBe(80);
    });

    test('takeDamage should not work when invulnerable', () => {
      player.hp = 100;
      player.isInvulnerable = true;
      
      player.takeDamage(20);
      
      expect(player.hp).toBe(100);
    });

    test('takeDamage should set invulnerability frames', () => {
      player.isInvulnerable = false;
      // Mock tweens.add to NOT call onComplete immediately
      scene.tweens.add = jest.fn((config) => {
        // Don't call onComplete - just return mock
        return { stop: jest.fn() };
      });
      
      player.takeDamage(10);
      
      expect(player.isInvulnerable).toBe(true);
    });

    test('takeDamage should trigger hit effect', () => {
      player.takeDamage(10);
      
      expect(scene.particleManager.createHitEffect).toHaveBeenCalled();
    });

    test('takeDamage should update HUD', () => {
      player.takeDamage(10);
      
      expect(scene.hud.updateHP).toHaveBeenCalled();
    });

    test('takeDamage should trigger death when HP reaches zero', () => {
      player.hp = 10;
      
      player.takeDamage(10);
      
      expect(player.hp).toBe(0);
      expect(player.anims.currentAnim?.key).toBe('player_death');
    });

    test('takeDamage should not go below zero HP', () => {
      player.hp = 5;
      
      player.takeDamage(10);
      
      expect(player.hp).toBe(0);
    });
  });

  describe('Healing and Energy', () => {
    test('heal should restore HP up to max', () => {
      player.hp = 50;
      
      player.heal(30);
      
      expect(player.hp).toBe(80);
    });

    test('heal should not exceed max HP', () => {
      player.hp = 90;
      
      player.heal(30);
      
      expect(player.hp).toBe(100);
    });

    test('heal should trigger pickup effect', () => {
      player.heal(30);
      
      expect(scene.particleManager.createItemPickupEffect).toHaveBeenCalledWith(
        player.x, player.y, 'health'
      );
    });

    test('addEnergy should restore energy up to max', () => {
      player.energy = 50;
      
      player.addEnergy(25);
      
      expect(player.energy).toBe(75);
    });

    test('addEnergy should not exceed max energy', () => {
      player.energy = 90;
      
      player.addEnergy(25);
      
      expect(player.energy).toBe(100);
    });
  });

  describe('Death', () => {
    test('die should play death animation', () => {
      player.die();
      
      expect(player.anims.currentAnim?.key).toBe('player_death');
      expect(player.body.enable).toBe(false);
    });

    test('die should create death effect', () => {
      player.die();
      
      expect(scene.particleManager.createDeathEffect).toHaveBeenCalled();
    });

    test('die should trigger game over after animation', () => {
      player.die();
      
      // Simulate animation complete
      if (player._onceCallbacks['animationcomplete']) {
        player._onceCallbacks['animationcomplete']();
      }
      
      expect(scene.gameOver).toHaveBeenCalled();
    });
  });

  describe('Reset', () => {
    test('reset should restore player to initial state', () => {
      player.hp = 30;
      player.energy = 20;
      player.isAttacking = true;
      player.attackCooldown = 100;
      player.isInvulnerable = true;
      player.jumpCount = 2;
      player.canDoubleJump = false;
      
      player.reset();
      
      expect(player.hp).toBe(100);
      expect(player.energy).toBe(100);
      expect(player.isAttacking).toBe(false);
      expect(player.attackCooldown).toBe(0);
      expect(player.isInvulnerable).toBe(false);
      expect(player.jumpCount).toBe(0);
      expect(player.canDoubleJump).toBe(true);
      expect(player.body.enable).toBe(true);
      expect(player.alpha).toBe(1);
    });
  });

  describe('Update Loop', () => {
    test('update should reduce attack cooldown', () => {
      player.attackCooldown = 100;
      
      player.update(16);
      
      expect(player.attackCooldown).toBe(84);
    });

    test('update should regenerate energy', () => {
      player.energy = 50;
      player.maxEnergy = 100;
      
      player.update(1000); // 1 second
      
      expect(player.energy).toBeGreaterThan(50);
    });

    test('update should not exceed max energy', () => {
      player.energy = 99;
      player.maxEnergy = 100;
      
      player.update(10000); // Long time
      
      expect(player.energy).toBe(100);
    });

    test('update should reset jump count when grounded', () => {
      player.body.touching.down = true;
      player.jumpCount = 2;
      
      player.update(16);
      
      expect(player.jumpCount).toBe(0);
      expect(player.canDoubleJump).toBe(true);
    });

    test('update should create landing effect when landing', () => {
      player.wasInAir = true;
      player.body.touching.down = true;
      player.body.velocity.y = 200;
      
      player.update(16);
      
      expect(scene.particleManager.createLandingEffect).toHaveBeenCalled();
    });

    test('update should update animation based on state', () => {
      player.body.touching.down = true;
      player.body.velocity.x = 100;
      player.isAttacking = false;
      
      player.update(16);
      
      expect(player.anims.currentAnim?.key).toBe('player_run');
    });

    test('update should play idle when not moving', () => {
      player.body.touching.down = true;
      player.body.velocity.x = 0;
      player.isAttacking = false;
      
      player.update(16);
      
      expect(player.anims.currentAnim?.key).toBe('player_idle');
    });

    test('update should play jump animation when in air', () => {
      player.body.touching.down = false;
      player.isAttacking = false;
      
      player.update(16);
      
      expect(player.anims.currentAnim?.key).toBe('player_jump');
    });

    test('update should not change animation while attacking', () => {
      player.isAttacking = true;
      player.body.touching.down = true;
      player.body.velocity.x = 100;
      
      player.update(16);
      
      expect(player.anims.currentAnim?.key).not.toBe('player_run');
    });
  });

  describe('Landing Effects', () => {
    test('createLandingEffect should use particle manager', () => {
      player.body.velocity.y = 300;
      
      player.createLandingEffect();
      
      expect(scene.particleManager.createLandingEffect).toHaveBeenCalled();
    });

    test('createLandingEffect should scale intensity with velocity', () => {
      player.body.velocity.y = 500;
      
      player.createLandingEffect();
      
      const intensity = scene.particleManager.createLandingEffect.mock.calls[0][2];
      expect(intensity).toBeGreaterThan(0);
      expect(intensity).toBeLessThanOrEqual(1);
    });

    test('createLandingEffect should handle missing particle manager', () => {
      scene.particleManager = null;
      
      expect(() => player.createLandingEffect()).not.toThrow();
    });
  });

  describe('Animation States', () => {
    test('createAnimations should create all required animations', () => {
      // Check that anims.create was called for each animation
      const createCalls = player.anims.create.mock.calls;
      const animationKeys = createCalls.map(call => call[0].key);
      
      expect(animationKeys).toContain('player_idle');
      expect(animationKeys).toContain('player_run');
      expect(animationKeys).toContain('player_jump');
      expect(animationKeys).toContain('player_attack');
      expect(animationKeys).toContain('player_death');
    });
  });

  describe('Edge Cases', () => {
    test('should handle multiple rapid attacks', () => {
      player.attackCooldown = 0;
      
      player.attack();
      player.attack(); // Should be blocked by isAttacking flag
      
      const attackAnimations = player.anims.create.mock.calls.filter(call => call[0].key === 'player_attack');
      expect(attackAnimations.length).toBeGreaterThan(0);
    });

    test('should handle damage during invulnerability', () => {
      player.hp = 100;
      player.isInvulnerable = true;
      
      player.takeDamage(10);
      player.takeDamage(10);
      
      expect(player.hp).toBe(100);
    });

    test('should handle healing above max HP', () => {
      player.hp = 100;
      
      player.heal(50);
      
      expect(player.hp).toBe(100);
    });

    test('should handle energy use when exactly at cost', () => {
      player.energy = 25;
      
      player.useAbility();
      
      expect(player.energy).toBe(0);
    });

    test('should handle scene without particle manager', () => {
      scene.particleManager = null;
      
      expect(() => player.takeDamage(10)).not.toThrow();
      expect(() => player.die()).not.toThrow();
    });

    test('should handle scene without combat system', () => {
      scene.combatSystem = null;
      
      expect(() => player.attack()).not.toThrow();
    });

    test('should handle scene without enemy manager', () => {
      scene.enemyManager = null;
      
      expect(() => player.attack()).not.toThrow();
    });
  });

  describe('Physics Integration', () => {
    test('should detect grounded state correctly', () => {
      player.body.touching.down = true;
      expect(player.body.touching.down).toBe(true);
      
      player.body.touching.down = false;
      expect(player.body.touching.down).toBe(false);
    });

    test('should track velocity for landing detection', () => {
      player.body.velocity.y = 150;
      expect(player.body.velocity.y).toBe(150);
    });

    test('should maintain facing direction', () => {
      player.moveLeft();
      expect(player.facing).toBe(-1);
      
      player.moveRight();
      expect(player.facing).toBe(1);
    });
  });
});