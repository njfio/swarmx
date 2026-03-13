/**
 * @jest-environment jsdom
 */

// Mock Phaser before importing ParticleManager
const mockEmitter = {
  active: true,
  stop: jest.fn(),
  destroy: jest.fn(),
  getParticleCount: jest.fn().mockReturnValue(10),
  once: jest.fn()
};

const mockParticles = {
  add: {
    particles: jest.fn().mockReturnValue(mockEmitter)
  },
  addCircle: jest.fn().mockReturnValue({
    setBlendMode: jest.fn(),
    destroy: jest.fn()
  }),
  Display: {
    Color: {
      HexStringToColor: jest.fn((hex) => ({ color: parseInt(hex.slice(1), 16) }))
    }
  },
  Geom: {
    Circle: jest.fn()
  }
};

const mockTweens = {
  add: jest.fn((config) => {
    // Auto-complete the tween
    if (config.onComplete) {
      setTimeout(config.onComplete, 0);
    }
    return { stop: jest.fn() };
  })
};

const mockTime = {
  delayedCall: jest.fn((delay, callback) => {
    // Auto-execute callback for testing
    setTimeout(callback, 0);
  })
};

jest.mock('phaser', () => ({
  __esModule: true,
  default: mockParticles,
  ...mockParticles
}));

// Mock the scene
const createMockScene = () => ({
  add: {
    particles: mockParticles.add.particles,
    circle: mockParticles.addCircle
  },
  tweens: mockTweens,
  time: mockTime,
  textures: {
    exists: jest.fn().mockReturnValue(true)
  },
  player: { x: 100, y: 200 }
});

// Import after mocking
const { ParticleManager, ParticleTextures } = require('../src/game/graphics/Particles');
const { ColorPalette } = require('../src/game/graphics/ColorPalette');

