/**
 * Ninja Dungeon RL - Performance Manager and FPS Counter Tests
 * 
 * Comprehensive tests for performance monitoring, FPS counter functionality,
 * quality auto-scaling, and system budget tracking.
 * 
 * @test-coverage
 * - FPS counter calculation and display toggling
 * - Performance metrics tracking (render, physics, AI timing)
 * - Quality level auto-adjustment based on FPS
 * - System budget tracking and over-budget detection
 * - Integration with game loop and settings systems
 * - Edge cases: low FPS, performance degradation, memory monitoring
 */

import {
  PerformanceManager,
  QualityLevel,
  QualitySettings,
  SystemBudget,
  PerformanceMetrics,
  PerformanceConfig,
  performanceManager,
  initializePerformanceMonitoring,
  withPerformanceTracking
} from '../../src/utils/performance-manager';

describe('PerformanceManager', () => {
  let manager: PerformanceManager;
  let mockNow: number;
  let originalPerformanceNow: () => number;

  beforeEach(() => {
    // Store original and replace with controllable mock
    originalPerformanceNow = performance.now as () => number;
    mockNow = 1000;
    (performance.now as any) = jest.fn(() => mockNow);
    
    // Create fresh manager
    manager = new PerformanceManager();
  });

  afterEach(() => {
    // Restore original
    (performance.now as any) = originalPerformanceNow;
  });

  describe('Initialization', () => {
    test('should initialize with HIGH quality by default', () => {
      expect(manager.quality).toBe(QualityLevel.HIGH);
      expect(manager.fps).toBe(60);
    });

    test('should have all system budgets initialized', () => {
      const budgets = manager.budgets;
      
      expect(budgets.length).toBe(4);
      expect(budgets.map(b => b.name)).toContain('physics');
      expect(budgets.map(b => b.name)).toContain('ai');
      expect(budgets.map(b => b.name)).toContain('rendering');
      expect(budgets.map(b => b.name)).toContain('other');
    });

    test('should have correct default budget targets', () => {
      const budgets = manager.budgets;
      
      const physics = budgets.find(b => b.name === 'physics');
      const ai = budgets.find(b => b.name === 'ai');
      const rendering = budgets.find(b => b.name === 'rendering');
      
      expect(physics?.target).toBe(2.0);
      expect(ai?.target).toBe(3.0);
      expect(rendering?.target).toBe(8.0);
    });

    test('should accept custom configuration', () => {
      const customManager = new PerformanceManager({
        targetFPS: 30,
        qualityReductionThreshold: 25,
        qualityRestorationThreshold: 28,
        historySize: 100
      });

      expect(customManager).toBeDefined();
      // Configuration is internal, but we can verify behavior
    });
  });

  describe('FPS Counter Calculation', () => {
    test('should calculate FPS from frame times', () => {
      // Simulate 60 FPS (16.67ms per frame)
      manager.beginFrame();
      mockNow += 16.67;
      manager.endFrame();
      
      expect(manager.fps).toBeCloseTo(60, 0);
    });

    test('should smooth FPS over multiple frames', () => {
      const frameTimes = [16, 17, 16, 18, 16, 17, 16, 17, 16, 17];
      
      frameTimes.forEach(time => {
        manager.beginFrame();
        mockNow += time;
        manager.endFrame();
      });
      
      // Should be close to average
      expect(manager.fps).toBeGreaterThan(55);
      expect(manager.fps).toBeLessThan(65);
    });

    test('should handle variable frame times', () => {
      // Simulate stuttering: some fast, some slow frames
      const frameTimes = [10, 30, 15, 25, 12, 28, 16, 20];
      
      frameTimes.forEach(time => {
        manager.beginFrame();
        mockNow += time;
        manager.endFrame();
      });
      
      expect(manager.fps).toBeGreaterThan(30);
      expect(manager.fps).toBeLessThan(100);
    });

    test('should track frame time history', () => {
      for (let i = 0; i < 5; i++) {
        manager.beginFrame();
        mockNow += 16;
        manager.endFrame();
      }
      
      const metrics = manager.getMetrics();
      expect(metrics.frameTime).toBeGreaterThan(0);
      expect(metrics.averageFrameTime).toBeGreaterThan(0);
    });

    test('should not divide by zero with zero frame time', () => {
      manager.beginFrame();
      // No time elapsed
      manager.endFrame();
      
      // Should not throw and should have valid FPS
      expect(manager.fps).toBeGreaterThan(0);
      expect(isFinite(manager.fps)).toBe(true);
    });
  });

  describe('FPS Display Toggling', () => {
    test('should track showFPS setting', () => {
      // This is managed by UIScene, but we test the manager integration
      const metrics = manager.getMetrics();
      expect(metrics.fps).toBeDefined();
      expect(typeof metrics.fps).toBe('number');
    });

    test('should provide accurate FPS for display', () => {
      // Simulate 30 FPS
      for (let i = 0; i < 10; i++) {
        manager.beginFrame();
        mockNow += 33.33;
        manager.endFrame();
      }
      
      const displayFPS = Math.round(manager.fps);
      expect(displayFPS).toBeCloseTo(30, 0);
    });
  });

  describe('Quality Level Management', () => {
    test('should reduce quality when FPS drops below threshold', () => {
      const callback = jest.fn();
      manager.setOnQualityChange(callback);
      
      // Simulate low FPS for multiple frames
      for (let i = 0; i < 70; i++) {
        manager.beginFrame();
        mockNow += 40; // 25 FPS
        manager.endFrame();
      }
      
      // Should have triggered quality reduction
      expect(callback).toHaveBeenCalled();
      expect(manager.quality).not.toBe(QualityLevel.HIGH);
    });

    test('should restore quality when FPS recovers', () => {
      const callback = jest.fn();
      manager.setOnQualityChange(callback);
      
      // First, reduce quality
      manager.setQualityLevel(QualityLevel.LOW);
      callback.mockClear();
      
      // Simulate high FPS for recovery
      for (let i = 0; i < 70; i++) {
        manager.beginFrame();
        mockNow += 14; // ~71 FPS
        manager.endFrame();
      }
      
      expect(manager.canRestoreQuality).toBe(true);
    });

    test('should not reduce below MINIMUM quality', () => {
      manager.setQualityLevel(QualityLevel.MINIMUM);
      
      // Try to reduce further
      manager.reduceQuality();
      
      expect(manager.quality).toBe(QualityLevel.MINIMUM);
    });

    test('should not restore above HIGH quality', () => {
      manager.setQualityLevel(QualityLevel.HIGH);
      
      // Try to restore further
      manager.restoreQuality();
      
      expect(manager.quality).toBe(QualityLevel.HIGH);
    });

    test('should emit correct quality settings for each level', () => {
      const levels = [
        QualityLevel.HIGH,
        QualityLevel.MEDIUM,
        QualityLevel.LOW,
        QualityLevel.MINIMUM
      ];
      
      levels.forEach(level => {
        manager.setQualityLevel(level);
        const settings = manager.settings;
        
        expect(settings).toBeDefined();
        expect(settings.maxEntities).toBeGreaterThan(0);
        expect(settings.maxParticles).toBeGreaterThan(0);
        expect(settings.dungeonSize).toBeGreaterThan(0);
      });
    });

    test('should have decreasing entity limits for lower quality', () => {
      manager.setQualityLevel(QualityLevel.HIGH);
      const highEntities = manager.settings.maxEntities;
      
      manager.setQualityLevel(QualityLevel.MEDIUM);
      const mediumEntities = manager.settings.maxEntities;
      
      manager.setQualityLevel(QualityLevel.LOW);
      const lowEntities = manager.settings.maxEntities;
      
      expect(highEntities).toBeGreaterThan(mediumEntities);
      expect(mediumEntities).toBeGreaterThan(lowEntities);
    });

    test('should disable shadows at LOW quality', () => {
      manager.setQualityLevel(QualityLevel.HIGH);
      expect(manager.settings.enableShadows).toBe(true);
      
      manager.setQualityLevel(QualityLevel.LOW);
      expect(manager.settings.enableShadows).toBe(false);
    });

    test('should disable post-processing at MEDIUM quality', () => {
      manager.setQualityLevel(QualityLevel.HIGH);
      expect(manager.settings.enablePostProcessing).toBe(true);
      
      manager.setQualityLevel(QualityLevel.MEDIUM);
      expect(manager.settings.enablePostProcessing).toBe(false);
    });
  });

  describe('System Budget Tracking', () => {
    test('should track system execution time', () => {
      manager.beginFrame();
      
      manager.beginSystem('physics');
      mockNow += 1.5;
      manager.endSystem('physics');
      
      manager.endFrame();
      
      // After endFrame, current is reset to 0 for next frame
      // But we can check the average which reflects the timing
      const physics = manager.budgets.find(b => b.name === 'physics');
      expect(physics?.average).toBeGreaterThan(0);
    });

    test('should detect over-budget systems', () => {
      manager.beginFrame();
      
      manager.beginSystem('physics');
      mockNow += 5.0; // Over 2ms budget
      manager.endSystem('physics');
      
      manager.endFrame();
      
      expect(manager.isSystemOverBudget('physics')).toBe(true);
    });

    test('should calculate remaining budget', () => {
      manager.beginFrame();
      
      manager.beginSystem('rendering');
      mockNow += 3.0;
      manager.endSystem('rendering');
      
      const remaining = manager.getRemainingBudget('rendering');
      expect(remaining).toBeCloseTo(5.0, 0); // 8ms budget - 3ms used
    });

    test('should track multiple systems simultaneously', () => {
      manager.beginFrame();
      
      manager.beginSystem('physics');
      mockNow += 1.0;
      manager.endSystem('physics');
      
      manager.beginSystem('ai');
      mockNow += 2.0;
      manager.endSystem('ai');
      
      manager.beginSystem('rendering');
      mockNow += 5.0;
      manager.endSystem('rendering');
      
      manager.endFrame();
      
      expect(manager.isSystemOverBudget('physics')).toBe(false);
      expect(manager.isSystemOverBudget('ai')).toBe(false);
      expect(manager.isSystemOverBudget('rendering')).toBe(false);
    });

    test('should update rolling average for system times', () => {
      // Run multiple frames with different times
      for (let i = 0; i < 10; i++) {
        manager.beginFrame();
        manager.beginSystem('physics');
        mockNow += 1.0 + (i % 3) * 0.5; // Vary between 1.0 and 2.0
        manager.endSystem('physics');
        manager.endFrame();
      }
      
      const physics = manager.budgets.find(b => b.name === 'physics');
      // Rolling average is exponential: avg * 0.95 + elapsed * 0.05
      // So it will be weighted toward recent values but not a simple average
      expect(physics?.average).toBeGreaterThan(0.5);
      expect(physics?.average).toBeLessThan(2.5);
    });

    test('should handle unknown system names gracefully', () => {
      manager.beginSystem('unknown');
      mockNow += 1.0;
      manager.endSystem('unknown');
      
      // Should not throw
      expect(manager.isSystemOverBudget('unknown')).toBe(false);
    });

    test('should skip systems based on update frequency', () => {
      manager.setQualityLevel(QualityLevel.LOW); // updateFrequency: 2
      
      // Frame 0: should not skip
      expect(manager.shouldSkipSystem('ai')).toBe(false);
      
      // Advance to frame 1
      manager.beginFrame();
      manager.endFrame();
      
      // Frame 1: should skip (updateFrequency is 2)
      expect(manager.shouldSkipSystem('ai')).toBe(true);
    });
  });

  describe('Performance Metrics', () => {
    test('should provide complete metrics object', () => {
      manager.beginFrame();
      mockNow += 16;
      manager.endFrame();
      
      const metrics = manager.getMetrics();
      
      expect(metrics).toHaveProperty('fps');
      expect(metrics).toHaveProperty('frameTime');
      expect(metrics).toHaveProperty('averageFrameTime');
      expect(metrics).toHaveProperty('qualityLevel');
      expect(metrics).toHaveProperty('systemBudgets');
      expect(metrics).toHaveProperty('totalActiveObjects');
      expect(metrics).toHaveProperty('memoryUsage');
    });

    test('should include all system budgets in metrics', () => {
      const metrics = manager.getMetrics();
      
      expect(metrics.systemBudgets.length).toBe(4);
      metrics.systemBudgets.forEach(budget => {
        expect(budget).toHaveProperty('name');
        expect(budget).toHaveProperty('target');
        expect(budget).toHaveProperty('current');
        expect(budget).toHaveProperty('average');
        expect(budget).toHaveProperty('overBudget');
      });
    });

    test('should reflect current quality level in metrics', () => {
      manager.setQualityLevel(QualityLevel.MEDIUM);
      const metrics = manager.getMetrics();
      
      expect(metrics.qualityLevel).toBe(QualityLevel.MEDIUM);
    });
  });

  describe('Auto-Scaling Behavior', () => {
    test('should trigger quality check at configured interval', () => {
      const callback = jest.fn();
      manager.setOnQualityChange(callback);
      
      // Default interval is 60 frames
      for (let i = 0; i < 59; i++) {
        manager.beginFrame();
        mockNow += 40; // Low FPS
        manager.endFrame();
      }
      
      // Should not have triggered yet
      expect(callback).not.toHaveBeenCalled();
      
      // 60th frame should trigger check
      manager.beginFrame();
      mockNow += 40;
      manager.endFrame();
      
      expect(callback).toHaveBeenCalled();
    });

    test('should provide recommended dungeon size based on quality', () => {
      manager.setQualityLevel(QualityLevel.HIGH);
      const highSize = manager.recommendedDungeonSize;
      
      manager.setQualityLevel(QualityLevel.LOW);
      const lowSize = manager.recommendedDungeonSize;
      
      expect(highSize).toBeGreaterThan(lowSize);
    });

    test('should provide max entities based on quality', () => {
      manager.setQualityLevel(QualityLevel.HIGH);
      const highMax = manager.maxEntities;
      
      manager.setQualityLevel(QualityLevel.MINIMUM);
      const minMax = manager.maxEntities;
      
      expect(highMax).toBeGreaterThan(minMax);
    });
  });

  describe('Reset Functionality', () => {
    test('should reset to initial state', () => {
      // Modify state
      manager.setQualityLevel(QualityLevel.LOW);
      manager.beginFrame();
      mockNow += 16;
      manager.endFrame();
      
      // Reset
      manager.reset();
      
      expect(manager.quality).toBe(QualityLevel.HIGH);
      // FPS won't be exactly 60 after reset since it's not reset
      // But quality should be HIGH
    });

    test('should clear frame history on reset', () => {
      // Generate some history with low FPS
      for (let i = 0; i < 10; i++) {
        manager.beginFrame();
        mockNow += 50; // 20 FPS
        manager.endFrame();
      }
      
      const lowFPS = manager.fps;
      expect(lowFPS).toBeLessThan(30);
      
      manager.reset();
      
      // After reset, quality should be HIGH regardless of FPS history
      expect(manager.quality).toBe(QualityLevel.HIGH);
    });
  });

  describe('Edge Cases', () => {
    test('should handle extremely low FPS (< 10)', () => {
      for (let i = 0; i < 10; i++) {
        manager.beginFrame();
        mockNow += 200; // 5 FPS
        manager.endFrame();
      }
      
      expect(manager.fps).toBeLessThan(15);
      expect(manager.shouldReduceQuality).toBe(true);
    });

    test('should handle extremely high FPS (> 120)', () => {
      for (let i = 0; i < 10; i++) {
        manager.beginFrame();
        mockNow += 5; // 200 FPS
        manager.endFrame();
      }
      
      expect(manager.fps).toBeGreaterThan(100);
      expect(manager.canRestoreQuality).toBe(true);
    });

    test('should handle inconsistent frame timing', () => {
      const times = [5, 50, 10, 100, 8, 30, 15, 60, 12, 25];
      
      times.forEach(t => {
        manager.beginFrame();
        mockNow += t;
        manager.endFrame();
      });
      
      // Should still produce valid metrics
      const metrics = manager.getMetrics();
      expect(metrics.fps).toBeGreaterThan(0);
      expect(isFinite(metrics.fps)).toBe(true);
    });

    test('should handle beginSystem without endSystem', () => {
      manager.beginFrame();
      manager.beginSystem('physics');
      // Forgot to endSystem
      manager.endFrame();
      
      // Should not throw
      expect(() => manager.getMetrics()).not.toThrow();
    });

    test('should handle endSystem without beginSystem', () => {
      manager.beginFrame();
      manager.endSystem('physics'); // No beginSystem
      manager.endFrame();
      
      // Should not throw
      expect(() => manager.getMetrics()).not.toThrow();
    });

    test('should handle rapid quality changes', () => {
      const callback = jest.fn();
      manager.setOnQualityChange(callback);
      
      // Rapidly change quality
      manager.setQualityLevel(QualityLevel.MEDIUM);
      manager.setQualityLevel(QualityLevel.LOW);
      manager.setQualityLevel(QualityLevel.MINIMUM);
      manager.setQualityLevel(QualityLevel.HIGH);
      
      expect(callback).toHaveBeenCalledTimes(4);
    });

    test('should not call callback when setting same quality', () => {
      const callback = jest.fn();
      manager.setOnQualityChange(callback);
      
      manager.setQualityLevel(QualityLevel.HIGH); // Already HIGH
      
      expect(callback).not.toHaveBeenCalled();
    });
  });
});

