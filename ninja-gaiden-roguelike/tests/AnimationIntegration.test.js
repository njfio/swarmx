/**
 * @jest-environment jsdom
 * 
 * Integration tests for the Animation System
 * Tests the interaction between AnimationManager, SpriteGenerator, and entities
 */

// Mock Phaser before importing modules that depend on it
jest.mock('phaser', () => ({
  __esModule: true,
  default: {
    Animations: {
      AnimationManager: class MockAnimationManager {}
    }
  }
}));

import { AnimationManager, registerAnimationManager, getAnimationManager } from '../src/game/graphics/AnimationManager';
import { AnimationKeys, AnimationPriority, EntityTypes } from '../src/game/graphics/AnimationKeys';
import { AnimationConfig, getAnimationsForEntity, shouldInterrupt } from '../src/game/graphics/AnimationConfig';
import { SpriteGenerator } from '../src/game/graphics/SpriteGenerator';

// Mock Phaser Scene for testing
class MockScene {
  constructor() {
    this.anims = {
      create: jest.fn().mockReturnValue({ key: 'test' }),
      exists: jest.fn().mockReturnValue(false),
      remove: jest.fn(),
      generateFrameNumbers: jest.fn().mockReturnValue([{ key: 'test', frame: 0 }])
    };
    this.textures = {
      exists: jest.fn().mockReturnValue(true),
      addCanvas: jest.fn(),
      addSpriteSheet: jest.fn()
    };
    this.registry = new Map();
    this.add = {
      particles: jest.fn().mockReturnValue({
        explode: jest.fn()
      })
    };
    this.time = {
      delayedCall: jest.fn()
    };
  }
}

// Mock Phaser Sprite for testing
class MockSprite {
  constructor(scene) {
    this.scene = scene;
    this.anims = {
      currentAnim: null,
      isPlaying: false,
      play: jest.fn((key) => {
        this.anims.currentAnim = { key };
        this.anims.isPlaying = true;
      }),
      stop: jest.fn(() => {
        this.anims.isPlaying = false;
      })
    };
    this.active = true;
  }

  play(key, ignoreIfPlaying = false) {
    if (ignoreIfPlaying && this.anims.currentAnim?.key === key) {
      return;
    }
    this.anims.play(key);
  }
}

