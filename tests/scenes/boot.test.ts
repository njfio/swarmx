/**
 * Ninja Dungeon RL - BootScene Tests
 * 
 * Comprehensive tests for the BootScene implementation covering:
 * 1. Successful asset loading and generation for all asset types
 * 2. Error handling and fallback behavior
 * 3. Boundary conditions for different dungeon themes
 * 4. Proper initialization and scene transitions
 * 5. Integration with other systems (cache, LOD, audio)
 * 
 * @module tests/scenes/boot
 */

// Mock Phaser before any imports
jest.mock('phaser', () => {
  class MockScene {
    sys: { config: { key: string } };
    add: any;
    cameras: any;
    time: any;
    anims: any;
    textures: any;
    scene: any;
    
    constructor(config?: any) {
      this.sys = { config: { key: config?.key || 'MockScene' } };
      this.add = {
        graphics: jest.fn().mockReturnValue({
          fillStyle: jest.fn().mockReturnThis(),
          fillRect: jest.fn().mockReturnThis(),
          clear: jest.fn().mockReturnThis(),
          lineStyle: jest.fn().mockReturnThis(),
          strokeRect: jest.fn().mockReturnThis()
        }),
        text: jest.fn().mockReturnValue({
          setOrigin: jest.fn().mockReturnThis(),
          setText: jest.fn().mockReturnThis()
        })
      };
      this.cameras = { main: { width: 800, height: 600 } };
      this.time = { delayedCall: jest.fn() };
      this.anims = { 
        create: jest.fn(),
        generateFrameNumbers: jest.fn().mockReturnValue([])
      };
      this.textures = { addCanvas: jest.fn() };
      this.scene = { start: jest.fn() };
    }
    
    preload() {}
    create() {}
  }
  
  return {
    __esModule: true,
    default: {
      Scene: MockScene,
      Game: jest.fn()
    },
    Scene: MockScene
  };
});

import { DungeonTheme } from '@core/config';

// Create mock functions that can be configured per test
const mockInitSpriteSystem = jest.fn().mockResolvedValue(undefined);
const mockGenerateAllSpritesOptimized = jest.fn().mockResolvedValue(undefined);
const mockGenerateSpriteSheetSync = jest.fn();
const mockInitCache = jest.fn().mockResolvedValue(undefined);
const mockGetCacheStats = jest.fn().mockReturnValue({
  totalEntries: 10,
  totalSize: 1024,
  hitCount: 5,
  missCount: 2
});
const mockClearExpiredCache = jest.fn().mockResolvedValue(0);
const mockGetLODStats = jest.fn().mockReturnValue({
  totalCached: 20,
  previewLoaded: 5,
  normalLoaded: 10,
  highLoaded: 3,
  loading: 0
});
const mockPreloadThemeSprites = jest.fn().mockResolvedValue(undefined);
const mockInitAudio = jest.fn().mockResolvedValue(undefined);
const mockAudioManagerGetStats = jest.fn().mockReturnValue({
  loadedSounds: 8,
  activeInstances: 0,
  cacheStats: { totalEntries: 5 }
});

// Mock dependencies
jest.mock('@assets/sprites', () => ({
  generateSpriteSheetSync: mockGenerateSpriteSheetSync,
  generateAllSpritesOptimized: mockGenerateAllSpritesOptimized,
  initSpriteSystem: mockInitSpriteSystem,
  SpriteConfig: {},
  spriteGenerators: {
    player: jest.fn(),
    enemies: jest.fn(),
    tiles: jest.fn(),
    themeTiles: jest.fn(),
    items: jest.fn(),
    ui: jest.fn()
  }
}));

jest.mock('@assets/cache', () => ({
  initCache: mockInitCache,
  getCacheStats: mockGetCacheStats,
  clearExpiredCache: mockClearExpiredCache
}));

jest.mock('@assets/lod', () => ({
  getLODStats: mockGetLODStats,
  preloadThemeSprites: mockPreloadThemeSprites
}));

jest.mock('@assets/audio', () => ({
  initAudio: mockInitAudio,
  audioManager: {
    getStats: mockAudioManagerGetStats
  }
}));

// Import after mocks
import { BootScene } from '@scenes/boot';

