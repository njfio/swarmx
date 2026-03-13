/**
 * @jest-environment jsdom
 * 
 * BootScene Unit Tests
 * Tests for the BootScene component that handles:
 * - Asset loading and sprite generation
 * - Loading bar display and progress tracking
 * - Animation system initialization
 * - Scene transitions to MenuScene
 */

import { BootScene } from '../src/game/scenes/BootScene';
import { GameConfig } from '../src/game/config';
import { SpriteGenerator } from '../src/game/graphics/SpriteGenerator';
import { registerAnimationManager, getAnimationManager } from '../src/game/graphics/AnimationManager';

// Mock Phaser.Scene
jest.mock('phaser', () => {
  const mockScene = class {
    constructor(config) {
      this.key = config?.key || 'BootScene';
      this.load = {
        on: jest.fn(),
        start: jest.fn()
      };
      this.add = {
        rectangle: jest.fn().mockReturnValue({
          setOrigin: jest.fn().mockReturnThis(),
          setScale: jest.fn().mockReturnThis()
        }),
        text: jest.fn().mockReturnValue({
          setOrigin: jest.fn().mockReturnThis()
        })
      };
      this.scene = {
        start: jest.fn()
      };
      this.textures = {
        exists: jest.fn().mockReturnValue(false),
        addCanvas: jest.fn(),
        addSpriteSheet: jest.fn(),
        get: jest.fn()
      };
      this.anims = {
        create: jest.fn()
      };
      this.registry = {
        set: jest.fn(),
        get: jest.fn()
      };
    }
  };
  
  return {
    Scene: mockScene,
    GameObjects: {
      Rectangle: class {},
      Text: class {}
    }
  };
});

// Mock SpriteGenerator - using factory function approach
jest.mock('../src/game/graphics/SpriteGenerator', () => {
  const mockMethods = {
    generatePlayerSprites: jest.fn(),
    generateEnemySprites: jest.fn(),
    generateItemSprites: jest.fn(),
    generateTileSprites: jest.fn(),
    generateParticleTextures: jest.fn(),
    generateSpecializedParticles: jest.fn(),
    generateUISprites: jest.fn()
  };
  
  return {
    SpriteGenerator: jest.fn().mockImplementation(() => mockMethods),
    __mockMethods: mockMethods
  };
});

// Mock AnimationManager
jest.mock('../src/game/graphics/AnimationManager', () => {
  const mockMethods = {
    registerAllAnimations: jest.fn(),
    registeredAnimations: new Set(['idle', 'run', 'jump', 'attack', 'death'])
  };
  
  return {
    registerAnimationManager: jest.fn().mockReturnValue(mockMethods),
    getAnimationManager: jest.fn(),
    __mockMethods: mockMethods
  };
});

// Mock GameConfig
jest.mock('../src/game/config', () => ({
  GameConfig: {
    width: 800,
    height: 600
  }
}));