describe('Animation System Integration Tests', () => {
  let scene;
  let animationManager;

  beforeEach(() => {
    scene = new MockScene();
    animationManager = new AnimationManager(scene);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('AnimationManager with Scene Registry', () => {
    test('registerAnimationManager creates and stores manager in registry', () => {
      const manager = registerAnimationManager(scene);
      
      expect(manager).toBeInstanceOf(AnimationManager);
      expect(scene.registry.get('animationManager')).toBe(manager);
    });

    test('getAnimationManager retrieves manager from registry', () => {
      registerAnimationManager(scene);
      const retrieved = getAnimationManager(scene);
      
      expect(retrieved).toBeInstanceOf(AnimationManager);
    });

    test('getAnimationManager returns null when not registered', () => {
      const retrieved = getAnimationManager(scene);
      
      expect(retrieved).toBeNull();
    });
  });

  describe('AnimationManager Registration', () => {
    test('registerAllAnimations creates animations from config', () => {
      animationManager.registerAllAnimations(scene.anims);
      
      // Should have called create for each animation in config
      const expectedCount = Object.keys(AnimationConfig).length;
      expect(scene.anims.create).toHaveBeenCalledTimes(expectedCount);
    });

    test('registerAnimation skips if animation already exists', () => {
      scene.anims.exists.mockReturnValue(true);
      const config = AnimationConfig[AnimationKeys.PLAYER_IDLE];
      
      animationManager.registerAnimation(scene.anims, config);
      
      expect(scene.anims.create).not.toHaveBeenCalled();
    });

    test('registerAnimation logs warning for missing texture', () => {
      const consoleSpy = jest.spyOn(console, 'warn').mockImplementation();
      scene.textures.exists.mockReturnValue(false);
      const config = AnimationConfig[AnimationKeys.PLAYER_IDLE];
      
      animationManager.registerAnimation(scene.anims, config);
      
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('Texture')
      );
      consoleSpy.mockRestore();
    });

    test('hasAnimation returns true for registered animations', () => {
      animationManager.registerAllAnimations(scene.anims);
      
      expect(animationManager.hasAnimation(AnimationKeys.PLAYER_IDLE)).toBe(true);
    });

    test('hasAnimation returns false for unregistered animations', () => {
      expect(animationManager.hasAnimation('nonexistent')).toBe(false);
    });
  });

  describe('AnimationManager Entity Queries', () => {
    beforeEach(() => {
      animationManager.registerAllAnimations(scene.anims);
    });

    test('getEntityAnimationKeys returns player animations', () => {
      const playerAnims = animationManager.getEntityAnimationKeys(EntityTypes.PLAYER);
      
      expect(playerAnims).toContain(AnimationKeys.PLAYER_IDLE);
      expect(playerAnims).toContain(AnimationKeys.PLAYER_RUN);
      expect(playerAnims).toContain(AnimationKeys.PLAYER_ATTACK);
    });

    test('getEntityAnimationKeys returns melee animations', () => {
      const meleeAnims = animationManager.getEntityAnimationKeys(EntityTypes.MELEE);
      
      expect(meleeAnims).toContain(AnimationKeys.MELEE_IDLE);
      expect(meleeAnims).toContain(AnimationKeys.MELEE_ATTACK);
    });

    test('getEntityAnimationKeys returns empty array for unknown type', () => {
      const unknownAnims = animationManager.getEntityAnimationKeys('unknown');
      
      expect(unknownAnims).toEqual([]);
    });

    test('getAnimationConfig returns config for valid key', () => {
      const config = animationManager.getAnimationConfig(AnimationKeys.PLAYER_IDLE);
      
      expect(config).toBeDefined();
      expect(config.key).toBe(AnimationKeys.PLAYER_IDLE);
    });

    test('getAnimationConfig returns null for invalid key', () => {
      const config = animationManager.getAnimationConfig('nonexistent');
      
      expect(config).toBeNull();
    });
  });

  describe('Animation Playback with Priority', () => {
    let sprite;

    beforeEach(() => {
      animationManager.registerAllAnimations(scene.anims);
      sprite = new MockSprite(scene);
    });

    test('playAnimation plays animation on sprite', () => {
      const result = animationManager.playAnimation(sprite, AnimationKeys.PLAYER_IDLE);
      
      expect(result).toBe(true);
      expect(sprite.anims.play).toHaveBeenCalledWith(AnimationKeys.PLAYER_IDLE);
    });

    test('playAnimation returns false for non-existent animation', () => {
      const result = animationManager.playAnimation(sprite, 'nonexistent');
      
      expect(result).toBe(false);
    });

    test('playAnimation interrupts lower priority animation', () => {
      // Start with idle (priority 10)
      sprite.anims.currentAnim = { key: AnimationKeys.PLAYER_IDLE };
      
      // Attack should interrupt (priority 80)
      const result = animationManager.playAnimation(sprite, AnimationKeys.PLAYER_ATTACK);
      
      expect(result).toBe(true);
    });

    test('playAnimation does not interrupt higher priority animation', () => {
      // Start with death (priority 100)
      sprite.anims.currentAnim = { key: AnimationKeys.PLAYER_DEATH };
      
      // Idle should not interrupt (priority 10)
      const result = animationManager.playAnimation(sprite, AnimationKeys.PLAYER_IDLE);
      
      expect(result).toBe(false);
    });

    test('playAnimation respects ignoreIfPlaying flag', () => {
      sprite.anims.currentAnim = { key: AnimationKeys.PLAYER_IDLE };
      sprite.anims.isPlaying = true;
      
      const result = animationManager.playAnimation(sprite, AnimationKeys.PLAYER_IDLE, true);
      
      expect(result).toBe(false);
    });

    test('stopAnimation stops currently playing animation', () => {
      sprite.anims.isPlaying = true;
      
      animationManager.stopAnimation(sprite);
      
      expect(sprite.anims.stop).toHaveBeenCalled();
    });

    test('getCurrentAnimation returns current animation key', () => {
      sprite.anims.currentAnim = { key: AnimationKeys.PLAYER_RUN };
      
      const current = animationManager.getCurrentAnimation(sprite);
      
      expect(current).toBe(AnimationKeys.PLAYER_RUN);
    });

    test('isPlaying returns true when correct animation is playing', () => {
      sprite.anims.currentAnim = { key: AnimationKeys.PLAYER_IDLE };
      sprite.anims.isPlaying = true;
      
      expect(animationManager.isPlaying(sprite, AnimationKeys.PLAYER_IDLE)).toBe(true);
      expect(animationManager.isPlaying(sprite, AnimationKeys.PLAYER_RUN)).toBe(false);
    });
  });

  describe('Texture Key Generation', () => {
    test('getTextureKey maps player correctly', () => {
      const key = animationManager.getTextureKey(EntityTypes.PLAYER, 'idle');
      expect(key).toBe('player_idle');
    });

    test('getTextureKey maps melee enemy correctly', () => {
      const key = animationManager.getTextureKey(EntityTypes.MELEE, 'walk');
      expect(key).toBe('melee_enemy_walk');
    });

    test('getTextureKey maps ranged enemy correctly', () => {
      const key = animationManager.getTextureKey(EntityTypes.RANGED, 'shoot');
      expect(key).toBe('ranged_enemy_shoot');
    });

    test('getTextureKey maps flying enemy correctly', () => {
      const key = animationManager.getTextureKey(EntityTypes.FLYING, 'fly');
      expect(key).toBe('flying_enemy_fly');
    });

    test('getTextureKey maps boss correctly', () => {
      const key = animationManager.getTextureKey(EntityTypes.BOSS, 'attack1');
      expect(key).toBe('boss_attack1');
    });

    test('getTextureKey maps effect correctly', () => {
      const key = animationManager.getTextureKey('effect', 'slash');
      expect(key).toBe('slash_effect');
    });

    test('getTextureKey maps item correctly', () => {
      const key = animationManager.getTextureKey('item', 'health_potion');
      expect(key).toBe('health_potion_item');
    });
  });

  describe('Animation Clearing and Cleanup', () => {
    test('clearRegisteredAnimations removes all animations', () => {
      animationManager.registerAllAnimations(scene.anims);
      const initialCount = animationManager.registeredAnimations.size;
      
      // Mock exists to return true for removal
      scene.anims.exists.mockReturnValue(true);
      
      animationManager.clearRegisteredAnimations(scene.anims);
      
      expect(animationManager.registeredAnimations.size).toBe(0);
      // Remove should be called for each registered animation
      expect(scene.anims.remove).toHaveBeenCalled();
    });

    test('destroy clears all internal data', () => {
      animationManager.registerAllAnimations(scene.anims);
      
      animationManager.destroy();
      
      expect(animationManager.registeredAnimations.size).toBe(0);
      expect(animationManager.entityAnimations.size).toBe(0);
    });
  });

  describe('Error Handling', () => {
    test('handles animation creation failure gracefully', () => {
      const consoleSpy = jest.spyOn(console, 'error').mockImplementation();
      scene.anims.create.mockImplementation(() => {
        throw new Error('Animation creation failed');
      });
      
      const config = AnimationConfig[AnimationKeys.PLAYER_IDLE];
      animationManager.registerAnimation(scene.anims, config);
      
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('Failed to create animation'),
        expect.any(Error)
      );
      consoleSpy.mockRestore();
    });

    test('playAnimation falls back to idle for missing animation', () => {
      const consoleSpy = jest.spyOn(console, 'warn').mockImplementation();
      animationManager.registerAllAnimations(scene.anims);
      const sprite = new MockSprite(scene);
      
      // Try to play non-existent animation
      const result = animationManager.playAnimation(sprite, 'nonexistent_anim');
      
      expect(result).toBe(false);
      expect(consoleSpy).toHaveBeenCalled();
      consoleSpy.mockRestore();
    });
  });
});