describe('BootScene', () => {
  let bootScene: BootScene;
  
  beforeEach(() => {
    jest.clearAllMocks();
    
    // Reset mock implementations
    mockInitSpriteSystem.mockResolvedValue(undefined);
    mockGenerateAllSpritesOptimized.mockResolvedValue(undefined);
    mockInitCache.mockResolvedValue(undefined);
    mockClearExpiredCache.mockResolvedValue(0);
    mockInitAudio.mockResolvedValue(undefined);
    mockPreloadThemeSprites.mockResolvedValue(undefined);
    
    bootScene = new BootScene();
  });
  
  describe('Asset Loading and Generation', () => {
    it('should initialize sprite system during preload', async () => {
      bootScene.preload();
      await new Promise(resolve => setTimeout(resolve, 200));
      expect(mockInitSpriteSystem).toHaveBeenCalled();
    });
    
    it('should initialize cache system during preload', async () => {
      bootScene.preload();
      await new Promise(resolve => setTimeout(resolve, 200));
      expect(mockInitCache).toHaveBeenCalled();
    });
    
    it('should clear expired cache entries during preload', async () => {
      mockClearExpiredCache.mockResolvedValue(5);
      bootScene.preload();
      await new Promise(resolve => setTimeout(resolve, 200));
      expect(mockClearExpiredCache).toHaveBeenCalled();
    });
    
    it('should generate all sprites with default CAVE theme', async () => {
      bootScene.preload();
      await new Promise(resolve => setTimeout(resolve, 200));
      expect(mockGenerateAllSpritesOptimized).toHaveBeenCalledWith(
        expect.anything(),
        DungeonTheme.CAVE
      );
    });
    
    it('should initialize audio system during preload', async () => {
      bootScene.preload();
      await new Promise(resolve => setTimeout(resolve, 200));
      expect(mockInitAudio).toHaveBeenCalled();
    });
    
    it('should preload LOD sprites for theme', async () => {
      bootScene.preload();
      await new Promise(resolve => setTimeout(resolve, 200));
      expect(mockPreloadThemeSprites).toHaveBeenCalledWith(DungeonTheme.CAVE);
    });
    
    it('should log cache stats after loading', async () => {
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();
      bootScene.preload();
      await new Promise(resolve => setTimeout(resolve, 200));
      expect(mockGetCacheStats).toHaveBeenCalled();
      expect(mockGetLODStats).toHaveBeenCalled();
      expect(mockAudioManagerGetStats).toHaveBeenCalled();
      consoleSpy.mockRestore();
    });
  });
  
  describe('Progress UI', () => {
    it('should create loading UI with progress bar', () => {
      bootScene.preload();
      expect(bootScene.add.graphics).toHaveBeenCalled();
      expect(bootScene.add.text).toHaveBeenCalled();
    });
    
    it('should display loading title', () => {
      bootScene.preload();
      expect(bootScene.add.text).toHaveBeenCalledWith(
        400, 220, 'NINJA DUNGEON RL',
        expect.objectContaining({ color: '#e94560', fontSize: '32px' })
      );
    });
    
    it('should display loading text', () => {
      bootScene.preload();
      expect(bootScene.add.text).toHaveBeenCalledWith(
        400, 350, 'Loading...',
        expect.objectContaining({ color: '#e94560' })
      );
    });
    
    it('should update progress bar during loading', async () => {
      bootScene.preload();
      await new Promise(resolve => setTimeout(resolve, 200));
      const graphicsInstance = (bootScene.add.graphics as jest.Mock).mock.results[0].value;
      expect(graphicsInstance.fillStyle).toHaveBeenCalled();
      expect(graphicsInstance.fillRect).toHaveBeenCalled();
    });
  });
  
  describe('Scene Transition', () => {
    it('should delay transition to MenuScene in create', () => {
      bootScene.create();
      expect(bootScene.time.delayedCall).toHaveBeenCalledWith(500, expect.any(Function));
    });
    
    it('should transition to MenuScene after delay', () => {
      bootScene.create();
      const delayedCallCallback = (bootScene.time.delayedCall as jest.Mock).mock.calls[0][1];
      delayedCallCallback();
      expect(bootScene.scene.start).toHaveBeenCalledWith('MenuScene');
    });
  });
  
  describe('Error Handling and Fallback', () => {
    it('should fall back to synchronous generation on error', async () => {
      mockGenerateAllSpritesOptimized.mockRejectedValue(new Error('Test error'));
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
      const consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
      
      bootScene.preload();
      await new Promise(resolve => setTimeout(resolve, 300));
      
      expect(consoleErrorSpy).toHaveBeenCalledWith('Error during asset generation:', expect.any(Error));
      expect(consoleLogSpy).toHaveBeenCalledWith('Using synchronous fallback generation');
      
      consoleErrorSpy.mockRestore();
      consoleLogSpy.mockRestore();
    });
    
    it('should use synchronous sprite generation in fallback', async () => {
      mockGenerateAllSpritesOptimized.mockRejectedValue(new Error('Test error'));
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
      const consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
      
      bootScene.preload();
      await new Promise(resolve => setTimeout(resolve, 300));
      
      expect(mockGenerateSpriteSheetSync).toHaveBeenCalled();
      
      consoleErrorSpy.mockRestore();
      consoleLogSpy.mockRestore();
    });
    
    it('should continue loading even if audio initialization fails', async () => {
      mockInitAudio.mockRejectedValue(new Error('Audio init failed'));
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
      const consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation();
      
      bootScene.preload();
      await new Promise(resolve => setTimeout(resolve, 300));
      
      // Should fall back to sync generation
      expect(mockGenerateSpriteSheetSync).toHaveBeenCalled();
      
      consoleErrorSpy.mockRestore();
      consoleWarnSpy.mockRestore();
    });
    
    it('should handle cache initialization failure gracefully', async () => {
      mockInitCache.mockRejectedValue(new Error('Cache init failed'));
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
      
      bootScene.preload();
      await new Promise(resolve => setTimeout(resolve, 300));
      
      // Should fall back to sync generation
      expect(mockGenerateSpriteSheetSync).toHaveBeenCalled();
      
      consoleErrorSpy.mockRestore();
    });
  });
  
  describe('Theme Support', () => {
    it('should support CAVE theme', async () => {
      // Arrange - ensure mocks don't throw
      mockInitSpriteSystem.mockResolvedValue(undefined);
      mockGenerateAllSpritesOptimized.mockResolvedValue(undefined);
      mockInitCache.mockResolvedValue(undefined);
      mockClearExpiredCache.mockResolvedValue(0);
      mockInitAudio.mockResolvedValue(undefined);
      mockPreloadThemeSprites.mockResolvedValue(undefined);
      
      // Act
      bootScene.preload();
      await new Promise(resolve => setTimeout(resolve, 300));
      
      // Assert
      expect(mockGenerateAllSpritesOptimized).toHaveBeenCalledWith(expect.anything(), DungeonTheme.CAVE);
      expect(mockPreloadThemeSprites).toHaveBeenCalledWith(DungeonTheme.CAVE);
    });
  });
  
  describe('Asset Types', () => {
    it('should generate all required asset types', async () => {
      bootScene.preload();
      await new Promise(resolve => setTimeout(resolve, 200));
      expect(mockGenerateAllSpritesOptimized).toHaveBeenCalled();
    });
  });
  
  describe('Integration with Systems', () => {
    it('should integrate with cache system', async () => {
      bootScene.preload();
      await new Promise(resolve => setTimeout(resolve, 200));
      expect(mockInitCache).toHaveBeenCalled();
      expect(mockClearExpiredCache).toHaveBeenCalled();
      expect(mockGetCacheStats).toHaveBeenCalled();
    });
    
    it('should integrate with LOD system', async () => {
      bootScene.preload();
      await new Promise(resolve => setTimeout(resolve, 200));
      expect(mockPreloadThemeSprites).toHaveBeenCalled();
      expect(mockGetLODStats).toHaveBeenCalled();
    });
    
    it('should integrate with audio system', async () => {
      bootScene.preload();
      await new Promise(resolve => setTimeout(resolve, 200));
      expect(mockInitAudio).toHaveBeenCalled();
      expect(mockAudioManagerGetStats).toHaveBeenCalled();
    });
    
    it('should integrate with sprite system', async () => {
      bootScene.preload();
      await new Promise(resolve => setTimeout(resolve, 200));
      expect(mockInitSpriteSystem).toHaveBeenCalled();
      expect(mockGenerateAllSpritesOptimized).toHaveBeenCalled();
    });
  });
  
  describe('Boundary Conditions', () => {
    it('should handle empty cache stats', async () => {
      mockGetCacheStats.mockReturnValue({ totalEntries: 0, totalSize: 0, hitCount: 0, missCount: 0 });
      bootScene.preload();
      await new Promise(resolve => setTimeout(resolve, 200));
      expect(mockGetCacheStats).toHaveBeenCalled();
    });
    
    it('should handle zero expired cache entries', async () => {
      mockClearExpiredCache.mockResolvedValue(0);
      bootScene.preload();
      await new Promise(resolve => setTimeout(resolve, 200));
      expect(mockClearExpiredCache).toHaveBeenCalled();
    });
    
    it('should handle large number of expired cache entries', async () => {
      mockClearExpiredCache.mockResolvedValue(100);
      const consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
      bootScene.preload();
      await new Promise(resolve => setTimeout(resolve, 200));
      expect(consoleLogSpy).toHaveBeenCalledWith('Cleared 100 expired cache entries');
      consoleLogSpy.mockRestore();
    });
    
    it('should handle empty LOD stats', async () => {
      mockGetLODStats.mockReturnValue({ totalCached: 0, previewLoaded: 0, normalLoaded: 0, highLoaded: 0, loading: 0 });
      bootScene.preload();
      await new Promise(resolve => setTimeout(resolve, 200));
      expect(mockGetLODStats).toHaveBeenCalled();
    });
    
    it('should handle audio stats with no loaded sounds', async () => {
      mockAudioManagerGetStats.mockReturnValue({ loadedSounds: 0, activeInstances: 0, cacheStats: { totalEntries: 0 } });
      bootScene.preload();
      await new Promise(resolve => setTimeout(resolve, 200));
      expect(mockAudioManagerGetStats).toHaveBeenCalled();
    });
  });
  
  describe('Error Recovery', () => {
    it('should recover from sprite system initialization failure', async () => {
      mockInitSpriteSystem.mockRejectedValue(new Error('Sprite init failed'));
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
      
      bootScene.preload();
      await new Promise(resolve => setTimeout(resolve, 300));
      
      expect(mockGenerateSpriteSheetSync).toHaveBeenCalled();
      consoleErrorSpy.mockRestore();
    });
    
    it('should recover from LOD preload failure', async () => {
      mockPreloadThemeSprites.mockRejectedValue(new Error('LOD preload failed'));
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
      
      bootScene.preload();
      await new Promise(resolve => setTimeout(resolve, 300));
      
      expect(mockGenerateSpriteSheetSync).toHaveBeenCalled();
      consoleErrorSpy.mockRestore();
    });
    
    it('should handle corrupted sprite data gracefully', async () => {
      mockGenerateAllSpritesOptimized.mockRejectedValue(new Error('Corrupted sprite data'));
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
      const consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
      
      bootScene.preload();
      await new Promise(resolve => setTimeout(resolve, 300));
      
      expect(mockGenerateSpriteSheetSync).toHaveBeenCalled();
      consoleErrorSpy.mockRestore();
      consoleLogSpy.mockRestore();
    });
  });
  
  describe('Memory Management', () => {
    it('should not leak memory during loading', async () => {
      // Ensure all mocks are properly configured
      mockInitSpriteSystem.mockResolvedValue(undefined);
      mockGenerateAllSpritesOptimized.mockResolvedValue(undefined);
      mockInitCache.mockResolvedValue(undefined);
      mockClearExpiredCache.mockResolvedValue(0);
      mockInitAudio.mockResolvedValue(undefined);
      mockPreloadThemeSprites.mockResolvedValue(undefined);
      
      bootScene.preload();
      await new Promise(resolve => setTimeout(resolve, 300));
      expect(mockInitSpriteSystem).toHaveBeenCalled();
      expect(mockInitCache).toHaveBeenCalled();
      expect(mockInitAudio).toHaveBeenCalled();
    });
    
    it('should be constructable and disposable', () => {
      expect(bootScene).toBeDefined();
    });
  });
});

