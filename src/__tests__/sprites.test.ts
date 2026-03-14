/**
 * Ninja Dungeon RL - Sprite Generation Test
 * 
 * Test file to verify the optimized sprite generation system.
 * Run with: npm test -- --testPathPattern=sprites
 * 
 * @module __tests__/sprites
 */

import { 
  generateSpriteSheet, 
  generateSpriteSheetSync,
  generateAllSpritesOptimized,
  initSpriteSystem,
  SpriteConfig,
  spriteGenerators,
  LODLevel,
  getSpriteAtLOD,
  createLODSpriteSheet,
  getLODStats
} from '../assets/sprites';

import { 
  initCache, 
  generateCacheKey, 
  getCachedSprite, 
  cacheSprite,
  getCacheStats,
  clearCache,
  isCacheAvailable 
} from '../assets/cache';

import { 
  LODLevel as LODLevelEnum,
  preloadThemeSprites,
  clearLODCache 
} from '../assets/lod';

import { DungeonTheme } from '../core/config';

// Mock Phaser Scene for testing
class MockScene {
  textures = {
    addCanvas: jest.fn()
  };
  cameras = {
    main: { width: 800, height: 600 }
  };
  time = {
    delayedCall: jest.fn()
  };
  anims = {
    create: jest.fn()
  };
}

describe('Sprite Generation System', () => {
  let mockScene: MockScene;
  
  beforeEach(() => {
    mockScene = new MockScene();
    // Clear any existing cache
    clearCache();
    clearLODCache();
  });
  
  describe('Cache System', () => {
    test('should initialize cache system', async () => {
      await initCache();
      // Cache might not be available in test environment (no IndexedDB)
      console.log('Cache available:', isCacheAvailable());
    });
    
    test('should generate cache keys correctly', () => {
      const key1 = generateCacheKey('player', 'cave', 1, 0);
      expect(key1).toBe('player_cave_lod1_v0');
      
      const key2 = generateCacheKey('floor', 'temple', 0, 3);
      expect(key2).toBe('floor_temple_lod0_v3');
    });
  });
  
  describe('LOD System', () => {
    test('should provide LOD stats', () => {
      const stats = getLODStats();
      expect(stats).toHaveProperty('totalCached');
      expect(stats).toHaveProperty('previewLoaded');
      expect(stats).toHaveProperty('normalLoaded');
      expect(stats).toHaveProperty('highLoaded');
      expect(stats).toHaveProperty('loading');
    });
    
    test('should create LOD sprite sheets', () => {
      // Create a mock canvas
      const canvas = document.createElement('canvas');
      canvas.width = 32;
      canvas.height = 32;
      
      const lodCanvas = createLODSpriteSheet(canvas, LODLevel.PREVIEW);
      expect(lodCanvas.width).toBe(16); // 50% of 32
      expect(lodCanvas.height).toBe(16);
    });
  });
  
  describe('Sprite Generators', () => {
    test('should generate player sprites', () => {
      const canvas = document.createElement('canvas');
      canvas.width = 16 * 10;
      canvas.height = 24;
      const ctx = canvas.getContext('2d')!;
      
      // Should not throw
      expect(() => {
        spriteGenerators.player(ctx, 16, 24);
      }).not.toThrow();
    });
    
    test('should generate enemy sprites', () => {
      const canvas = document.createElement('canvas');
      canvas.width = 16 * 8;
      canvas.height = 16;
      const ctx = canvas.getContext('2d')!;
      
      expect(() => {
        spriteGenerators.enemies(ctx, 16, 16);
      }).not.toThrow();
    });
    
    test('should generate tile sprites', () => {
      const canvas = document.createElement('canvas');
      canvas.width = 16 * 10;
      canvas.height = 16;
      const ctx = canvas.getContext('2d')!;
      
      expect(() => {
        spriteGenerators.tiles(ctx, 16, 16);
      }).not.toThrow();
    });
    
    test('should generate item sprites', () => {
      const canvas = document.createElement('canvas');
      canvas.width = 16 * 5;
      canvas.height = 16;
      const ctx = canvas.getContext('2d')!;
      
      expect(() => {
        spriteGenerators.items(ctx, 16, 16);
      }).not.toThrow();
    });
    
    test('should generate UI sprites', () => {
      const canvas = document.createElement('canvas');
      canvas.width = 200;
      canvas.height = 50;
      const ctx = canvas.getContext('2d')!;
      
      expect(() => {
        spriteGenerators.ui(ctx, 200, 50);
      }).not.toThrow();
    });
  });
  
  describe('Theme-Specific Generation', () => {
    test('should generate cave theme tiles', () => {
      const canvas = document.createElement('canvas');
      canvas.width = 16 * 10;
      canvas.height = 16 * 2;
      const ctx = canvas.getContext('2d')!;
      
      expect(() => {
        spriteGenerators.themeTiles(ctx, DungeonTheme.CAVE, 16, 16);
      }).not.toThrow();
    });
    
    test('should generate temple theme tiles', () => {
      const canvas = document.createElement('canvas');
      canvas.width = 16 * 10;
      canvas.height = 16 * 2;
      const ctx = canvas.getContext('2d')!;
      
      expect(() => {
        spriteGenerators.themeTiles(ctx, DungeonTheme.TEMPLE, 16, 16);
      }).not.toThrow();
    });
    
    test('should generate fortress theme tiles', () => {
      const canvas = document.createElement('canvas');
      canvas.width = 16 * 10;
      canvas.height = 16 * 2;
      const ctx = canvas.getContext('2d')!;
      
      expect(() => {
        spriteGenerators.themeTiles(ctx, DungeonTheme.FORTRESS, 16, 16);
      }).not.toThrow();
    });
  });
  
  describe('Sprite Sheet Generation', () => {
    test('should generate sprite sheet synchronously', () => {
      const config: SpriteConfig = {
        key: 'test_sprite',
        frameWidth: 16,
        frameHeight: 16,
        frames: 4,
        generate: (ctx, frameWidth, frameHeight) => {
          ctx.fillStyle = '#ff0000';
          ctx.fillRect(0, 0, frameWidth * 4, frameHeight);
        }
      };
      
      generateSpriteSheetSync(mockScene as any, config);
      
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith(
        'test_sprite',
        expect.any(HTMLCanvasElement)
      );
    });
  });
  
  describe('Integration Tests', () => {
    test('should handle complete sprite generation flow', async () => {
      // This test verifies the complete flow without actual IndexedDB
      const canvas = document.createElement('canvas');
      canvas.width = 16;
      canvas.height = 16;
      const ctx = canvas.getContext('2d')!;
      
      // Generate a sprite
      spriteGenerators.tiles(ctx, 16, 16);
      
      // Create a data URL
      const dataUrl = canvas.toDataURL('image/png');
      expect(dataUrl).toContain('data:image/png');
      
      // Verify canvas has content
      const imageData = ctx.getImageData(0, 0, 16, 16);
      let hasContent = false;
      for (let i = 0; i < imageData.data.length; i += 4) {
        if (imageData.data[i] > 0 || imageData.data[i + 1] > 0 || imageData.data[i + 2] > 0) {
          hasContent = true;
          break;
        }
      }
      expect(hasContent).toBe(true);
    });
  });
});