describe('SpriteGenerator Integration Tests', () => {
  let scene;
  let spriteGenerator;

  beforeEach(() => {
    scene = new MockScene();
    spriteGenerator = new SpriteGenerator(scene);
  });

  describe('Canvas Creation', () => {
    test('createCanvas creates canvas with correct dimensions', () => {
      const canvas = spriteGenerator.createCanvas(32, 48);
      
      expect(canvas.width).toBe(32);
      expect(canvas.height).toBe(48);
    });

    test('getContext returns context with image smoothing disabled', () => {
      const canvas = spriteGenerator.createCanvas(32, 48);
      const ctx = spriteGenerator.getContext(canvas);
      
      expect(ctx).toBeDefined();
      expect(ctx.imageSmoothingEnabled).toBe(false);
    });
  });

  describe('Sprite Sheet Creation', () => {
    test('createSpriteSheetCanvas combines frames correctly', () => {
      const frames = [
        spriteGenerator.createCanvas(32, 48),
        spriteGenerator.createCanvas(32, 48),
        spriteGenerator.createCanvas(32, 48)
      ];
      
      const sheet = spriteGenerator.createSpriteSheetCanvas(frames, 32, 48);
      
      expect(sheet.width).toBe(96); // 32 * 3 frames
      expect(sheet.height).toBe(48);
    });
  });

  describe('Texture Registration', () => {
    test('registerTexture registers as sprite sheet when dimensions provided', () => {
      const canvas = spriteGenerator.createCanvas(128, 48);
      
      spriteGenerator.registerTexture('test_sheet', canvas, 32, 48);
      
      expect(scene.textures.addSpriteSheet).toHaveBeenCalledWith(
        'test_sheet',
        canvas,
        { frameWidth: 32, frameHeight: 48 }
      );
    });

    test('registerTexture registers as canvas when no dimensions provided', () => {
      const canvas = spriteGenerator.createCanvas(32, 32);
      
      spriteGenerator.registerTexture('test_image', canvas);
      
      expect(scene.textures.addCanvas).toHaveBeenCalledWith('test_image', canvas);
    });
  });

  describe('Enemy Sprite Generation', () => {
    test('generateMeleeEnemySprites creates all required textures', () => {
      spriteGenerator.generateMeleeEnemySprites();
      
      // Should create 4 sprite sheets: idle, walk, attack, death
      expect(scene.textures.addSpriteSheet).toHaveBeenCalledTimes(4);
    });

    test('generateRangedEnemySprites creates all required textures', () => {
      spriteGenerator.generateRangedEnemySprites();
      
      // Should create 4 sprite sheets + 1 projectile
      expect(scene.textures.addSpriteSheet).toHaveBeenCalledTimes(4);
      expect(scene.textures.addCanvas).toHaveBeenCalledTimes(1); // projectile
    });

    test('generateEnemySprites calls both melee and ranged generation', () => {
      const meleeSpy = jest.spyOn(spriteGenerator, 'generateMeleeEnemySprites');
      const rangedSpy = jest.spyOn(spriteGenerator, 'generateRangedEnemySprites');
      
      spriteGenerator.generateEnemySprites();
      
      expect(meleeSpy).toHaveBeenCalled();
      expect(rangedSpy).toHaveBeenCalled();
    });
  });
});

