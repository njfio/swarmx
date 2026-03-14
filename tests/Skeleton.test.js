/**
 * Unit tests for Skeleton enemy class
 * Tests ranged attack behavior, bone projectiles, and AI
 */

// Mock Phaser
const mockPhaser = {
  Physics: {
    Arcade: {
      Sprite: class Sprite {
        constructor() {
          this.x = 100;
          this.y = 100;
          this.active = true;
          this.alpha = 1;
          this.body = {
            enable: true,
            velocity: { x: 0, y: 0 },
            touching: { down: false, left: false, right: false },
            blocked: { down: false, left: false, right: false },
            setSize: jest.fn().mockReturnThis(),
            setOffset: jest.fn().mockReturnThis(),
            setAllowGravity: jest.fn(),
            setGravityY: jest.fn()
          };
        }
        setCollideWorldBounds() { return this; }
        setBounce() { return this; }
        setGravityY() { return this; }
        setMaxVelocity() { return this; }
        setDragX() { return this; }
        setVelocity(x, y) {
          this.body.velocity.x = x;
          this.body.velocity.y = y;
          return this;
        }
        setVelocityX(x) {
          this.body.velocity.x = x;
          return this;
        }
        setFlipX(flip) {
          this.flipX = flip;
          return this;
        }
        setTintFill() { return this; }
        clearTint() { return this; }
        setTint() { return this; }
        setAlpha() { return this; }
        play(key) {
          this.currentAnim = { key };
          return this;
        }
        setTexture() { return this; }
        once() { return this; }
        setPosition(x, y) {
          this.x = x;
          this.y = y;
          return this;
        }
        destroy() {
          this.active = false;
        }
      }
    }
  },
  Math: {
    Distance: {
      Between: (x1, y1, x2, y2) => Math.sqrt(Math.pow(x2 - x1, 2) + Math.pow(y2 - y1, 2))
    },
    Angle: {
      Between: (x1, y1, x2, y2) => Math.atan2(y2 - y1, x2 - x1)
    },
    Between: (min, max) => Math.floor(Math.random() * (max - min + 1)) + min
  }
};

// Mock constants
jest.mock('../src/constants.js', () => ({
  COMBAT: {
    player: {
      maxHealth: 100,
      meleeDamage: 25,
      meleeRange: 40,
      meleeCooldown: 300,
      shurikenDamage: 15,
      shurikenSpeed: 400,
      maxShurikens: 10,
      invincibilityDuration: 1000
    },
    enemies: {
      skeleton: {
        health: 40,
        damage: 12,
        speed: 60,
        attackRange: 300,
        attackCooldown: 2000,
        projectileSpeed: 200,
        projectileDamage: 15
      },
      goblin: {
        health: 50,
        damage: 10,
        speed: 80,
        attackRange: 40,
        attackCooldown: 1000
      },
      bat: {
        health: 30,
        damage: 8,
        speed: 120,
        swoopRange: 150,
        swoopSpeed: 300
      }
    }
  },
  ENEMY_STATES: {
    IDLE: 'idle',
    PATROL: 'patrol',
    CHASE: 'chase',
    ATTACK: 'attack',
    FLY: 'fly',
    SWOOP: 'swoop',
    HURT: 'hurt',
    DEATH: 'death'
  },
  COLORS: {
    skeleton: {
      primary: 0xECF0F1,
      secondary: 0xBDC3C7,
      eyes: 0xE74C3C,
      bone: 0xF5DEB3
    }
  },
  ANIMATIONS: {
    skeleton: {
      idle: 'skeleton_idle',
      walk: 'skeleton_walk',
      attack: 'skeleton_attack',
      hurt: 'skeleton_hurt',
      death: 'skeleton_death'
    }
  }
}));