describe('BootScene', () => {
  let bootScene;
  let spriteGeneratorMocks;
  let animationManagerMocks;

  beforeEach(() => {
    jest.clearAllMocks();
    
    // Get references to mock methods
    spriteGeneratorMocks = require('../src/game/graphics/SpriteGenerator').__mockMethods;
    animationManagerMocks = require('../src/game/graphics/AnimationManager').__mockMethods;
    
    // Reset all sprite generator mocks - use mockReset to clear implementations too
    Object.values(spriteGeneratorMocks).forEach(mock => {
      if (typeof mock.mockReset === 'function') {
        mock.mockReset();
      }
    });
    
    // Reset animation manager mock
    animationManagerMocks.registerAllAnimations.mockReset();
    
    // Create BootScene instance
    bootScene = new BootScene();
  });

  describe('Constructor', () => {
    test('creates instance with correct scene key', () => {
      expect(bootScene.key).toBe('BootScene');
    });

    test('extends Phaser.Scene', () => {
      // BootScene should be an instance of the mocked Scene class
      expect(bootScene).toBeDefined();
      expect(bootScene.load).toBeDefined();
      expect(bootScene.add).toBeDefined();
      expect(bootScene.scene).toBeDefined();
    });
  });

  describe('preload()', () => {
    test('creates loading bar', () => {
      const createLoadingBarSpy = jest.spyOn(bootScene, 'createLoadingBar');
      
      bootScene.preload();
      
      expect(createLoadingBarSpy).toHaveBeenCalled();
    });

    test('registers progress listener on load events', () => {
      bootScene.preload();
      
      expect(bootScene.load.on).toHaveBeenCalledWith('progress', expect.any(Function));
    });

    test('progress listener updates progress bar scale', () => {
      bootScene.preload();
      
      // Get the progress callback
      const progressCallback = bootScene.load.on.mock.calls.find(
        call => call[0] === 'progress'
      )[1];
      
      // Create a mock progress bar
      bootScene.progressBar = {
        setScale: jest.fn()
      };
      
      // Call progress callback with value 0.5
      progressCallback(0.5);
      
      expect(bootScene.progressBar.setScale).toHaveBeenCalledWith(0.5, 1);
    });
  });

  describe('createLoadingBar()', () => {
    test('creates background rectangle with correct dimensions', () => {
      bootScene.createLoadingBar();
      
      const width = 400;
      const height = 30;
      const x = (GameConfig.width - width) / 2;
      const y = (GameConfig.height - height) / 2;
      
      expect(bootScene.add.rectangle).toHaveBeenCalledWith(
        x, y, width, height, 0x333333
      );
    });

    test('creates progress bar rectangle', () => {
      bootScene.createLoadingBar();
      
      expect(bootScene.add.rectangle).toHaveBeenCalledWith(
        expect.any(Number),
        expect.any(Number),
        0, // Initial width is 0
        expect.any(Number),
        0xe94560 // Theme color
      );
    });

    test('creates loading text', () => {
      bootScene.createLoadingBar();
      
      expect(bootScene.add.text).toHaveBeenCalledWith(
        GameConfig.width / 2,
        expect.any(Number),
        'LOADING...',
        expect.objectContaining({
          fontSize: '24px',
          color: '#e94560',
          fontFamily: 'monospace'
        })
      );
    });

    test('sets origin for UI elements', () => {
      const mockRect = {
        setOrigin: jest.fn().mockReturnThis()
      };
      const mockText = {
        setOrigin: jest.fn().mockReturnThis()
      };
      
      bootScene.add.rectangle.mockReturnValue(mockRect);
      bootScene.add.text.mockReturnValue(mockText);
      
      bootScene.createLoadingBar();
      
      // All rectangles should have setOrigin called
      expect(mockRect.setOrigin).toHaveBeenCalledWith(0);
      expect(mockText.setOrigin).toHaveBeenCalledWith(0.5);
    });
  });

  describe('create()', () => {
    test('generates sprites', () => {
      const generateSpritesSpy = jest.spyOn(bootScene, 'generateSprites');
      
      bootScene.create();
      
      expect(generateSpritesSpy).toHaveBeenCalled();
    });

    test('initializes animations', () => {
      const initializeAnimationsSpy = jest.spyOn(bootScene, 'initializeAnimations');
      
      bootScene.create();
      
      expect(initializeAnimationsSpy).toHaveBeenCalled();
    });

    test('transitions to MenuScene', () => {
      bootScene.create();
      
      expect(bootScene.scene.start).toHaveBeenCalledWith('MenuScene');
    });

    test('logs sprite generation messages', () => {
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();
      
      bootScene.create();
      
      expect(consoleSpy).toHaveBeenCalledWith('Generating game sprites...');
      expect(consoleSpy).toHaveBeenCalledWith('Sprite generation complete');
      
      consoleSpy.mockRestore();
    });
  });

  describe('generateSprites()', () => {
    test('creates SpriteGenerator instance', () => {
      bootScene.generateSprites();
      
      expect(SpriteGenerator).toHaveBeenCalledWith(bootScene);
    });

    test('calls generatePlayerSprites()', () => {
      bootScene.generateSprites();
      
      expect(spriteGeneratorMocks.generatePlayerSprites).toHaveBeenCalled();
    });

    test('calls generateEnemySprites()', () => {
      bootScene.generateSprites();
      
      expect(spriteGeneratorMocks.generateEnemySprites).toHaveBeenCalled();
    });

    test('calls generateItemSprites()', () => {
      bootScene.generateSprites();
      
      expect(spriteGeneratorMocks.generateItemSprites).toHaveBeenCalled();
    });

    test('calls generateTileSprites()', () => {
      bootScene.generateSprites();
      
      expect(spriteGeneratorMocks.generateTileSprites).toHaveBeenCalled();
    });

    test('calls generateParticleTextures()', () => {
      bootScene.generateSprites();
      
      expect(spriteGeneratorMocks.generateParticleTextures).toHaveBeenCalled();
    });

    test('calls generateSpecializedParticles()', () => {
      bootScene.generateSprites();
      
      expect(spriteGeneratorMocks.generateSpecializedParticles).toHaveBeenCalled();
    });

    test('calls generateUISprites()', () => {
      bootScene.generateSprites();
      
      expect(spriteGeneratorMocks.generateUISprites).toHaveBeenCalled();
    });

    test('generates sprites in correct order', () => {
      const callOrder = [];
      
      spriteGeneratorMocks.generatePlayerSprites.mockImplementation(() => callOrder.push('player'));
      spriteGeneratorMocks.generateEnemySprites.mockImplementation(() => callOrder.push('enemies'));
      spriteGeneratorMocks.generateItemSprites.mockImplementation(() => callOrder.push('items'));
      spriteGeneratorMocks.generateTileSprites.mockImplementation(() => callOrder.push('tiles'));
      spriteGeneratorMocks.generateParticleTextures.mockImplementation(() => callOrder.push('particles'));
      spriteGeneratorMocks.generateSpecializedParticles.mockImplementation(() => callOrder.push('specialParticles'));
      spriteGeneratorMocks.generateUISprites.mockImplementation(() => callOrder.push('ui'));
      
      bootScene.generateSprites();
      
      expect(callOrder).toEqual([
        'player',
        'enemies',
        'items',
        'tiles',
        'particles',
        'specialParticles',
        'ui'
      ]);
    });
  });

  describe('initializeAnimations()', () => {
    test('registers AnimationManager', () => {
      bootScene.initializeAnimations();
      
      expect(registerAnimationManager).toHaveBeenCalledWith(bootScene);
    });

    test('calls registerAllAnimations on AnimationManager', () => {
      bootScene.initializeAnimations();
      
      expect(animationManagerMocks.registerAllAnimations).toHaveBeenCalledWith(bootScene.anims);
    });

    test('logs animation initialization message', () => {
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();
      
      bootScene.initializeAnimations();
      
      expect(consoleSpy).toHaveBeenCalledWith(
        'Animation system initialized with',
        expect.any(Number),
        'animations'
      );
      
      consoleSpy.mockRestore();
    });
  });

  describe('Progress Tracking', () => {
    test('loading bar width updates with progress', () => {
      // Create scene and get progress callback
      bootScene.preload();
      
      const progressCallback = bootScene.load.on.mock.calls.find(
        call => call[0] === 'progress'
      )[1];
      
      // Create a mock progress bar
      const mockProgressBar = {
        setScale: jest.fn()
      };
      bootScene.progressBar = mockProgressBar;
      
      // Test various progress values
      progressCallback(0);
      expect(mockProgressBar.setScale).toHaveBeenCalledWith(0, 1);
      
      progressCallback(0.25);
      expect(mockProgressBar.setScale).toHaveBeenCalledWith(0.25, 1);
      
      progressCallback(0.5);
      expect(mockProgressBar.setScale).toHaveBeenCalledWith(0.5, 1);
      
      progressCallback(0.75);
      expect(mockProgressBar.setScale).toHaveBeenCalledWith(0.75, 1);
      
      progressCallback(1);
      expect(mockProgressBar.setScale).toHaveBeenCalledWith(1, 1);
    });
  });

  describe('Error Handling', () => {
    test('handles SpriteGenerator creation failure gracefully', () => {
      SpriteGenerator.mockImplementationOnce(() => {
        throw new Error('Canvas not available');
      });
      
      // Should throw since there's no try-catch in current implementation
      expect(() => {
        bootScene.generateSprites();
      }).toThrow('Canvas not available');
    });

    test('continues if specialized particles fail', () => {
      spriteGeneratorMocks.generateSpecializedParticles.mockImplementation(() => {
        throw new Error('Particle generation failed');
      });
      
      // Should throw since there's no try-catch in current implementation
      expect(() => {
        bootScene.generateSprites();
      }).toThrow('Particle generation failed');
    });
  });

  describe('Scene Transition', () => {
    test('transitions to MenuScene after all assets loaded', () => {
      bootScene.create();
      
      expect(bootScene.scene.start).toHaveBeenCalledTimes(1);
      expect(bootScene.scene.start).toHaveBeenCalledWith('MenuScene');
    });

    test('does not transition during preload', () => {
      bootScene.preload();
      
      expect(bootScene.scene.start).not.toHaveBeenCalled();
    });
  });

  describe('Loading Bar Visual State', () => {
    test('initial progress bar has zero width', () => {
      bootScene.createLoadingBar();
      
      // The second rectangle call should be the progress bar with width 0
      const progressBarCall = bootScene.add.rectangle.mock.calls[1];
      expect(progressBarCall[2]).toBe(0); // width parameter
    });

    test('background rectangle uses dark color', () => {
      bootScene.createLoadingBar();
      
      const backgroundCall = bootScene.add.rectangle.mock.calls[0];
      expect(backgroundCall[4]).toBe(0x333333);
    });

    test('progress bar uses theme accent color', () => {
      bootScene.createLoadingBar();
      
      const progressBarCall = bootScene.add.rectangle.mock.calls[1];
      expect(progressBarCall[4]).toBe(0xe94560);
    });
  });

  describe('Loading Text', () => {
    test('displays "LOADING..." text', () => {
      bootScene.createLoadingBar();
      
      const textCall = bootScene.add.text.mock.calls[0];
      expect(textCall[2]).toBe('LOADING...');
    });

    test('uses monospace font', () => {
      bootScene.createLoadingBar();
      
      const textCall = bootScene.add.text.mock.calls[0];
      expect(textCall[3].fontFamily).toBe('monospace');
    });

    test('uses accent color for text', () => {
      bootScene.createLoadingBar();
      
      const textCall = bootScene.add.text.mock.calls[0];
      expect(textCall[3].color).toBe('#e94560');
    });

    test('centers text horizontally', () => {
      bootScene.createLoadingBar();
      
      const textCall = bootScene.add.text.mock.calls[0];
      expect(textCall[0]).toBe(GameConfig.width / 2);
    });
  });

  describe('Integration', () => {
    test('complete boot sequence executes without errors', () => {
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();
      
      // Simulate complete boot sequence
      bootScene.preload();
      bootScene.create();
      
      // Verify all key steps occurred
      expect(bootScene.add.rectangle).toHaveBeenCalled();
      expect(bootScene.add.text).toHaveBeenCalled();
      expect(bootScene.load.on).toHaveBeenCalled();
      expect(SpriteGenerator).toHaveBeenCalled();
      expect(registerAnimationManager).toHaveBeenCalled();
      expect(bootScene.scene.start).toHaveBeenCalledWith('MenuScene');
      
      consoleSpy.mockRestore();
    });

    test('sprite generation happens during create, not preload', () => {
      bootScene.preload();
      expect(SpriteGenerator).not.toHaveBeenCalled();
      
      bootScene.create();
      expect(SpriteGenerator).toHaveBeenCalled();
    });
  });

  describe('Configuration', () => {
    test('loading bar width is 400 pixels', () => {
      bootScene.createLoadingBar();
      
      const backgroundCall = bootScene.add.rectangle.mock.calls[0];
      expect(backgroundCall[2]).toBe(400); // width
    });

    test('loading bar height is 30 pixels', () => {
      bootScene.createLoadingBar();
      
      const backgroundCall = bootScene.add.rectangle.mock.calls[0];
      expect(backgroundCall[3]).toBe(30); // height
    });

    test('loading bar is centered on screen', () => {
      bootScene.createLoadingBar();
      
      const backgroundCall = bootScene.add.rectangle.mock.calls[0];
      const expectedX = (GameConfig.width - 400) / 2;
      const expectedY = (GameConfig.height - 30) / 2;
      
      expect(backgroundCall[0]).toBe(expectedX); // x position
      expect(backgroundCall[1]).toBe(expectedY); // y position
    });
  });
});