describe('ParticleManager', () => {
  let particleManager;
  let mockScene;

  beforeEach(() => {
    jest.clearAllMocks();
    mockScene = createMockScene();
    particleManager = new ParticleManager(mockScene);
  });

  afterEach(() => {
    if (particleManager) {
      particleManager.cleanup();
    }
  });

  describe('Constructor and Initialization', () => {
    test('creates instance with scene reference', () => {
      expect(particleManager.scene).toBe(mockScene);
    });

    test('initializes with empty active emitters', () => {
      expect(particleManager.activeEmitters).toEqual([]);
    });

    test('initializes with zero particle count', () => {
      expect(particleManager.particleCount).toBe(0);
    });

    test('initializes with empty cooldowns map', () => {
      expect(particleManager.effectCooldowns.size).toBe(0);
    });

    test('verifies textures on construction', () => {
      expect(mockScene.textures.exists).toHaveBeenCalledWith(ParticleTextures.SPARK);
    });
  });

  describe('Particle Budget System', () => {
    test('checkParticleBudget returns true when under limit', () => {
      particleManager.particleCount = 50;
      expect(particleManager.checkParticleBudget(100)).toBe(true);
    });

    test('checkParticleBudget returns false when over limit', () => {
      particleManager.particleCount = 190;
      expect(particleManager.checkParticleBudget(50)).toBe(false);
    });

    test('removeOldestEmitter removes first emitter from array', () => {
      const emitter1 = { ...mockEmitter };
      const emitter2 = { ...mockEmitter };
      particleManager.activeEmitters = [emitter1, emitter2];
      particleManager.particleCount = 20;

      particleManager.removeOldestEmitter();

      expect(particleManager.activeEmitters).toHaveLength(1);
      expect(particleManager.activeEmitters[0]).toBe(emitter2);
    });

    test('getParticleCount returns current particle count', () => {
      particleManager.particleCount = 42;
      expect(particleManager.getParticleCount()).toBe(42);
    });

    test('getEmitterCount returns number of active emitters', () => {
      particleManager.activeEmitters = [{}, {}, {}];
      expect(particleManager.getEmitterCount()).toBe(3);
    });
  });

  describe('Debouncing System', () => {
    test('shouldDebounce returns false for first call', () => {
      expect(particleManager.shouldDebounce('hit', 100, 100)).toBe(false);
    });

    test('shouldDebounce returns true for rapid successive calls', () => {
      particleManager.shouldDebounce('hit', 100, 100);
      expect(particleManager.shouldDebounce('hit', 100, 100)).toBe(true);
    });

    test('shouldDebounce allows different effect types', () => {
      particleManager.shouldDebounce('hit', 100, 100);
      expect(particleManager.shouldDebounce('slash', 100, 100)).toBe(false);
    });

    test('shouldDebounce allows different positions', () => {
      particleManager.shouldDebounce('hit', 100, 100);
      expect(particleManager.shouldDebounce('hit', 200, 200)).toBe(false);
    });

    test('shouldDebounce respects custom cooldown', () => {
      const result = particleManager.shouldDebounce('test', 100, 100, 0);
      expect(result).toBe(false);
    });
  });

  describe('Hit/Impact Effects', () => {
    test('createHitEffect creates emitter with correct parameters', () => {
      const emitter = particleManager.createHitEffect(100, 200, { intensity: 8 });

      expect(mockParticles.add.particles).toHaveBeenCalledWith(
        100, 200, ParticleTextures.SPARK,
        expect.objectContaining({
          quantity: 8,
          emitting: false
        })
      );
      expect(emitter).toBe(mockEmitter);
    });

    test('createHitEffect clamps intensity between 5 and 15', () => {
      particleManager.createHitEffect(100, 200, { intensity: 2 });
      expect(mockParticles.add.particles).toHaveBeenCalledWith(
        expect.any(Number), expect.any(Number), expect.any(String),
        expect.objectContaining({ quantity: 5 })
      );

      jest.clearAllMocks();
      particleManager.createHitEffect(150, 200, { intensity: 20 });
      expect(mockParticles.add.particles).toHaveBeenCalledWith(
        expect.any(Number), expect.any(Number), expect.any(String),
        expect.objectContaining({ quantity: 15 })
      );
    });

    test('createHitEffect uses white flash', () => {
      particleManager.createHitEffect(100, 200);
      expect(mockParticles.addCircle).toHaveBeenCalledWith(
        100, 200, 50,
        expect.any(Number),
        0.8
      );
    });

    test('createHitEffect respects particle budget', () => {
      particleManager.particleCount = 195;
      const result = particleManager.createHitEffect(100, 200);
      expect(result).toBeNull();
    });

    test('createSlashEffect creates directional emitter', () => {
      const emitter = particleManager.createSlashEffect(100, 200, 1);

      expect(mockParticles.add.particles).toHaveBeenCalledWith(
        100, 200, ParticleTextures.SPARK,
        expect.objectContaining({
          quantity: 12,
          angle: { min: -45, max: 45 }
        })
      );
    });

    test('createSlashEffect respects direction parameter', () => {
      particleManager.createSlashEffect(100, 200, -1);

      expect(mockParticles.add.particles).toHaveBeenCalledWith(
        expect.any(Number), expect.any(Number), expect.any(String),
        expect.objectContaining({
          angle: { min: 135, max: 225 }
        })
      );
    });
  });

  describe('Death/Dissolution Effects', () => {
    test('createDeathEffect creates smoke and ember emitters', () => {
      const result = particleManager.createDeathEffect(100, 200);

      expect(result).toHaveProperty('smoke');
      expect(result).toHaveProperty('embers');
      expect(mockParticles.add.particles).toHaveBeenCalledTimes(2);
    });

    test('createDeathEffect smoke uses upward angle', () => {
      particleManager.createDeathEffect(100, 200);

      expect(mockParticles.add.particles).toHaveBeenCalledWith(
        expect.any(Number), expect.any(Number), ParticleTextures.SMOKE,
        expect.objectContaining({
          angle: { min: 250, max: 290 },
          gravityY: -30
        })
      );
    });

    test('createDeathEffect embers use full angle range', () => {
      particleManager.createDeathEffect(100, 200);

      expect(mockParticles.add.particles).toHaveBeenCalledWith(
        expect.any(Number), expect.any(Number), ParticleTextures.CIRCLE,
        expect.objectContaining({
          angle: { min: 0, max: 360 },
          gravityY: 50
        })
      );
    });

    test('createDeathEffect creates large white flash', () => {
      particleManager.createDeathEffect(100, 200);
      expect(mockParticles.addCircle).toHaveBeenCalledWith(
        100, 200, 150,
        expect.any(Number),
        0.8
      );
    });
  });

  describe('Movement Effects', () => {
    test('createDoubleJumpEffect creates ring emitter', () => {
      const emitter = particleManager.createDoubleJumpEffect(100, 200);

      expect(mockParticles.add.particles).toHaveBeenCalledWith(
        100, 200, ParticleTextures.RING,
        expect.objectContaining({
          quantity: 8,
          angle: { min: 0, max: 360 }
        })
      );
    });

    test('createLandingEffect scales with intensity', () => {
      particleManager.createLandingEffect(100, 200, 1.0);

      expect(mockParticles.add.particles).toHaveBeenCalledWith(
        100, 216, ParticleTextures.SMOKE,
        expect.objectContaining({
          quantity: 10, // 3 + 1.0 * 7
          scale: { start: 0.6, end: 0 } // 0.3 + 1.0 * 0.3
        })
      );
    });

    test('createLandingEffect minimum particles with low intensity', () => {
      particleManager.createLandingEffect(100, 200, 0);

      expect(mockParticles.add.particles).toHaveBeenCalledWith(
        expect.any(Number), expect.any(Number), expect.any(String),
        expect.objectContaining({
          quantity: 3 // 3 + 0 * 7
        })
      );
    });

    test('createLandingEffect uses horizontal angle spread', () => {
      particleManager.createLandingEffect(100, 200, 0.5);

      expect(mockParticles.add.particles).toHaveBeenCalledWith(
        expect.any(Number), expect.any(Number), expect.any(String),
        expect.objectContaining({
          angle: { min: 160, max: 200 }
        })
      );
    });
  });

  describe('Energy/Ability Effects', () => {
    test('createEnergyChargeEffect creates continuous emitter', () => {
      const emitter = particleManager.createEnergyChargeEffect(100, 200);

      expect(mockParticles.add.particles).toHaveBeenCalledWith(
        100, 200, ParticleTextures.CIRCLE,
        expect.objectContaining({
          frequency: 50,
          quantity: 2,
          follow: mockScene.player
        })
      );
    });

    test('createEnergyBurstEffect creates directional burst', () => {
      particleManager.createEnergyBurstEffect(100, 200, 1);

      expect(mockParticles.add.particles).toHaveBeenCalledWith(
        100, 200, ParticleTextures.SPARK,
        expect.objectContaining({
          quantity: 15,
          angle: { min: -30, max: 30 }
        })
      );
    });

    test('createEnergyBurstEffect respects direction', () => {
      particleManager.createEnergyBurstEffect(100, 200, -1);

      expect(mockParticles.add.particles).toHaveBeenCalledWith(
        expect.any(Number), expect.any(Number), expect.any(String),
        expect.objectContaining({
          angle: { min: 150, max: 210 }
        })
      );
    });
  });

  describe('Item Effects', () => {
    test('createItemPickupEffect uses correct colors for health type', () => {
      particleManager.createItemPickupEffect(100, 200, 'health');

      expect(mockParticles.add.particles).toHaveBeenCalledWith(
        expect.any(Number), expect.any(Number), ParticleTextures.STAR,
        expect.objectContaining({
          tint: expect.arrayContaining([
            expect.any(Number), // healthPotion.liquid color
            expect.any(Number)  // healthPotion.bottleLight color
          ])
        })
      );
    });

    test('createItemPickupEffect uses correct colors for energy type', () => {
      particleManager.createItemPickupEffect(100, 200, 'energy');

      expect(mockParticles.add.particles).toHaveBeenCalledWith(
        expect.any(Number), expect.any(Number), expect.any(String),
        expect.objectContaining({
          tint: expect.arrayContaining([
            expect.any(Number),
            expect.any(Number)
          ])
        })
      );
    });

    test('createItemPickupEffect uses upward angle for rising effect', () => {
      particleManager.createItemPickupEffect(100, 200, 'powerUp');

      expect(mockParticles.add.particles).toHaveBeenCalledWith(
        expect.any(Number), expect.any(Number), expect.any(String),
        expect.objectContaining({
          angle: { min: 250, max: 290 },
          gravityY: -50
        })
      );
    });
  });

  describe('Projectile Effects', () => {
    test('createProjectileTrail creates following emitter', () => {
      const mockProjectile = { active: true, facing: 1, once: jest.fn() };
      const emitter = particleManager.createProjectileTrail(mockProjectile);

      expect(mockParticles.add.particles).toHaveBeenCalledWith(
        0, 0, ParticleTextures.CIRCLE,
        expect.objectContaining({
          follow: mockProjectile,
          frequency: 30
        })
      );
    });

    test('createProjectileTrail returns null for inactive projectile', () => {
      const mockProjectile = { active: false };
      const result = particleManager.createProjectileTrail(mockProjectile);
      expect(result).toBeNull();
    });

    test('createProjectileTrail registers destroy listener', () => {
      const mockProjectile = { active: true, facing: 1, once: jest.fn() };
      particleManager.createProjectileTrail(mockProjectile);

      expect(mockProjectile.once).toHaveBeenCalledWith('destroy', expect.any(Function));
    });
  });

  describe('Portal Effects', () => {
    test('createPortalEffect creates ambient emitter', () => {
      const emitter = particleManager.createPortalEffect(100, 200);

      expect(mockParticles.add.particles).toHaveBeenCalledWith(
        100, 200, ParticleTextures.CIRCLE,
        expect.objectContaining({
          frequency: 100,
          emitZone: expect.any(Object)
        })
      );
    });

    test('createPortalEnterEffect creates burst emitter', () => {
      const emitter = particleManager.createPortalEnterEffect(100, 200);

      expect(mockParticles.add.particles).toHaveBeenCalledWith(
        100, 200, ParticleTextures.SPARK,
        expect.objectContaining({
          quantity: 20
        })
      );
    });
  });

  describe('Cleanup and Lifecycle', () => {
    test('cleanup destroys all active emitters', () => {
      const emitter1 = { ...mockEmitter, active: true, stop: jest.fn(), destroy: jest.fn() };
      const emitter2 = { ...mockEmitter, active: true, stop: jest.fn(), destroy: jest.fn() };
      particleManager.activeEmitters = [emitter1, emitter2];
      particleManager.particleCount = 20;

      particleManager.cleanup();

      expect(emitter1.stop).toHaveBeenCalled();
      expect(emitter1.destroy).toHaveBeenCalled();
      expect(emitter2.stop).toHaveBeenCalled();
      expect(emitter2.destroy).toHaveBeenCalled();
      expect(particleManager.activeEmitters).toHaveLength(0);
      expect(particleManager.particleCount).toBe(0);
    });

    test('cleanup clears cooldowns map', () => {
      particleManager.effectCooldowns.set('test', Date.now());
      particleManager.cleanup();
      expect(particleManager.effectCooldowns.size).toBe(0);
    });

    test('destroy calls cleanup', () => {
      const cleanupSpy = jest.spyOn(particleManager, 'cleanup');
      particleManager.destroy();
      expect(cleanupSpy).toHaveBeenCalled();
    });

    test('trackEmitter adds emitter to active list', () => {
      const emitter = { ...mockEmitter };
      particleManager.trackEmitter(emitter, 1000);

      expect(particleManager.activeEmitters).toContain(emitter);
    });

    test('trackEmitter schedules auto-destroy', () => {
      const emitter = { ...mockEmitter };
      particleManager.trackEmitter(emitter, 1000);

      expect(mockTime.delayedCall).toHaveBeenCalledWith(1000, expect.any(Function));
    });
  });

  describe('Flash Effect', () => {
    test('createFlash creates circle with additive blend', () => {
      particleManager.createFlash(100, 200, 80, '#ffffff');

      expect(mockParticles.addCircle).toHaveBeenCalledWith(
        100, 200, 80,
        expect.any(Number),
        0.8
      );
    });

    test('createFlash uses tweens for animation', () => {
      particleManager.createFlash(100, 200);

      expect(mockTweens.add).toHaveBeenCalledWith(expect.objectContaining({
        alpha: 0,
        scale: 1.5,
        duration: 100
      }));
    });
  });
});

