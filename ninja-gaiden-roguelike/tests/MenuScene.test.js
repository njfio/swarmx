/**
 * @jest-environment jsdom
 * 
 * MenuScene Unit Tests
 * Tests for the MenuScene component that handles:
 * - Main menu display with title and branding
 * - Mode selection (Manual, AI Play, AI Train)
 * - Control information display
 * - Scene transitions
 * - Visual effects and animations
 * - AI model status checking
 */

import { MenuScene } from '../src/game/scenes/MenuScene';
import { GameConfig } from '../src/game/config';

// Mock Phaser.Scene
jest.mock('phaser', () => {
  // Create unique mock for each text object
  let textCallCount = 0;
  
  const createMockText = () => ({
    setOrigin: jest.fn().mockReturnThis(),
    setStyle: jest.fn().mockReturnThis(),
    setScale: jest.fn().mockReturnThis(),
    setInteractive: jest.fn().mockReturnThis(),
    on: jest.fn().mockReturnThis(),
    destroy: jest.fn()
  });

  const mockParticles = {
    stop: jest.fn(),
    destroy: jest.fn()
  };

  const mockScene = class {
    constructor(config) {
      this.key = config?.key || 'MenuScene';
      this.textMocks = []; // Store unique mocks for each text
      this._eventCallbacks = {}; // Store event callbacks
      this.add = {
        text: jest.fn().mockImplementation(() => {
          const mock = createMockText();
          this.textMocks.push(mock);
          return mock;
        }),
        rectangle: jest.fn().mockReturnValue({
          setOrigin: jest.fn().mockReturnThis()
        }),
        particles: jest.fn().mockReturnValue(mockParticles)
      };
      this.scene = {
        start: jest.fn()
      };
      this.cameras = {
        main: {
          setBackgroundColor: jest.fn()
        }
      };
      this.events = {
        once: jest.fn((event, callback) => {
          // Store callback for testing
          this._eventCallbacks[event] = callback;
        })
      };
      this.backgroundParticles = null;
    }
  };

  return {
    Scene: mockScene,
    GameObjects: {
      Text: class {},
      Rectangle: class {}
    }
  };
});

// Mock GameConfig
jest.mock('../src/game/config', () => ({
  GameConfig: {
    width: 800,
    height: 600,
    backgroundColor: '#0f0f23',
    modes: {
      MANUAL: 'manual',
      AI_PLAY: 'ai_play',
      AI_TRAIN: 'ai_train'
    }
  }
}));