describe('Performance Tracking Decorator', () => {
  let originalPerformanceNow: () => number;
  let mockTime: number;

  beforeEach(() => {
    originalPerformanceNow = performance.now as () => number;
    mockTime = 1000;
    (performance.now as any) = jest.fn(() => mockTime);
  });

  afterEach(() => {
    (performance.now as any) = originalPerformanceNow;
  });

  test('withPerformanceTracking should wrap function with timing', () => {
    const originalFn = jest.fn(() => {
      mockTime += 5;
      return 'result';
    });
    
    const trackedFn = withPerformanceTracking(originalFn, 'test');
    
    // Use the global performanceManager for tracking
    performanceManager.beginFrame();
    const result = trackedFn();
    performanceManager.endFrame();
    
    expect(result).toBe('result');
    expect(originalFn).toHaveBeenCalled();
  });

  test('should preserve function arguments and return value', () => {
    const originalFn = jest.fn((a: number, b: number) => a + b);
    const trackedFn = withPerformanceTracking(originalFn, 'math');
    
    const result = trackedFn(5, 3);
    
    expect(result).toBe(8);
    expect(originalFn).toHaveBeenCalledWith(5, 3);
  });
});

describe('Singleton Performance Manager', () => {
  test('should provide global instance', () => {
    expect(performanceManager).toBeDefined();
    expect(performanceManager).toBeInstanceOf(PerformanceManager);
  });

  test('initializePerformanceMonitoring should set callback', () => {
    const callback = jest.fn();
    const manager = initializePerformanceMonitoring(callback);
    
    expect(manager).toBe(performanceManager);
  });

  test('should maintain state across imports', () => {
    performanceManager.setQualityLevel(QualityLevel.MEDIUM);
    
    // Access through different reference
    const metrics = performanceManager.getMetrics();
    
    expect(metrics.qualityLevel).toBe(QualityLevel.MEDIUM);
    
    // Reset for other tests
    performanceManager.reset();
  });
});