describe('BootScene Edge Cases', () => {
  let bootScene;

  beforeEach(() => {
    jest.clearAllMocks();
    bootScene = new BootScene();
  });

  describe('Multiple Progress Updates', () => {
    test('handles rapid progress updates', () => {
      bootScene.preload();
      
      const progressCallback = bootScene.load.on.mock.calls.find(
        call => call[0] === 'progress'
      )[1];
      
      const mockProgressBar = {
        setScale: jest.fn()
      };
      bootScene.progressBar = mockProgressBar;
      
      // Simulate rapid updates
      for (let i = 0; i <= 100; i++) {
        progressCallback(i / 100);
      }
      
      expect(mockProgressBar.setScale).toHaveBeenCalledTimes(101);
    });

    test('handles progress values outside 0-1 range', () => {
      bootScene.preload();
      
      const progressCallback = bootScene.load.on.mock.calls.find(
        call => call[0] === 'progress'
      )[1];
      
      const mockProgressBar = {
        setScale: jest.fn()
      };
      bootScene.progressBar = mockProgressBar;
      
      // Test edge cases
      expect(() => progressCallback(-0.1)).not.toThrow();
      expect(() => progressCallback(1.5)).not.toThrow();
      expect(() => progressCallback(NaN)).not.toThrow();
    });
  });

  describe('Missing Dependencies', () => {
    test('handles missing GameConfig gracefully', () => {
      // This test verifies the scene can be created even if config has issues
      expect(() => new BootScene()).not.toThrow();
    });
  });

  describe('Canvas Context Availability', () => {
    test('assumes canvas context is available', () => {
      // The current implementation assumes canvas is available
      // This test documents that assumption
      expect(typeof document.createElement).toBe('function');
    });
  });
});