describe('Animation Priority System Integration', () => {
  test('death animation has highest priority among player animations', () => {
    const deathConfig = AnimationConfig[AnimationKeys.PLAYER_DEATH];
    const attackConfig = AnimationConfig[AnimationKeys.PLAYER_ATTACK];
    const idleConfig = AnimationConfig[AnimationKeys.PLAYER_IDLE];
    
    expect(deathConfig.priority).toBeGreaterThan(attackConfig.priority);
    expect(attackConfig.priority).toBeGreaterThan(idleConfig.priority);
  });

  test('boss attack has higher priority than special attack', () => {
    const attackConfig = AnimationConfig[AnimationKeys.BOSS_ATTACK1];
    const specialConfig = AnimationConfig[AnimationKeys.BOSS_SPECIAL];
    
    // ATTACK (80) > SPECIAL (70) in priority system
    expect(attackConfig.priority).toBeGreaterThan(specialConfig.priority);
  });

  test('shouldInterrupt correctly handles all priority combinations', () => {
    // Death interrupts everything
    expect(shouldInterrupt(AnimationKeys.PLAYER_IDLE, AnimationKeys.PLAYER_DEATH)).toBe(true);
    expect(shouldInterrupt(AnimationKeys.PLAYER_ATTACK, AnimationKeys.PLAYER_DEATH)).toBe(true);
    expect(shouldInterrupt(AnimationKeys.PLAYER_RUN, AnimationKeys.PLAYER_DEATH)).toBe(true);
    
    // Attack interrupts movement and idle
    expect(shouldInterrupt(AnimationKeys.PLAYER_IDLE, AnimationKeys.PLAYER_ATTACK)).toBe(true);
    expect(shouldInterrupt(AnimationKeys.PLAYER_RUN, AnimationKeys.PLAYER_ATTACK)).toBe(true);
    
    // Movement interrupts idle
    expect(shouldInterrupt(AnimationKeys.PLAYER_IDLE, AnimationKeys.PLAYER_RUN)).toBe(true);
    
    // Lower priority does not interrupt higher
    expect(shouldInterrupt(AnimationKeys.PLAYER_DEATH, AnimationKeys.PLAYER_IDLE)).toBe(false);
    expect(shouldInterrupt(AnimationKeys.PLAYER_ATTACK, AnimationKeys.PLAYER_RUN)).toBe(false);
  });
});