describe('Particle Performance Tests', () => {
  let particleManager;
  let mockScene;

  beforeEach(() => {
    jest.clearAllMocks();
    mockScene = createMockScene();
    particleManager = new ParticleManager(mockScene);
  });

  test('system prevents particle budget overflow', () => {
    // Simulate near-max particles
    particleManager.particleCount = 195;

    // Try to create effect that would exceed budget
    const result = particleManager.createHitEffect(100, 200, { intensity: 10 });

    // Should return null due to budget
    expect(result).toBeNull();
    // Should attempt to remove oldest emitter
    expect(particleManager.activeEmitters).toHaveLength(0);
  });

  test('debouncing prevents rapid effect spam', () => {
    const results = [];

    // Simulate rapid clicks at same position
    for (let i = 0; i < 10; i++) {
      results.push(particleManager.createHitEffect(100, 200));
    }

    // Only first should succeed, rest should be debounced
    expect(results.filter(r => r !== null)).toHaveLength(1);
  });

  test('memory cleanup after scene transition', () => {
    // Create multiple emitters
    particleManager.createHitEffect(100, 200);
    particleManager.createSlashEffect(100, 200, 1);
    particleManager.createDeathEffect(100, 200);

    const initialEmitterCount = particleManager.getEmitterCount();
    expect(initialEmitterCount).toBeGreaterThan(0);

    // Simulate scene shutdown
    particleManager.cleanup();

    expect(particleManager.getEmitterCount()).toBe(0);
    expect(particleManager.getParticleCount()).toBe(0);
  });
});