describe('MenuScene', () => {
  let menuScene;

  beforeEach(() => {
    // Clear all mocks
    jest.clearAllMocks();

    // Mock localStorage
    const localStorageMock = {
      getItem: jest.fn(),
      setItem: jest.fn(),
      removeItem: jest.fn()
    };
    Object.defineProperty(window, 'localStorage', { value: localStorageMock });

    // Create scene instance
    menuScene = new MenuScene();
  });

  afterEach(() => {
    if (menuScene) {
      menuScene.onShutdown?.();
      menuScene.onDestroy?.();
    }
  });

  describe('Constructor', () => {
    test('should initialize with correct key', () => {
      expect(menuScene.key).toBe('MenuScene');
    });

    test('should set default selected mode to MANUAL', () => {
      expect(menuScene.selectedMode).toBe(GameConfig.modes.MANUAL);
    });

    test('should register shutdown and destroy handlers', () => {
      // The events.once is called in the constructor
      // Verify it was called with the correct events
      const onceCalls = menuScene.events.once.mock.calls;
      
      // Check for shutdown event
      const shutdownCall = onceCalls.find(call => call[0] === 'shutdown');
      expect(shutdownCall).toBeDefined();
      expect(shutdownCall[0]).toBe('shutdown');
      expect(typeof shutdownCall[1]).toBe('function');
      
      // Check for destroy event
      const destroyCall = onceCalls.find(call => call[0] === 'destroy');
      expect(destroyCall).toBeDefined();
      expect(destroyCall[0]).toBe('destroy');
      expect(typeof destroyCall[1]).toBe('function');
    });
  });

  describe('create()', () => {
    beforeEach(() => {
      menuScene.create();
    });

    test('should set background color', () => {
      expect(menuScene.cameras.main.setBackgroundColor).toHaveBeenCalledWith(GameConfig.backgroundColor);
    });

    test('should create title text', () => {
      expect(menuScene.add.text).toHaveBeenCalledWith(
        GameConfig.width / 2,
        80,
        'NINJA GAIDEN',
        expect.objectContaining({
          fontSize: '56px',
          fontFamily: 'monospace',
          color: '#e94560'
        })
      );
    });

    test('should create subtitle text', () => {
      expect(menuScene.add.text).toHaveBeenCalledWith(
        GameConfig.width / 2,
        130,
        'ROGUELIKE',
        expect.objectContaining({
          fontSize: '32px',
          color: '#4ecdc4'
        })
      );
    });

    test('should create edition text', () => {
      expect(menuScene.add.text).toHaveBeenCalledWith(
        GameConfig.width / 2,
        180,
        'AI Edition',
        expect.objectContaining({
          fontSize: '20px',
          color: '#ffd93d'
        })
      );
    });

    test('should create menu buttons', () => {
      // Check for button creation calls
      const buttonTexts = menuScene.add.text.mock.calls.map(call => call[2]);
      expect(buttonTexts).toContain('PLAY (Manual)');
      expect(buttonTexts).toContain('AI PLAY');
      expect(buttonTexts).toContain('AI TRAIN');
    });

    test('should create controls section header', () => {
      const calls = menuScene.add.text.mock.calls;
      const controlsHeader = calls.find(call => call[2] === 'CONTROLS');
      expect(controlsHeader).toBeDefined();
    });

    test('should create control descriptions', () => {
      const calls = menuScene.add.text.mock.calls;
      const controlTexts = calls.map(call => call[2]);
      
      expect(controlTexts).toContain('Arrow Keys / WASD - Move');
      expect(controlTexts).toContain('Space - Jump (Double Jump available)');
      expect(controlTexts).toContain('X - Attack');
      expect(controlTexts).toContain('Z - Special Ability');
      expect(controlTexts).toContain('M - Toggle AI Mode');
      expect(controlTexts).toContain('P - Pause');
      expect(controlTexts).toContain('R - Reset (when dead)');
    });

    test('should create version text', () => {
      const calls = menuScene.add.text.mock.calls;
      const versionText = calls.find(call => call[2] === 'v1.0.0');
      expect(versionText).toBeDefined();
    });

    test('should create background particle effect', () => {
      expect(menuScene.add.particles).toHaveBeenCalled();
    });
  });

  describe('Button Creation', () => {
    test('should set button as interactive', () => {
      menuScene.create();
      
      // Check that buttons were created with setInteractive
      const playButtonIndex = menuScene.add.text.mock.calls.findIndex(call => call[2] === 'PLAY (Manual)');
      const textMock = menuScene.textMocks[playButtonIndex];
      expect(textMock.setInteractive).toHaveBeenCalledWith({ useHandCursor: true });
    });

    test('should register pointer events on buttons', () => {
      menuScene.create();
      
      const playButtonIndex = menuScene.add.text.mock.calls.findIndex(call => call[2] === 'PLAY (Manual)');
      const textMock = menuScene.textMocks[playButtonIndex];
      expect(textMock.on).toHaveBeenCalledWith('pointerover', expect.any(Function));
      expect(textMock.on).toHaveBeenCalledWith('pointerout', expect.any(Function));
      expect(textMock.on).toHaveBeenCalledWith('pointerdown', expect.any(Function));
    });
  });

  describe('Scene Transitions', () => {
    test('should start GameScene with MANUAL mode when PLAY button clicked', () => {
      menuScene.create();
      
      // Find the PLAY button text mock by its call index
      const createButtonCalls = menuScene.add.text.mock.calls;
      const playButtonIndex = createButtonCalls.findIndex(call => call[2] === 'PLAY (Manual)');
      
      // Get the specific text mock for this button
      const textMock = menuScene.textMocks[playButtonIndex];
      expect(textMock).toBeDefined();
      
      // Get the pointerdown handler
      const onCalls = textMock.on.mock.calls;
      const pointerdownCall = onCalls.find(call => call[0] === 'pointerdown');
      expect(pointerdownCall).toBeDefined();
      
      const pointerdownHandler = pointerdownCall[1];
      pointerdownHandler();
      
      expect(menuScene.scene.start).toHaveBeenCalledWith('GameScene', { mode: GameConfig.modes.MANUAL });
    });

    test('should start GameScene with AI_PLAY mode when AI PLAY button clicked', () => {
      menuScene.create();
      
      const createButtonCalls = menuScene.add.text.mock.calls;
      const aiPlayButtonIndex = createButtonCalls.findIndex(call => call[2] === 'AI PLAY');
      
      const textMock = menuScene.textMocks[aiPlayButtonIndex];
      const pointerdownCall = textMock.on.mock.calls.find(call => call[0] === 'pointerdown');
      const pointerdownHandler = pointerdownCall[1];
      
      pointerdownHandler();
      
      expect(menuScene.scene.start).toHaveBeenCalledWith('GameScene', { mode: GameConfig.modes.AI_PLAY });
    });

    test('should start TrainingScene when AI TRAIN button clicked', () => {
      menuScene.create();
      
      const createButtonCalls = menuScene.add.text.mock.calls;
      const aiTrainButtonIndex = createButtonCalls.findIndex(call => call[2] === 'AI TRAIN');
      
      const textMock = menuScene.textMocks[aiTrainButtonIndex];
      const pointerdownCall = textMock.on.mock.calls.find(call => call[0] === 'pointerdown');
      const pointerdownHandler = pointerdownCall[1];
      
      pointerdownHandler();
      
      expect(menuScene.scene.start).toHaveBeenCalledWith('TrainingScene');
    });
  });

  describe('Background Effects', () => {
    test('should create particles with ninja_star texture', () => {
      menuScene.create();
      
      expect(menuScene.add.particles).toHaveBeenCalledWith(
        0, 0, 'ninja_star',
        expect.objectContaining({
          x: { min: 0, max: GameConfig.width },
          y: { min: 0, max: GameConfig.height },
          scale: { start: 0.3, end: 0.1 },
          alpha: { start: 0.3, end: 0 },
          rotate: { start: 0, end: 360 },
          lifespan: 5000,
          frequency: 200,
          blendMode: 'ADD'
        })
      );
    });

    test('should store background particles reference', () => {
      menuScene.create();
      
      expect(menuScene.backgroundParticles).toBeDefined();
    });
  });

  describe('AI Model Status', () => {
    test('should check for saved AI model on create', () => {
      const checkSpy = jest.spyOn(menuScene, 'checkSavedModel');
      menuScene.create();
      
      expect(checkSpy).toHaveBeenCalledWith(GameConfig.width / 2);
    });

    test('should display model loaded message when model exists', async () => {
      window.localStorage.getItem.mockReturnValue('{"model": "data"}');
      
      menuScene.create();
      await menuScene.checkSavedModel(GameConfig.width / 2);
      
      const calls = menuScene.add.text.mock.calls;
      const modelStatus = calls.find(call => call[2] === 'AI Model: Loaded');
      expect(modelStatus).toBeDefined();
    });

    test('should not display model message when no model saved', async () => {
      window.localStorage.getItem.mockReturnValue(null);
      
      menuScene.create();
      const initialCallCount = menuScene.add.text.mock.calls.length;
      await menuScene.checkSavedModel(GameConfig.width / 2);
      
      // Should not add additional text for model status
      expect(menuScene.add.text.mock.calls.length).toBe(initialCallCount);
    });
  });

  describe('Cleanup', () => {
    test('should stop particles on shutdown', () => {
      menuScene.create();
      const particles = menuScene.backgroundParticles;
      
      menuScene.onShutdown();
      
      expect(particles.stop).toHaveBeenCalled();
      expect(particles.destroy).toHaveBeenCalled();
      expect(menuScene.backgroundParticles).toBeNull();
    });

    test('should destroy particles on destroy', () => {
      menuScene.create();
      const particles = menuScene.backgroundParticles;
      
      menuScene.onDestroy();
      
      expect(particles.destroy).toHaveBeenCalled();
      expect(menuScene.backgroundParticles).toBeNull();
    });

    test('should handle cleanup when particles already null', () => {
      menuScene.backgroundParticles = null;
      
      expect(() => {
        menuScene.onShutdown();
        menuScene.onDestroy();
      }).not.toThrow();
    });
  });

  describe('Button Hover Effects', () => {
    test('should change style on pointerover', () => {
      menuScene.create();
      
      const playButtonIndex = menuScene.add.text.mock.calls.findIndex(call => call[2] === 'PLAY (Manual)');
      const textMock = menuScene.textMocks[playButtonIndex];
      const pointeroverHandler = textMock.on.mock.calls.find(call => call[0] === 'pointerover')[1];
      
      pointeroverHandler();
      
      expect(textMock.setStyle).toHaveBeenCalledWith({ backgroundColor: '#ff6b81' });
      expect(textMock.setScale).toHaveBeenCalledWith(1.05);
    });

    test('should reset style on pointerout', () => {
      menuScene.create();
      
      const playButtonIndex = menuScene.add.text.mock.calls.findIndex(call => call[2] === 'PLAY (Manual)');
      const textMock = menuScene.textMocks[playButtonIndex];
      const pointeroutHandler = textMock.on.mock.calls.find(call => call[0] === 'pointerout')[1];
      
      pointeroutHandler();
      
      expect(textMock.setStyle).toHaveBeenCalledWith({ backgroundColor: '#e94560' });
      expect(textMock.setScale).toHaveBeenCalledWith(1);
    });

    test('should change style on pointerdown', () => {
      menuScene.create();
      
      const playButtonIndex = menuScene.add.text.mock.calls.findIndex(call => call[2] === 'PLAY (Manual)');
      const textMock = menuScene.textMocks[playButtonIndex];
      const pointerdownHandler = textMock.on.mock.calls.find(call => call[0] === 'pointerdown')[1];
      
      pointerdownHandler();
      
      expect(textMock.setStyle).toHaveBeenCalledWith({ backgroundColor: '#c73e54' });
    });
  });

  describe('Layout and Positioning', () => {
    test('should center title horizontally', () => {
      menuScene.create();
      
      const titleCall = menuScene.add.text.mock.calls.find(call => call[2] === 'NINJA GAIDEN');
      expect(titleCall[0]).toBe(GameConfig.width / 2);
    });

    test('should position buttons with proper spacing', () => {
      menuScene.create();
      
      const playButton = menuScene.add.text.mock.calls.find(call => call[2] === 'PLAY (Manual)');
      const aiPlayButton = menuScene.add.text.mock.calls.find(call => call[2] === 'AI PLAY');
      const aiTrainButton = menuScene.add.text.mock.calls.find(call => call[2] === 'AI TRAIN');
      
      // Check Y positions have 60px spacing
      expect(playButton[1]).toBe(280);
      expect(aiPlayButton[1]).toBe(340);
      expect(aiTrainButton[1]).toBe(400);
    });

    test('should position controls section below buttons', () => {
      menuScene.create();
      
      const controlsHeader = menuScene.add.text.mock.calls.find(call => call[2] === 'CONTROLS');
      expect(controlsHeader[1]).toBe(480);
    });

    test('should position version in bottom right', () => {
      menuScene.create();
      
      const versionText = menuScene.add.text.mock.calls.find(call => call[2] === 'v1.0.0');
      expect(versionText[0]).toBe(GameConfig.width - 10);
      expect(versionText[1]).toBe(GameConfig.height - 10);
    });
  });

  describe('Text Styling', () => {
    test('should use monospace font for all text', () => {
      menuScene.create();
      
      menuScene.add.text.mock.calls.forEach(call => {
        const style = call[3];
        if (style && style.fontFamily) {
          expect(style.fontFamily).toBe('monospace');
        }
      });
    });

    test('should use consistent color scheme', () => {
      menuScene.create();
      
      const titleCall = menuScene.add.text.mock.calls.find(call => call[2] === 'NINJA GAIDEN');
      expect(titleCall[3].color).toBe('#e94560');
      
      const subtitleCall = menuScene.add.text.mock.calls.find(call => call[2] === 'ROGUELIKE');
      expect(subtitleCall[3].color).toBe('#4ecdc4');
    });
  });

  describe('Accessibility', () => {
    test('should set useHandCursor for interactive elements', () => {
      menuScene.create();
      
      // Find all button text elements
      const buttonTexts = ['PLAY (Manual)', 'AI PLAY', 'AI TRAIN'];
      buttonTexts.forEach(text => {
        const callIndex = menuScene.add.text.mock.calls.findIndex(call => call[2] === text);
        const textMock = menuScene.textMocks[callIndex];
        expect(textMock.setInteractive).toHaveBeenCalledWith({ useHandCursor: true });
      });
    });
  });

  describe('Error Handling', () => {
    test('should handle localStorage errors gracefully', async () => {
      window.localStorage.getItem.mockImplementation(() => {
        throw new Error('Storage error');
      });
      
      menuScene.create();
      
      // Should not throw
      await expect(menuScene.checkSavedModel(GameConfig.width / 2)).resolves.not.toThrow();
    });
  });

  describe('Performance', () => {
    test('should not create excessive text objects', () => {
      menuScene.create();
      
      // Count text objects - should be reasonable
      const textCount = menuScene.add.text.mock.calls.length;
      expect(textCount).toBeLessThan(20); // Reasonable limit for menu
    });

    test('should clean up particles on scene change', () => {
      menuScene.create();
      const destroySpy = menuScene.backgroundParticles.destroy;
      
      menuScene.onShutdown();
      
      expect(destroySpy).toHaveBeenCalled();
    });
  });
});