describe('Skeleton Enemy Class', () => {
  let Skeleton;
  let Bone;
  let scene;
  let skeleton;

  beforeAll(() => {
    global.Phaser = mockPhaser;
    
    // Mock document.createElement for canvas
    global.document = {
      createElement: jest.fn(() => ({
        width: 0,
        height: 0,
        getContext: jest.fn(() => ({
          fillRect: jest.fn(),
          clearRect: jest.fn(),
          fillStyle: '',
          beginPath: jest.fn(),
          arc: jest.fn(),
          fill: jest.fn(),
          save: jest.fn(),
          restore: jest.fn(),
          translate: jest.fn(),
          rotate: jest.fn(),
          globalAlpha: 1
        }))
      }))
    };
  });

  beforeEach(() => {
    // Create mock scene
    scene = {
      add: {
        existing: jest.fn(),
        rectangle: jest.fn(() => ({
          setDepth: jest.fn().mockReturnThis(),
          setOrigin: jest.fn().mockReturnThis(),
          setPosition: jest.fn(),
          setScale: jest.fn(),
          setFillStyle: jest.fn(),
          setVisible: jest.fn(),
          destroy: jest.fn()
        })),
        circle: jest.fn(() => ({
          setDepth: jest.fn().mockReturnThis(),
          destroy: jest.fn()
        }))
      },
      physics: {
        add: {
          existing: jest.fn()
        },
        world: {
          bounds: { x: 0, y: 0, width: 800, height: 600 }
        }
      },
      time: {
        delayedCall: jest.fn((delay, callback) => {
          const timer = { remove: jest.fn(), callback };
          // Store timer for manual triggering in tests
          scene.lastTimer = timer;
          return timer;
        }),
        now: Date.now()
      },
      tweens: {
        add: jest.fn()
      },
      events: {
        emit: jest.fn()
      },
      textures: {
        exists: jest.fn(() => false),
        addSpriteSheet: jest.fn(),
        addCanvas: jest.fn()
      },
      anims: {
        exists: jest.fn(() => false),
        create: jest.fn(),
        generateFrameNumbers: jest.fn(() => [])
      },
      player: null
    };

    // Import classes
    Bone = require('../src/entities/Bone.js').default;
    Skeleton = require('../src/entities/Skeleton.js').default;
  });

  describe('Initialization', () => {
    test('should create skeleton with correct properties', () => {
      skeleton = new Skeleton(scene, 100, 100);
      
      expect(skeleton.enemyType).toBe('skeleton');
      expect(skeleton.maxHealth).toBe(40);
      expect(skeleton.health).toBe(40);
      expect(skeleton.damage).toBe(12);
      expect(skeleton.speed).toBe(60);
      expect(skeleton.attackRange).toBe(300);
      expect(skeleton.attackCooldown).toBe(2000);
    });

    test('should create bone pool', () => {
      skeleton = new Skeleton(scene, 100, 100);
      
      expect(skeleton.bonePool).toBeDefined();
      expect(skeleton.bonePool.bones.length).toBe(5);
    });

    test('should setup physics correctly', () => {
      skeleton = new Skeleton(scene, 100, 100);
      
      expect(scene.add.existing).toHaveBeenCalledWith(skeleton);
      expect(scene.physics.add.existing).toHaveBeenCalledWith(skeleton);
      expect(skeleton.body.setAllowGravity).toHaveBeenCalledWith(true);
    });

    test('should create health bar', () => {
      skeleton = new Skeleton(scene, 100, 100);
      
      expect(scene.rectangle).toHaveBeenCalled();
    });

    test('should create textures if not exists', () => {
      skeleton = new Skeleton(scene, 100, 100);
      
      expect(scene.textures.exists).toHaveBeenCalledWith('skeleton');
      expect(scene.textures.addSpriteSheet).toHaveBeenCalled();
    });

    test('should not create textures if already exists', () => {
      scene.textures.exists.mockReturnValue(true);
      
      skeleton = new Skeleton(scene, 100, 100);
      
      expect(scene.textures.addSpriteSheet).not.toHaveBeenCalled();
    });

    test('should apply custom config overrides', () => {
      skeleton = new Skeleton(scene, 100, 100, {
        health: 60,
        damage: 20,
        speed: 80,
        attackRange: 400
      });
      
      expect(skeleton.maxHealth).toBe(60);
      expect(skeleton.health).toBe(60);
      expect(skeleton.damage).toBe(20);
      expect(skeleton.speed).toBe(80);
      expect(skeleton.attackRange).toBe(400);
    });
  });

  describe('Ranged Attack', () => {
    beforeEach(() => {
      skeleton = new Skeleton(scene, 100, 100);
      skeleton.target = { x: 300, y: 100, active: true };
      skeleton.lastAttackTime = 0; // Reset cooldown
    });

    test('should perform ranged attack when in range', () => {
      skeleton.isWindingUp = false;
      skeleton.canAttack = jest.fn(() => true);
      
      skeleton.performRangedAttack();
      
      expect(skeleton.isWindingUp).toBe(true);
      expect(skeleton.play).toHaveBeenCalledWith('skeleton_attack');
      expect(scene.time.delayedCall).toHaveBeenCalledWith(400, expect.any(Function));
    });

    test('should not attack when winding up', () => {
      skeleton.isWindingUp = true;
      
      skeleton.performRangedAttack();
      
      expect(scene.time.delayedCall).not.toHaveBeenCalled();
    });

    test('should throw bone after wind-up', () => {
      skeleton.isWindingUp = false;
      skeleton.canAttack = jest.fn(() => true);
      skeleton.throwBone = jest.fn();
      
      skeleton.performRangedAttack();
      
      // Trigger the wind-up timer callback
      const timer = scene.lastTimer;
      timer.callback();
      
      expect(skeleton.throwBone).toHaveBeenCalled();
    });

    test('should throw bone towards target', () => {
      skeleton.target = { 
        x: 300, 
        y: 100, 
        active: true,
        body: { velocity: { x: 0, y: 0 } }
      };
      
      const mockBone = {
        setPosition: jest.fn(),
        fireAtMoving: jest.fn(),
        isActive: false,
        damage: 0,
        owner: null
      };
      
      skeleton.bonePool.get = jest.fn(() => mockBone);
      
      skeleton.throwBone();
      
      expect(mockBone.setPosition).toHaveBeenCalled();
      expect(mockBone.fireAtMoving).toHaveBeenCalledWith(300, 100, { x: 0, y: 0 }, 200);
      expect(scene.events.emit).toHaveBeenCalledWith('enemyProjectile', mockBone);
    });

    test('should use custom projectile speed', () => {
      skeleton = new Skeleton(scene, 100, 100, { projectileSpeed: 250 });
      
      const mockBone = {
        setPosition: jest.fn(),
        fireAtMoving: jest.fn(),
        isActive: false,
        damage: 0,
        owner: null
      };
      
      skeleton.bonePool.get = jest.fn(() => mockBone);
      skeleton.target = { x: 300, y: 100, active: true, body: { velocity: { x: 0, y: 0 } } };
      
      skeleton.throwBone();
      
      expect(mockBone.fireAtMoving).toHaveBeenCalledWith(300, 100, { x: 0, y: 0 }, 250);
    });
  });

  describe('AI Behavior', () => {
    beforeEach(() => {
      skeleton = new Skeleton(scene, 100, 100);
    });

    test('should patrol when no target', () => {
      skeleton.target = null;
      skeleton.patrol = jest.fn();
      
      skeleton.updateAI(Date.now());
      
      expect(skeleton.state).toBe('patrol');
    });

    test('should chase when target is far', () => {
      skeleton.target = { x: 500, y: 100, active: true };
      skeleton.state = 'idle';
      skeleton.canDetectPlayer = jest.fn(() => true);
      skeleton.canAttack = jest.fn(() => false);
      
      skeleton.updateAI(Date.now());
      
      expect(skeleton.state).toBe('chase');
    });

    test('should attack when in range and can attack', () => {
      skeleton.target = { x: 250, y: 100, active: true };
      skeleton.state = 'idle';
      skeleton.canDetectPlayer = jest.fn(() => true);
      skeleton.canAttack = jest.fn(() => true);
      
      skeleton.updateAI(Date.now());
      
      expect(skeleton.state).toBe('attack');
    });

    test('should retreat when too close to player', () => {
      skeleton.target = { x: 120, y: 100, active: true }; // 20 pixels away
      skeleton.state = 'idle';
      skeleton.canDetectPlayer = jest.fn(() => true);
      skeleton.canAttack = jest.fn(() => false);
      skeleton.retreatThreshold = 80;
      
      skeleton.updateAI(Date.now());
      
      expect(skeleton.state).toBe('chase');
    });

    test('should maintain preferred distance', () => {
      skeleton.target = { x: 200, y: 100, active: true }; // 100 pixels away
      skeleton.state = 'idle';
      skeleton.canDetectPlayer = jest.fn(() => true);
      skeleton.canAttack = jest.fn(() => false);
      skeleton.preferredDistance = 150;
      skeleton.retreatThreshold = 80;
      
      skeleton.updateAI(Date.now());
      
      expect(skeleton.state).toBe('idle');
    });
  });

  describe('Damage and Death', () => {
    beforeEach(() => {
      skeleton = new Skeleton(scene, 100, 100);
    });

    test('should take damage and flash', () => {
      const result = skeleton.takeDamage(10);
      
      expect(skeleton.health).toBe(30);
      expect(result).toBe(false); // Not dead
      expect(skeleton.setTintFill).toHaveBeenCalled();
    });

    test('should die when health reaches zero', () => {
      skeleton.health = 10;
      skeleton.bonePool.deactivateAll = jest.fn();
      
      const result = skeleton.takeDamage(15);
      
      expect(skeleton.health).toBe(-5);
      expect(result).toBe(true); // Dead
      expect(skeleton.isDead).toBe(true);
      expect(skeleton.body.enable).toBe(false);
    });

    test('should interrupt wind-up when taking damage', () => {
      skeleton.isWindingUp = true;
      skeleton.windUpTimer = { remove: jest.fn() };
      
      skeleton.takeDamage(10);
      
      expect(skeleton.isWindingUp).toBe(false);
      expect(skeleton.windUpTimer.remove).toHaveBeenCalled();
    });

    test('should deactivate bones on death', () => {
      skeleton.bonePool.deactivateAll = jest.fn();
      skeleton.health = 5;
      
      skeleton.die();
      
      expect(skeleton.bonePool.deactivateAll).toHaveBeenCalled();
    });

    test('should emit enemyKilled event on death', () => {
      skeleton.health = 5;
      
      skeleton.die();
      
      expect(scene.events.emit).toHaveBeenCalledWith('enemyKilled', skeleton);
    });

    test('should drop item on death (50% chance)', () => {
      skeleton.health = 5;
      skeleton.dropItem = jest.fn();
      skeleton.canDropItems = true;
      
      // Mock Math.random to return 0.3 (< 0.5, so item drops)
      const originalRandom = Math.random;
      Math.random = jest.fn(() => 0.3);
      
      skeleton.die();
      
      expect(skeleton.dropItem).toHaveBeenCalled();
      
      Math.random = originalRandom;
    });

    test('should not drop item when canDropItems is false', () => {
      skeleton.health = 5;
      skeleton.canDropItems = false;
      skeleton.dropItem = jest.fn();
      
      skeleton.die();
      
      expect(skeleton.dropItem).not.toHaveBeenCalled();
    });
  });

  describe('State Execution', () => {
    beforeEach(() => {
      skeleton = new Skeleton(scene, 100, 100);
    });

    test('should play idle animation in idle state', () => {
      skeleton.state = 'idle';
      
      skeleton.executeState();
      
      expect(skeleton.setVelocityX).toHaveBeenCalledWith(0);
      expect(skeleton.play).toHaveBeenCalledWith('skeleton_idle');
    });

    test('should patrol in patrol state', () => {
      skeleton.state = 'patrol';
      skeleton.patrol = jest.fn();
      
      skeleton.executeState();
      
      expect(skeleton.patrol).toHaveBeenCalled();
      expect(skeleton.play).toHaveBeenCalledWith('skeleton_walk');
    });

    test('should handle chase in chase state', () => {
      skeleton.state = 'chase';
      skeleton.target = { x: 300, y: 100, active: true };
      skeleton.handleChase = jest.fn();
      
      skeleton.executeState();
      
      expect(skeleton.handleChase).toHaveBeenCalled();
    });

    test('should attack in attack state', () => {
      skeleton.state = 'attack';
      skeleton.performRangedAttack = jest.fn();
      
      skeleton.executeState();
      
      expect(skeleton.setVelocityX).toHaveBeenCalledWith(0);
      expect(skeleton.performRangedAttack).toHaveBeenCalled();
    });

    test('should play hurt animation in hurt state', () => {
      skeleton.state = 'hurt';
      
      skeleton.executeState();
      
      expect(skeleton.setVelocityX).toHaveBeenCalledWith(0);
      expect(skeleton.play).toHaveBeenCalledWith('skeleton_hurt');
    });
  });

  describe('Chase Behavior', () => {
    beforeEach(() => {
      skeleton = new Skeleton(scene, 100, 100);
    });

    test('should retreat when too close to player', () => {
      skeleton.target = { x: 150, y: 100, active: true }; // 50 pixels away
      skeleton.retreatThreshold = 80;
      skeleton.facing = 'right';
      
      skeleton.handleChase();
      
      expect(skeleton.setVelocityX).toHaveBeenCalledWith(60); // Move left (away)
    });

    test('should approach when too far from player', () => {
      skeleton.target = { x: 400, y: 100, active: true }; // 300 pixels away
      skeleton.preferredDistance = 150;
      skeleton.facing = 'right';
      
      skeleton.handleChase();
      
      expect(skeleton.setVelocityX).toHaveBeenCalledWith(60); // Move right (towards)
    });

    test('should stop when at preferred distance', () => {
      skeleton.target = { x: 250, y: 100, active: true }; // 150 pixels away
      skeleton.preferredDistance = 150;
      skeleton.retreatThreshold = 80;
      
      skeleton.handleChase();
      
      expect(skeleton.setVelocityX).toHaveBeenCalledWith(0);
    });
  });

  describe('Bone Projectiles', () => {
    beforeEach(() => {
      skeleton = new Skeleton(scene, 100, 100);
    });

    test('should get active bone projectiles', () => {
      const mockBones = [{ isActive: true }, { isActive: false }, { isActive: true }];
      skeleton.bonePool.bones = mockBones;
      
      const active = skeleton.getBoneProjectiles();
      
      expect(active.length).toBe(2);
    });

    test('should update bone pool on AI update', () => {
      skeleton.bonePool.update = jest.fn();
      
      skeleton.updateAI(Date.now());
      
      expect(skeleton.bonePool.update).toHaveBeenCalled();
    });
  });

  describe('Cleanup', () => {
    test('should clean up wind-up timer on destroy', () => {
      skeleton = new Skeleton(scene, 100, 100);
      const timerRemove = jest.fn();
      skeleton.windUpTimer = { remove: timerRemove };
      
      skeleton.destroy();
      
      expect(timerRemove).toHaveBeenCalled();
    });

    test('should destroy bone pool on destroy', () => {
      skeleton = new Skeleton(scene, 100, 100);
      skeleton.bonePool.destroy = jest.fn();
      
      skeleton.destroy();
      
      expect(skeleton.bonePool.destroy).toHaveBeenCalled();
    });
  });

  describe('Edge Cases', () => {
    test('should handle missing target gracefully', () => {
      skeleton = new Skeleton(scene, 100, 100);
      skeleton.target = null;
      
      expect(() => skeleton.throwBone()).not.toThrow();
      expect(() => skeleton.handleChase()).not.toThrow();
    });

    test('should handle inactive target', () => {
      skeleton = new Skeleton(scene, 100, 100);
      skeleton.target = { x: 300, y: 100, active: false };
      
      expect(() => skeleton.throwBone()).not.toThrow();
    });

    test('should handle death during wind-up', () => {
      skeleton = new Skeleton(scene, 100, 100);
      skeleton.target = { x: 300, y: 100, active: true };
      skeleton.isWindingUp = true;
      
      // Simulate death during wind-up
      skeleton.die();
      
      expect(skeleton.isWindingUp).toBe(false);
    });

    test('should not update when dead', () => {
      skeleton = new Skeleton(scene, 100, 100);
      skeleton.isDead = true;
      skeleton.updateAI = jest.fn();
      
      skeleton.update(Date.now(), 16);
      
      expect(skeleton.updateAI).not.toHaveBeenCalled();
    });
  });
});