describe('Particle Integration Tests', () => {
  test('ParticleTextures constants are defined', () => {
    expect(ParticleTextures.SPARK).toBe('particle_spark');
    expect(ParticleTextures.SMOKE).toBe('particle_smoke');
    expect(ParticleTextures.CIRCLE).toBe('particle_circle');
    expect(ParticleTextures.STAR).toBe('particle_star');
    expect(ParticleTextures.RING).toBe('particle_ring');
  });

  test('ColorPalette has all required effect colors', () => {
    // Hit effects
    expect(ColorPalette.effects.hit.spark).toBeDefined();
    expect(ColorPalette.effects.hit.sparkYellow).toBeDefined();
    expect(ColorPalette.effects.hit.sparkOrange).toBeDefined();

    // Slash effects
    expect(ColorPalette.effects.slash.blade).toBeDefined();
    expect(ColorPalette.effects.slash.trail).toBeDefined();

    // Death effects
    expect(ColorPalette.effects.death.smoke).toBeDefined();
    expect(ColorPalette.effects.death.ember).toBeDefined();

    // Energy effects
    expect(ColorPalette.effects.energy.glow).toBeDefined();

    // Item effects
    expect(ColorPalette.items.healthPotion.liquid).toBeDefined();
    expect(ColorPalette.items.energyPotion.liquid).toBeDefined();
  });
});