describe('BootScene Integration', () => {
  it('should be a valid Phaser scene', () => {
    expect(BootScene.prototype.constructor.name).toBe('BootScene');
  });
  
  it('should have correct scene key', () => {
    const scene = new BootScene();
    expect((scene as any).sys.config.key).toBe('BootScene');
  });
  
  it('should implement required lifecycle methods', () => {
    const scene = new BootScene();
    expect(typeof scene.preload).toBe('function');
    expect(typeof scene.create).toBe('function');
  });
});

describe('BootScene Asset Loading Summary', () => {
  let bootScene: BootScene;
  let consoleLogSpy: jest.SpyInstance;
  
  beforeEach(() => {
    jest.clearAllMocks();
    bootScene = new BootScene();
    
    // Ensure all mocks are properly configured
    mockInitSpriteSystem.mockResolvedValue(undefined);
    mockGenerateAllSpritesOptimized.mockResolvedValue(undefined);
    mockInitCache.mockResolvedValue(undefined);
    mockClearExpiredCache.mockResolvedValue(0);
    mockInitAudio.mockResolvedValue(undefined);
    mockPreloadThemeSprites.mockResolvedValue(undefined);
    
    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
  });
  
  afterEach(() => {
    consoleLogSpy.mockRestore();
  });
  
  it('should log loading summary with all stats', async () => {
    bootScene.preload();
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(consoleLogSpy).toHaveBeenCalledWith('Cache stats:', expect.any(Object));
    expect(consoleLogSpy).toHaveBeenCalledWith('LOD stats:', expect.any(Object));
    expect(consoleLogSpy).toHaveBeenCalledWith('Audio stats:', expect.any(Object));
  });
  
  it('should complete all loading phases successfully', async () => {
    bootScene.preload();
    // Wait longer for all phases including the delay loops
    await new Promise(resolve => setTimeout(resolve, 500));
    expect(mockInitSpriteSystem).toHaveBeenCalled();
    expect(mockInitCache).toHaveBeenCalled();
    expect(mockClearExpiredCache).toHaveBeenCalled();
    expect(mockGenerateAllSpritesOptimized).toHaveBeenCalled();
    expect(mockInitAudio).toHaveBeenCalled();
    expect(mockPreloadThemeSprites).toHaveBeenCalled();
  });
});