describe('Bone Projectile Class', () => {
  let Bone;
  let scene;
  let bone;

  beforeAll(() => {
    global.Phaser = mockPhaser;
    
    global.document = {
      createElement: jest.fn(() => ({
        width: 0,
        height: 0,
        getContext: jest.fn(() => ({
          fillRect: jest.fn(),
          clearRect: jest.fn(),
          fillStyle: '',
          beginPath: jest.fn(),
          arc: jest.fn(),
          fill: jest.fn(),
          save: jest.fn(),
          restore: jest.fn(),
          translate: jest.fn(),
          rotate: jest.fn(),
          globalAlpha: 1
        }))
      }))
    };
  });

  beforeEach(() => {
    scene = {
      add: {
        existing: jest.fn(),
        rectangle: jest.fn(() => ({
          setDepth: jest.fn().mockReturnThis(),
          destroy: jest.fn()
        })),
        circle: jest.fn(() => ({
          setDepth: jest.fn().mockReturnThis(),
          destroy: jest.fn()
        }))
      },
      physics: {
        add: {
          existing: jest.fn()
        },
        world: {
          bounds: { x: 0, y: 0, width: 800, height: 600 }
        }
      },
      textures: {
        exists: jest.fn(() => false),
        addCanvas: jest.fn()
      },
      time: {
        delayedCall: jest.fn(() => ({ remove: jest.fn() }))
      },
      tweens: {
        add: jest.fn()
      }
    };

    Bone = require('../src/entities/Bone.js').default;
  });

  describe('Initialization', () => {
    test('should create bone with correct properties', () => {
      bone = new Bone(scene, 100, 100);
      
      expect(bone.projectileType).toBe('bone');
      expect(bone.damage).toBe(15);
      expect(bone.speed).toBe(200);
      expect(bone.ownerType).toBe('enemy');
      expect(bone.rotationSpeed).toBe(360);
    });

    test('should enable gravity for arc trajectory', () => {
      bone = new Bone(scene, 100, 100, { gravityEnabled: true });
      
      expect(bone.body.setAllowGravity).toHaveBeenCalledWith(true);
      expect(bone.body.setGravityY).toHaveBeenCalledWith(200);
    });

    test('should create texture if not exists', () => {
      bone = new Bone(scene, 100, 100);
      
      expect(scene.textures.exists).toHaveBeenCalledWith('bone');
      expect(scene.textures.addCanvas).toHaveBeenCalled();
    });
  });

  describe('Firing', () => {
    beforeEach(() => {
      bone = new Bone(scene, 100, 100);
    });

    test('should fire with upward velocity for arc', () => {
      bone.fire(0);
      
      expect(bone.setVelocity).toHaveBeenCalled();
    });

    test('should fire at moving target with prediction', () => {
      bone.fireAtMoving(300, 100, { x: 100, y: 0 });
      
      expect(bone.setVelocity).toHaveBeenCalled();
    });
  });

  describe('Hit Effect', () => {
    beforeEach(() => {
      bone = new Bone(scene, 100, 100);
      bone.active = true;
    });

    test('should create bone fragment effect', () => {
      bone.createHitEffect();
      
      expect(scene.add.rectangle).toHaveBeenCalled();
      expect(scene.tweens.add).toHaveBeenCalled();
    });

    test('should create dust effect', () => {
      bone.createHitEffect();
      
      expect(scene.add.circle).toHaveBeenCalled();
    });
  });
});