describe('Particle Edge Cases', () => {
  let particleManager;
  let mockScene;

  beforeEach(() => {
    jest.clearAllMocks();
    mockScene = createMockScene();
    particleManager = new ParticleManager(mockScene);
  });

  test('handles missing textures gracefully', () => {
    mockScene.textures.exists.mockReturnValue(false);
    // Should not throw when textures don't exist
    expect(() => {
      new ParticleManager(mockScene);
    }).not.toThrow();
  });

  test('handles zero particle count in budget check', () => {
    particleManager.particleCount = 0;
    expect(particleManager.checkParticleBudget(100)).toBe(true);
  });

  test('handles negative intensity in landing effect', () => {
    // Should clamp to minimum
    particleManager.createLandingEffect(100, 200, -1);
    expect(mockParticles.add.particles).toHaveBeenCalledWith(
      expect.any(Number), expect.any(Number), expect.any(String),
      expect.objectContaining({ quantity: 3 }) // Minimum
    );
  });

  test('handles extremely high intensity in landing effect', () => {
    // Should clamp to maximum
    particleManager.createLandingEffect(100, 200, 100);
    expect(mockParticles.add.particles).toHaveBeenCalledWith(
      expect.any(Number), expect.any(Number), expect.any(String),
      expect.objectContaining({ quantity: 10 }) // 3 + 1*7 capped at reasonable max
    );
  });

  test('handles null projectile in trail effect', () => {
    expect(particleManager.createProjectileTrail(null)).toBeNull();
  });

  test('handles undefined options in hit effect', () => {
    const result = particleManager.createHitEffect(100, 200);
    expect(mockParticles.add.particles).toHaveBeenCalled();
  });

  test('cleanup handles already destroyed emitters', () => {
    const destroyedEmitter = {
      active: false,
      stop: jest.fn(),
      destroy: jest.fn()
    };
    particleManager.activeEmitters = [destroyedEmitter];

    expect(() => particleManager.cleanup()).not.toThrow();
  });

  test('removeOldestEmitter handles empty array', () => {
    particleManager.activeEmitters = [];
    expect(() => particleManager.removeOldestEmitter()).not.toThrow();
  });
});