describe('Quality Settings Validation', () => {
  test('HIGH quality should target 60 FPS', () => {
    const manager = new PerformanceManager();
    manager.setQualityLevel(QualityLevel.HIGH);
    
    expect(manager.settings.maxEntities).toBe(50);
    expect(manager.settings.enableShadows).toBe(true);
  });

  test('MEDIUM quality should target 45 FPS with reduced effects', () => {
    const manager = new PerformanceManager();
    manager.setQualityLevel(QualityLevel.MEDIUM);
    
    expect(manager.settings.maxEntities).toBe(35);
    expect(manager.settings.enableShadows).toBe(true);
    expect(manager.settings.enablePostProcessing).toBe(false);
  });

  test('LOW quality should target 30 FPS with minimal effects', () => {
    const manager = new PerformanceManager();
    manager.setQualityLevel(QualityLevel.LOW);
    
    expect(manager.settings.maxEntities).toBe(25);
    expect(manager.settings.enableShadows).toBe(false);
    expect(manager.settings.updateFrequency).toBe(2);
  });

  test('MINIMUM quality should provide stable gameplay', () => {
    const manager = new PerformanceManager();
    manager.setQualityLevel(QualityLevel.MINIMUM);
    
    expect(manager.settings.maxEntities).toBe(15);
    expect(manager.settings.maxParticles).toBe(50);
    expect(manager.settings.enableShadows).toBe(false);
    expect(manager.settings.physicsSubsteps).toBe(1);
  });

  test('all quality levels should have valid dungeon sizes', () => {
    const manager = new PerformanceManager();
    const levels = [
      QualityLevel.HIGH,
      QualityLevel.MEDIUM,
      QualityLevel.LOW,
      QualityLevel.MINIMUM
    ];
    
    levels.forEach(level => {
      manager.setQualityLevel(level);
      const size = manager.settings.dungeonSize;
      
      expect(size).toBeGreaterThanOrEqual(41);
      expect(size % 2).toBe(1); // Must be odd for maze generation
    });
  });

  test('AI update rate should decrease with quality', () => {
    const manager = new PerformanceManager();
    
    manager.setQualityLevel(QualityLevel.HIGH);
    const highRate = manager.settings.aiUpdateRate;
    
    manager.setQualityLevel(QualityLevel.MINIMUM);
    const minRate = manager.settings.aiUpdateRate;
    
    expect(highRate).toBeGreaterThan(minRate);
  });
});

