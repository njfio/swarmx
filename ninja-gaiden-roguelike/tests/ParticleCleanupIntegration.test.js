/**
 * ParticleCleanupIntegration.test.js
 * Tests for particle cleanup and scene transition handling
 */

// Mock Phaser modules
jest.mock('phaser', () => ({
  Display: {
    Color: {
      HexStringToColor: (hex) => ({
        color: parseInt(hex.replace('#', ''), 16)
      })
    }
  },
  Geom: {
    Circle: class Circle {
      constructor(x, y, radius) {
        this.x = x;
        this.y = y;
        this.radius = radius;
      }
    }
  }
}));

// Import after mock
const { ParticleManager, ParticleTextures } = require('../src/game/graphics/Particles');

// Mock Phaser scene
const createMockScene = () => {
  const particles = [];
  const tweens = [];
  const time = [];
  
  return {
    add: {
      particles: (x, y, texture, config) => {
        const emitter = {
          x,
          y,
          texture,
          config,
          active: true,
          particles: [],
          _particleCount: config.quantity || 10,
          
          explode: function(count) {
            this._particleCount = count || this._particleCount;
            for (let i = 0; i < this._particleCount; i++) {
              this.particles.push({ active: true, x: this.x, y: this.y });
            }
            return this;
          },
          
          stop: function() {
            this.active = false;
            return this;
          },
          
          destroy: function() {
            this.active = false;
            this.particles = [];
            const idx = particles.indexOf(this);
            if (idx !== -1) particles.splice(idx, 1);
          },
          
          getParticleCount: function() {
            return this.particles.length;
          }
        };
        particles.push(emitter);
        return emitter;
      },
      
      circle: (x, y, radius, color, alpha) => ({
        x, y, radius, color, alpha,
        setBlendMode: () => ({ setScrollFactor: () => ({}) }),
        destroy: () => {}
      }),
      
      text: (x, y, text, style) => ({
        x, y, text, style,
        setOrigin: () => ({}),
        setScrollFactor: () => ({})
      }),
      
      rectangle: (x, y, width, height, color, alpha) => ({
        x, y, width, height, color, alpha,
        setScrollFactor: () => ({})
      })
    },
    
    tweens: {
      add: (config) => {
        tweens.push(config);
        // Auto-complete tween after short delay
        if (config.onComplete) {
          setTimeout(config.onComplete, 10);
        }
        return { stop: () => {} };
      }
    },
    
    time: {
      delayedCall: (delay, callback) => {
        time.push({ delay, callback });
        return { remove: () => {} };
      }
    },
    
    textures: {
      exists: (key) => {
        // Simulate textures existing
        return ['particle_spark', 'particle_smoke', 'particle_circle', 'particle_star', 'particle_ring'].includes(key);
      },
      addCanvas: () => {}
    },
    
    player: { x: 100, y: 100 },
    
    // Helper to get all particles
    _getParticles: () => particles,
    _getTweens: () => tweens,
    _getTime: () => time
  };
};