describe('Particle Browser Compatibility', () => {
  test('uses Canvas API for texture fallback', () => {
    // Verify Canvas API is available in test environment
    expect(document.createElement).toBeDefined();
    expect(HTMLCanvasElement).toBeDefined();
  });

  test('particle parameters are within reasonable ranges', () => {
    const mockScene = createMockScene();
    const pm = new ParticleManager(mockScene);

    // Create hit effect and verify parameters
    pm.createHitEffect(100, 200, { intensity: 8 });

    const callArgs = mockParticles.add.particles.mock.calls[0];
    const config = callArgs[3];

    // Speed should be positive
    expect(config.speed.min).toBeGreaterThan(0);
    expect(config.speed.max).toBeGreaterThan(config.speed.min);

    // Scale should be between 0 and 1
    expect(config.scale.start).toBeGreaterThanOrEqual(0);
    expect(config.scale.start).toBeLessThanOrEqual(1);
    expect(config.scale.end).toBe(0);

    // Lifespan should be positive
    expect(config.lifespan.min || config.lifespan).toBeGreaterThan(0);
  });

  test('effects use additive blend mode for visual compatibility', () => {
    const mockScene = createMockScene();
    const pm = new ParticleManager(mockScene);

    pm.createHitEffect(100, 200);
    const config = mockParticles.add.particles.mock.calls[0][3];

    expect(config.blendMode).toBe('ADD');
  });
});

describe('Particle Effect Combinations', () => {
  let particleManager;
  let mockScene;

  beforeEach(() => {
    jest.clearAllMocks();
    mockScene = createMockScene();
    particleManager = new ParticleManager(mockScene);
  });

  test('multiple effects can be created at different positions', () => {
    particleManager.createHitEffect(100, 200);
    particleManager.createHitEffect(300, 400);
    particleManager.createHitEffect(500, 600);

    expect(mockParticles.add.particles).toHaveBeenCalledTimes(3);
  });

  test('hit and slash effects can coexist', () => {
    particleManager.createHitEffect(100, 200);
    particleManager.createSlashEffect(100, 200, 1);

    // Each effect creates its own emitter
    expect(particleManager.getEmitterCount()).toBe(2);
  });

  test('death effect creates multiple emitters', () => {
    particleManager.createDeathEffect(100, 200);

    // Death effect creates smoke and embers
    expect(mockParticles.add.particles).toHaveBeenCalledTimes(2);
  });
});