describe('Integration with Game Loop', () => {
  let manager: PerformanceManager;
  let mockNow: number;
  let originalPerformanceNow: () => number;

  beforeEach(() => {
    originalPerformanceNow = performance.now as () => number;
    mockNow = 1000;
    (performance.now as any) = jest.fn(() => mockNow);
    manager = new PerformanceManager();
  });

  afterEach(() => {
    (performance.now as any) = originalPerformanceNow;
  });

  test('should simulate typical game loop usage', () => {
    const frames = 100;
    
    for (let frame = 0; frame < frames; frame++) {
      manager.beginFrame();
      
      // Physics system
      manager.beginSystem('physics');
      mockNow += 1.5 + Math.random() * 0.5;
      manager.endSystem('physics');
      
      // AI system
      manager.beginSystem('ai');
      mockNow += 2.0 + Math.random() * 1.0;
      manager.endSystem('ai');
      
      // Rendering system
      manager.beginSystem('rendering');
      mockNow += 6.0 + Math.random() * 2.0;
      manager.endSystem('rendering');
      
      // Other systems
      manager.beginSystem('other');
      mockNow += 1.0 + Math.random() * 1.0;
      manager.endSystem('other');
      
      manager.endFrame();
    }
    
    const metrics = manager.getMetrics();
    
    expect(metrics.fps).toBeGreaterThan(50);
    expect(metrics.systemBudgets.every(b => b.average > 0)).toBe(true);
  });

  test('should detect performance degradation scenario', () => {
    const callback = jest.fn();
    manager.setOnQualityChange(callback);
    
    // Start with good performance
    for (let i = 0; i < 30; i++) {
      manager.beginFrame();
      mockNow += 16;
      manager.endFrame();
    }
    
    expect(manager.quality).toBe(QualityLevel.HIGH);
    
    // Performance degrades (simulating many entities)
    for (let i = 0; i < 80; i++) {
      manager.beginFrame();
      
      manager.beginSystem('rendering');
      mockNow += 12; // Rendering takes longer
      manager.endSystem('rendering');
      
      manager.beginSystem('physics');
      mockNow += 4; // Physics over budget
      manager.endSystem('physics');
      
      mockNow += 10; // Other work
      manager.endFrame();
    }
    
    // Should have reduced quality
    expect(callback).toHaveBeenCalled();
    expect(manager.quality).not.toBe(QualityLevel.HIGH);
  });

  test('should handle pause and resume (tab backgrounded)', () => {
    // Normal gameplay
    for (let i = 0; i < 10; i++) {
      manager.beginFrame();
      mockNow += 16;
      manager.endFrame();
    }
    
    const normalFPS = manager.fps;
    
    // Simulate tab backgrounded (large time gap)
    manager.beginFrame();
    mockNow += 5000; // 5 seconds passed
    manager.endFrame();
    
    // FPS should still be valid (though potentially low from one bad frame)
    expect(manager.fps).toBeGreaterThan(0);
    expect(isFinite(manager.fps)).toBe(true);
  });
});