describe('Animation Configuration Consistency', () => {
  test('all player animations use correct entity type', () => {
    const playerAnims = getAnimationsForEntity(EntityTypes.PLAYER);
    
    playerAnims.forEach(config => {
      expect(config.entityType).toBe(EntityTypes.PLAYER);
    });
  });

  test('all animations have valid frame ranges', () => {
    Object.values(AnimationConfig).forEach(config => {
      expect(config.frames.start).toBeGreaterThanOrEqual(0);
      expect(config.frames.end).toBeGreaterThanOrEqual(config.frames.start);
    });
  });

  test('all animations have valid frame rates', () => {
    Object.values(AnimationConfig).forEach(config => {
      expect(config.frameRate).toBeGreaterThan(0);
      expect(config.frameRate).toBeLessThanOrEqual(60);
    });
  });

  test('each entity type has at least idle and death animations', () => {
    Object.values(EntityTypes).forEach(entityType => {
      const anims = getAnimationsForEntity(entityType);
      const actions = anims.map(a => a.action);
      
      expect(actions).toContain('idle');
      expect(actions).toContain('death');
    });
  });

  test('animation keys match their config keys', () => {
    Object.entries(AnimationConfig).forEach(([key, config]) => {
      expect(config.key).toBe(key);
    });
  });
});

describe('Entity Animation State Management', () => {
  let scene;
  let animationManager;

  beforeEach(() => {
    scene = new MockScene();
    animationManager = registerAnimationManager(scene);
    animationManager.registerAllAnimations(scene.anims);
  });

  test('animation state transitions follow priority rules', () => {
    const sprite = new MockSprite(scene);
    
    // Start idle
    animationManager.playAnimation(sprite, AnimationKeys.PLAYER_IDLE);
    expect(sprite.anims.currentAnim?.key).toBe(AnimationKeys.PLAYER_IDLE);
    
    // Can transition to run (higher priority)
    animationManager.playAnimation(sprite, AnimationKeys.PLAYER_RUN);
    expect(sprite.anims.currentAnim?.key).toBe(AnimationKeys.PLAYER_RUN);
    
    // Can transition to attack (higher priority)
    animationManager.playAnimation(sprite, AnimationKeys.PLAYER_ATTACK);
    expect(sprite.anims.currentAnim?.key).toBe(AnimationKeys.PLAYER_ATTACK);
    
    // Cannot transition to idle while attacking
    sprite.anims.currentAnim = { key: AnimationKeys.PLAYER_ATTACK };
    const result = animationManager.playAnimation(sprite, AnimationKeys.PLAYER_IDLE);
    expect(result).toBe(false);
  });

  test('multiple sprites can have different animations', () => {
    const sprite1 = new MockSprite(scene);
    const sprite2 = new MockSprite(scene);
    
    animationManager.playAnimation(sprite1, AnimationKeys.PLAYER_IDLE);
    animationManager.playAnimation(sprite2, AnimationKeys.PLAYER_RUN);
    
    expect(sprite1.anims.currentAnim?.key).toBe(AnimationKeys.PLAYER_IDLE);
    expect(sprite2.anims.currentAnim?.key).toBe(AnimationKeys.PLAYER_RUN);
  });
});

describe('Performance Considerations', () => {
  test('animation registration happens only once', () => {
    const scene = new MockScene();
    const manager = new AnimationManager(scene);
    
    manager.registerAllAnimations(scene.anims);
    const firstCallCount = scene.anims.create.mock.calls.length;
    
    // Try to register again - should skip existing
    scene.anims.exists.mockReturnValue(true);
    manager.registerAllAnimations(scene.anims);
    
    // Should not have created more animations
    expect(scene.anims.create.mock.calls.length).toBe(firstCallCount);
  });

  test('animation lookup is efficient (Map-based)', () => {
    const scene = new MockScene();
    const manager = new AnimationManager(scene);
    manager.registerAllAnimations(scene.anims);
    
    // Multiple lookups should be fast (Map O(1) lookup)
    const startTime = performance.now();
    for (let i = 0; i < 1000; i++) {
      manager.hasAnimation(AnimationKeys.PLAYER_IDLE);
      manager.getAnimationConfig(AnimationKeys.PLAYER_ATTACK);
    }
    const endTime = performance.now();
    
    // Should complete very quickly
    expect(endTime - startTime).toBeLessThan(100);
  });
});