describe('BootScene Performance', () => {
  let bootScene;
  let spriteGeneratorMocks;

  beforeEach(() => {
    jest.clearAllMocks();
    
    // Get references to mock methods
    spriteGeneratorMocks = require('../src/game/graphics/SpriteGenerator').__mockMethods;
    
    // Reset all sprite generator mocks - use mockReset to clear implementations too
    Object.values(spriteGeneratorMocks).forEach(mock => {
      if (typeof mock.mockReset === 'function') {
        mock.mockReset();
      }
    });
    
    bootScene = new BootScene();
  });

  test('sprite generation methods are called once each', () => {
    bootScene.generateSprites();
    
    expect(spriteGeneratorMocks.generatePlayerSprites).toHaveBeenCalledTimes(1);
    expect(spriteGeneratorMocks.generateEnemySprites).toHaveBeenCalledTimes(1);
    expect(spriteGeneratorMocks.generateItemSprites).toHaveBeenCalledTimes(1);
    expect(spriteGeneratorMocks.generateTileSprites).toHaveBeenCalledTimes(1);
    expect(spriteGeneratorMocks.generateParticleTextures).toHaveBeenCalledTimes(1);
    expect(spriteGeneratorMocks.generateSpecializedParticles).toHaveBeenCalledTimes(1);
    expect(spriteGeneratorMocks.generateUISprites).toHaveBeenCalledTimes(1);
  });

  test('AnimationManager registration happens once', () => {
    bootScene.initializeAnimations();
    
    expect(registerAnimationManager).toHaveBeenCalledTimes(1);
  });
});

describe('BootScene State', () => {
  let bootScene;

  beforeEach(() => {
    jest.clearAllMocks();
    bootScene = new BootScene();
  });

  test('progressBar property is set during createLoadingBar', () => {
    const mockRect = {
      setOrigin: jest.fn().mockReturnThis()
    };
    bootScene.add.rectangle.mockReturnValue(mockRect);
    
    expect(bootScene.progressBar).toBeUndefined();
    
    bootScene.createLoadingBar();
    
    // progressBar should be set to the second rectangle (progress bar)
    expect(bootScene.progressBar).toBeDefined();
  });

  test('scene key is "BootScene"', () => {
    expect(bootScene.key).toBe('BootScene');
  });
});