describe('Performance Tests', () => {
  test('should generate sprites within reasonable time', () => {
    const iterations = 100;
    const start = performance.now();
    
    for (let i = 0; i < iterations; i++) {
      const canvas = document.createElement('canvas');
      canvas.width = 16 * 10;
      canvas.height = 16;
      const ctx = canvas.getContext('2d')!;
      spriteGenerators.tiles(ctx, 16, 16);
    }
    
    const end = performance.now();
    const avgTime = (end - start) / iterations;
    
    console.log(`Average sprite generation time: ${avgTime.toFixed(2)}ms`);
    expect(avgTime).toBeLessThan(10); // Should be under 10ms per sprite sheet
  });
});

describe('Memory Tests', () => {
  test('should not leak memory during repeated generation', () => {
    const initialMemory = (performance as any).memory?.usedJSHeapSize || 0;
    
    // Generate many sprites
    for (let i = 0; i < 50; i++) {
      const canvas = document.createElement('canvas');
      canvas.width = 16 * 10;
      canvas.height = 16;
      const ctx = canvas.getContext('2d')!;
      spriteGenerators.tiles(ctx, 16, 16);
      
      // Explicitly nullify references
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    
    // Force garbage collection if available
    if (global.gc) {
      global.gc();
    }
    
    const finalMemory = (performance as any).memory?.usedJSHeapSize || 0;
    const memoryIncrease = finalMemory - initialMemory;
    
    console.log(`Memory increase: ${memoryIncrease} bytes`);
    // Memory increase should be reasonable (less than 5MB)
    expect(memoryIncrease).toBeLessThan(5 * 1024 * 1024);
  });
});