describe('MenuScene Integration', () => {
  test('should work with GameConfig modes', () => {
    expect(GameConfig.modes.MANUAL).toBeDefined();
    expect(GameConfig.modes.AI_PLAY).toBeDefined();
    expect(GameConfig.modes.AI_TRAIN).toBeDefined();
  });

  test('should reference correct scene keys', () => {
    const menuScene = new MenuScene();
    menuScene.create();
    
    // Trigger scene starts by clicking buttons
    const createButtonCalls = menuScene.add.text.mock.calls;
    
    // Click PLAY button
    const playButtonIndex = createButtonCalls.findIndex(call => call[2] === 'PLAY (Manual)');
    const playTextMock = menuScene.textMocks[playButtonIndex];
    const playPointerdown = playTextMock.on.mock.calls.find(call => call[0] === 'pointerdown')[1];
    playPointerdown();
    
    // Click AI TRAIN button
    const aiTrainButtonIndex = createButtonCalls.findIndex(call => call[2] === 'AI TRAIN');
    const aiTrainTextMock = menuScene.textMocks[aiTrainButtonIndex];
    const aiTrainPointerdown = aiTrainTextMock.on.mock.calls.find(call => call[0] === 'pointerdown')[1];
    aiTrainPointerdown();
    
    const sceneStartCalls = menuScene.scene.start.mock.calls;
    const sceneKeys = sceneStartCalls.map(call => call[0]);
    
    expect(sceneKeys).toContain('GameScene');
    expect(sceneKeys).toContain('TrainingScene');
  });
});