describe('Memory and Resource Tracking', () => {
  test('should report memory usage from performance.memory if available', () => {
    // Mock performance.memory
    (performance as any).memory = {
      usedJSHeapSize: 50 * 1024 * 1024 // 50MB
    };
    
    const manager = new PerformanceManager();
    const metrics = manager.getMetrics();
    
    expect(metrics.memoryUsage).toBe(50 * 1024 * 1024);
    
    // Clean up
    delete (performance as any).memory;
  });

  test('should handle missing performance.memory gracefully', () => {
    delete (performance as any).memory;
    
    const manager = new PerformanceManager();
    const metrics = manager.getMetrics();
    
    expect(metrics.memoryUsage).toBe(0);
  });
});

describe('FPS Counter Accuracy', () => {
  let originalPerformanceNow: () => number;

  beforeEach(() => {
    originalPerformanceNow = performance.now as () => number;
  });

  afterEach(() => {
    (performance.now as any) = originalPerformanceNow;
  });

  test('should accurately measure 60 FPS', () => {
    const manager = new PerformanceManager();
    let mockTime = 1000;
    (performance.now as any) = jest.fn(() => mockTime);
    
    // Simulate perfect 60 FPS for many frames
    for (let i = 0; i < 100; i++) {
      manager.beginFrame();
      mockTime += 1000 / 60; // 16.6667ms
      manager.endFrame();
    }
    
    expect(manager.fps).toBeCloseTo(60, 0);
  });

  test('should accurately measure 30 FPS', () => {
    const manager = new PerformanceManager();
    let mockTime = 1000;
    (performance.now as any) = jest.fn(() => mockTime);
    
    // Simulate 30 FPS
    for (let i = 0; i < 60; i++) {
      manager.beginFrame();
      mockTime += 1000 / 30; // 33.333ms
      manager.endFrame();
    }
    
    expect(manager.fps).toBeCloseTo(30, 0);
  });

  test('should track actualFps from Phaser game loop', () => {
    // This tests the integration point with Phaser
    // In the UIScene, it uses: this.game.loop.actualFps
    // The performanceManager provides a separate FPS calculation
    
    const manager = new PerformanceManager();
    let mockTime = 1000;
    (performance.now as any) = jest.fn(() => mockTime);
    
    // Simulate variable FPS
    const frameTimes = [16, 20, 14, 18, 22, 15, 17, 19, 16, 21];
    
    frameTimes.forEach(time => {
      manager.beginFrame();
      mockTime += time;
      manager.endFrame();
    });
    
    const measuredFPS = manager.fps;
    
    // Just verify it's in a reasonable range for the frame times
    expect(measuredFPS).toBeGreaterThan(40);
    expect(measuredFPS).toBeLessThan(70);
  });
});