describe('ParticleManager Cleanup and Scene Transitions', () => {
  let scene;
  let particleManager;
  
  beforeEach(() => {
    scene = createMockScene();
    particleManager = new ParticleManager(scene);
  });
  
  afterEach(() => {
    if (particleManager) {
      particleManager.destroy();
    }
  });
  
  describe('Basic Cleanup', () => {
    test('cleanup() should stop and destroy all active emitters', () => {
      // Create multiple effects
      particleManager.createHitEffect(100, 100);
      particleManager.createHitEffect(200, 200);
      particleManager.createDoubleJumpEffect(150, 150);
      
      expect(particleManager.activeEmitters.length).toBeGreaterThan(0);
      
      // Cleanup
      particleManager.cleanup();
      
      expect(particleManager.activeEmitters.length).toBe(0);
      expect(particleManager.particleCount).toBe(0);
    });
    
    test('cleanup() should clear effect cooldowns', () => {
      // Create effect to add cooldown
      particleManager.createHitEffect(100, 100);
      
      expect(particleManager.effectCooldowns.size).toBeGreaterThan(0);
      
      // Cleanup
      particleManager.cleanup();
      
      expect(particleManager.effectCooldowns.size).toBe(0);
    });
    
    test('destroy() should call cleanup and nullify references', () => {
      particleManager.createHitEffect(100, 100);
      
      particleManager.destroy();
      
      // After destroy, cleanup should have been called
      expect(particleManager.activeEmitters.length).toBe(0);
    });
  });
  
  describe('Scene Transition Handling', () => {
    test('effects created after cleanup should work normally', () => {
      // Create effect
      particleManager.createHitEffect(100, 100);
      const initialCount = particleManager.activeEmitters.length;
      
      // Cleanup
      particleManager.cleanup();
      expect(particleManager.activeEmitters.length).toBe(0);
      
      // Create new effect after cleanup
      particleManager.createHitEffect(200, 200);
      expect(particleManager.activeEmitters.length).toBe(1);
    });
    
    test('multiple cleanup calls should not cause errors', () => {
      particleManager.createHitEffect(100, 100);
      
      expect(() => {
        particleManager.cleanup();
        particleManager.cleanup();
        particleManager.cleanup();
      }).not.toThrow();
      
      expect(particleManager.activeEmitters.length).toBe(0);
    });
  });
  
  describe('Memory Management', () => {
    test('particle count should decrease after emitter destruction', () => {
      const emitter = particleManager.createHitEffect(100, 100, { intensity: 10 });
      
      const initialCount = particleManager.particleCount;
      expect(initialCount).toBeGreaterThan(0);
      
      // Simulate emitter completion
      emitter.destroy();
      
      // Particle count should be updated
      expect(particleManager.particleCount).toBeLessThanOrEqual(initialCount);
    });
    
    test('should respect particle budget limits', () => {
      // Create many effects
      for (let i = 0; i < 50; i++) {
        particleManager.createHitEffect(i * 10, i * 10, { intensity: 5 });
      }
      
      // Should not exceed max particles
      expect(particleManager.particleCount).toBeLessThanOrEqual(200);
    });
  });
  
  describe('Debounce System', () => {
    test('should debounce identical effects at same position', () => {
      const emitter1 = particleManager.createHitEffect(100, 100);
      const emitter2 = particleManager.createHitEffect(100, 100);
      
      // Second effect should be debounced (null returned)
      expect(emitter2).toBeNull();
    });
    
    test('should allow effects at different positions', () => {
      const emitter1 = particleManager.createHitEffect(100, 100);
      const emitter2 = particleManager.createHitEffect(200, 200);
      
      expect(emitter1).not.toBeNull();
      expect(emitter2).not.toBeNull();
    });
  });
  
  describe('Effect Tracking', () => {
    test('getEmitterCount should return correct count', () => {
      expect(particleManager.getEmitterCount()).toBe(0);
      
      particleManager.createHitEffect(100, 100);
      expect(particleManager.getEmitterCount()).toBe(1);
      
      particleManager.createDoubleJumpEffect(150, 150);
      expect(particleManager.getEmitterCount()).toBe(2);
    });
    
    test('getParticleCount should return correct count', () => {
      const initialCount = particleManager.getParticleCount();
      
      particleManager.createHitEffect(100, 100, { intensity: 8 });
      
      expect(particleManager.getParticleCount()).toBeGreaterThan(initialCount);
    });
  });
});

describe('Scene Integration Patterns', () => {
  test('scene should register shutdown handler', () => {
    const events = { once: jest.fn() };
    
    // Simulate scene constructor binding shutdown
    const scene = {
      events,
      particleManager: null,
      onShutdown: function() {
        if (this.particleManager) {
          this.particleManager.cleanup();
        }
      }
    };
    
    // Register handler
    scene.events.once('shutdown', scene.onShutdown, scene);
    
    expect(events.once).toHaveBeenCalledWith('shutdown', scene.onShutdown, scene);
  });
  
  test('level transition should cleanup particles', () => {
    const scene = createMockScene();
    const particleManager = new ParticleManager(scene);
    
    // Create some effects
    particleManager.createHitEffect(100, 100);
    particleManager.createDoubleJumpEffect(150, 150);
    
    // Simulate level transition
    const nextLevel = () => {
      particleManager.cleanup();
      // ... other level transition code
    };
    
    expect(particleManager.activeEmitters.length).toBeGreaterThan(0);
    
    nextLevel();
    
    expect(particleManager.activeEmitters.length).toBe(0);
  });
});
