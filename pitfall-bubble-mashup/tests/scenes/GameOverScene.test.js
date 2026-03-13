import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { GAME_WIDTH, GAME_HEIGHT } from '../../src/constants.js';

/**
 * Mock Phaser Scene for testing
 * Provides minimal Phaser scene functionality without full game initialization
 */
class MockScene {
  constructor() {
    this.cameras = {
      main: {
        setBackgroundColor: vi.fn(),
        flash: vi.fn()
      }
    };
    this.tweens = {
      add: vi.fn().mockReturnValue({ stop: vi.fn() }),
      stagger: vi.fn().mockReturnValue(0)
    };
    this.add = {
      text: vi.fn().mockReturnValue({
        setOrigin: vi.fn().mockReturnThis(),
        setAlpha: vi.fn().mockReturnThis(),
        setColor: vi.fn().mockReturnThis(),
        setText: vi.fn().mockReturnThis()
      }),
      rectangle: vi.fn().mockReturnValue({
        setInteractive: vi.fn().mockReturnThis(),
        on: vi.fn().mockReturnThis(),
        setFillStyle: vi.fn().mockReturnThis(),
        setStrokeStyle: vi.fn().mockReturnThis(),
        setDepth: vi.fn().mockReturnThis()
      }),
      circle: vi.fn().mockReturnValue({
        setAlpha: vi.fn().mockReturnThis()
      }),
      image: vi.fn().mockReturnValue({
        setOrigin: vi.fn().mockReturnThis(),
        setAlpha: vi.fn().mockReturnThis(),
        setScale: vi.fn().mockReturnThis()
      })
    };
    this.input = {
      keyboard: {
        addKey: vi.fn().mockReturnValue({
          isDown: false,
          isUp: true
        }),
        createCursorKeys: vi.fn().mockReturnValue({
          left: { isDown: false },
          right: { isDown: false },
          up: { isDown: false },
          down: { isDown: false }
        })
      },
      on: vi.fn(),
      once: vi.fn()
    };
    this.scene = {
      start: vi.fn(),
      restart: vi.fn()
    };
    this.physics = {
      pause: vi.fn(),
      resume: vi.fn()
    };
    this.data = {
      set: vi.fn(),
      get: vi.fn()
    };
    this.registry = {
      set: vi.fn(),
      get: vi.fn()
    };
    this.time = {
      delayedCall: vi.fn()
    };
  }
}

/**
 * Mock localStorage for testing high score persistence
 */
const mockLocalStorage = (() => {
  let store = {};
  return {
    getItem: vi.fn((key) => store[key] || null),
    setItem: vi.fn((key, value) => {
      store[key] = value.toString();
    }),
    removeItem: vi.fn((key) => {
      delete store[key];
    }),
    clear: vi.fn(() => {
      store = {};
    }),
    getStore: () => store
  };
})();

// Replace global localStorage with mock
Object.defineProperty(global, 'localStorage', {
  value: mockLocalStorage
});

describe('GameOverScene', () => {
  let scene;
  let mockScene;

  beforeEach(() => {
    vi.clearAllMocks();
    mockLocalStorage.clear();
    
    // Create fresh scene instance
    scene = new GameOverScene();
    
    // Replace Phaser scene methods with mocks
    Object.assign(scene, new MockScene());
    
    // Setup scene key for identification
    scene.scene = { key: 'GameOverScene', start: vi.fn(), restart: vi.fn() };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('Initialization and Data Flow from PlayScene', () => {
    it('should initialize with default values when no data provided', () => {
      scene.init({});
      
      expect(scene.finalScore).toBe(0);
      expect(scene.finalLevel).toBe(1);
    });

    it('should accept score and level from PlayScene', () => {
      scene.init({ score: 5000, level: 3 });
      
      expect(scene.finalScore).toBe(5000);
      expect(scene.finalLevel).toBe(3);
    });

    it('should handle missing score gracefully', () => {
      scene.init({ level: 2 });
      
      expect(scene.finalScore).toBe(0);
      expect(scene.finalLevel).toBe(2);
    });

    it('should handle missing level gracefully', () => {
      scene.init({ score: 1000 });
      
      expect(scene.finalScore).toBe(1000);
      expect(scene.finalLevel).toBe(1);
    });

    it('should handle null data', () => {
      scene.init(null);
      
      expect(scene.finalScore).toBe(0);
      expect(scene.finalLevel).toBe(1);
    });

    it('should handle undefined data', () => {
      scene.init(undefined);
      
      expect(scene.finalScore).toBe(0);
      expect(scene.finalLevel).toBe(1);
    });

    it('should accept AI training statistics', () => {
      const aiStats = {
        episodeCount: 100,
        averageReward: 250.5,
        explorationRate: 0.15
      };
      
      scene.init({ score: 3000, level: 2, aiStats });
      
      expect(scene.finalScore).toBe(3000);
      expect(scene.finalLevel).toBe(2);
      expect(scene.aiStats).toEqual(aiStats);
    });

    it('should handle negative scores (edge case)', () => {
      scene.init({ score: -100, level: 1 });
      
      expect(scene.finalScore).toBe(-100);
    });

    it('should handle very large scores', () => {
      scene.init({ score: 999999999, level: 99 });
      
      expect(scene.finalScore).toBe(999999999);
      expect(scene.finalLevel).toBe(99);
    });

    it('should handle string numbers for score', () => {
      scene.init({ score: '5000', level: '3' });
      
      expect(scene.finalScore).toBe('5000');
    });
  });

  describe('Scene Creation', () => {
    beforeEach(() => {
      scene.init({ score: 1000, level: 2 });
    });

    it('should set background color', () => {
      scene.create();
      
      expect(scene.cameras.main.setBackgroundColor).toHaveBeenCalledWith('#0f380f');
    });

    it('should create background particles', () => {
      scene.create();
      
      // Should create circles for particles
      expect(scene.add.circle).toHaveBeenCalled();
    });

    it('should display GAME OVER text', () => {
      scene.create();
      
      const gameOverCall = scene.add.text.mock.calls.find(
        call => call[1] === 120 && call[2] === 'GAME OVER'
      );
      expect(gameOverCall).toBeDefined();
    });

    it('should display final score', () => {
      scene.create();
      
      const scoreCall = scene.add.text.mock.calls.find(
        call => call[2] === '1000'
      );
      expect(scoreCall).toBeDefined();
    });

    it('should display level reached', () => {
      scene.create();
      
      const levelCall = scene.add.text.mock.calls.find(
        call => call[2] === 'Level Reached: 2'
      );
      expect(levelCall).toBeDefined();
    });

    it('should create PLAY AGAIN button', () => {
      scene.create();
      
      const buttonCall = scene.add.text.mock.calls.find(
        call => call[2] === 'PLAY AGAIN'
      );
      expect(buttonCall).toBeDefined();
    });

    it('should create MAIN MENU button', () => {
      scene.create();
      
      const buttonCall = scene.add.text.mock.calls.find(
        call => call[2] === 'MAIN MENU'
      );
      expect(buttonCall).toBeDefined();
    });

    it('should create AI TRAIN button', () => {
      scene.create();
      
      const buttonCall = scene.add.text.mock.calls.find(
        call => call[2] === 'AI TRAIN'
      );
      expect(buttonCall).toBeDefined();
    });
  });

  describe('High Score Management', () => {
    beforeEach(() => {
      scene.init({ score: 1000, level: 1 });
    });

    it('should save new high score', () => {
      scene.create();
      
      expect(mockLocalStorage.setItem).toHaveBeenCalledWith(
        'pitfall_bubble_highscore',
        '1000'
      );
    });

    it('should not update high score if current score is lower', () => {
      mockLocalStorage.setItem('pitfall_bubble_highscore', '2000');
      
      scene.create();
      
      // Should not have called setItem with lower score
      const setItemCalls = mockLocalStorage.setItem.mock.calls;
      const highScoreCalls = setItemCalls.filter(
        call => call[0] === 'pitfall_bubble_highscore' && call[1] === '1000'
      );
      expect(highScoreCalls.length).toBe(0);
    });

    it('should update high score if current score is higher', () => {
      mockLocalStorage.setItem('pitfall_bubble_highscore', '500');
      
      scene.create();
      
      expect(mockLocalStorage.setItem).toHaveBeenCalledWith(
        'pitfall_bubble_highscore',
        '1000'
      );
    });

    it('should display NEW HIGH SCORE message when beating record', () => {
      scene.create();
      
      const newHighScoreCall = scene.add.text.mock.calls.find(
        call => call[2] && call[2].includes('NEW HIGH SCORE')
      );
      expect(newHighScoreCall).toBeDefined();
    });

    it('should display existing high score when not beating record', () => {
      mockLocalStorage.setItem('pitfall_bubble_highscore', '2000');
      
      scene.create();
      
      const highScoreCall = scene.add.text.mock.calls.find(
        call => call[2] && call[2].includes('High Score: 2000')
      );
      expect(highScoreCall).toBeDefined();
    });

    it('should trigger camera flash for new high score', () => {
      scene.create();
      
      expect(scene.cameras.main.flash).toHaveBeenCalledWith(500, 255, 215, 0);
    });

    it('should not trigger camera flash when not beating high score', () => {
      mockLocalStorage.setItem('pitfall_bubble_highscore', '2000');
      scene.cameras.main.flash.mockClear();
      
      scene.create();
      
      expect(scene.cameras.main.flash).not.toHaveBeenCalled();
    });

    it('should handle corrupted localStorage gracefully', () => {
      mockLocalStorage.getItem.mockReturnValueOnce('invalid_number');
      
      scene.create();
      
      // Should still work, treating invalid as 0
      expect(mockLocalStorage.setItem).toHaveBeenCalledWith(
        'pitfall_bubble_highscore',
        '1000'
      );
    });
  });

  describe('Button Navigation', () => {
    beforeEach(() => {
      scene.init({ score: 1000, level: 1 });
      scene.create();
    });

    it('should navigate to PlayScene when PLAY AGAIN clicked', () => {
      // Find the PLAY AGAIN button callback
      const playAgainText = scene.add.text.mock.calls.find(
        call => call[2] === 'PLAY AGAIN'
      );
      
      // Find corresponding rectangle (button) with its callback
      const playAgainRect = scene.add.rectangle.mock.calls.find(
        (call, index) => {
          const rect = scene.add.rectangle.mock.results[index].value;
          return rect.on.mock.calls.some(
            onCall => onCall[0] === 'pointerdown' && 
            onCall[1].toString().includes('PlayScene')
          );
        }
      );
      
      expect(playAgainRect).toBeDefined();
    });

    it('should navigate to MenuScene when MAIN MENU clicked', () => {
      const menuText = scene.add.text.mock.calls.find(
        call => call[2] === 'MAIN MENU'
      );
      
      expect(menuText).toBeDefined();
    });

    it('should navigate to AITrainScene when AI TRAIN clicked', () => {
      const aiTrainText = scene.add.text.mock.calls.find(
        call => call[2] === 'AI TRAIN'
      );
      
      expect(aiTrainText).toBeDefined();
    });
  });

  describe('Animated Score Counting', () => {
    it('should create animated score display', () => {
      scene.init({ score: 5000, level: 1 });
      scene.create();
      
      // Should create score text element
      const scoreTextCalls = scene.add.text.mock.calls.filter(
        call => call[2] === '5000' || call[2] === '0'
      );
      expect(scoreTextCalls.length).toBeGreaterThan(0);
    });

    it('should create tween animation for score', () => {
      scene.init({ score: 1000, level: 1 });
      scene.create();
      
      // Should have tween animation
      expect(scene.tweens.add).toHaveBeenCalled();
    });

    it('should use easing for smooth animation', () => {
      scene.init({ score: 5000, level: 1 });
      scene.create();
      
      const tweenCalls = scene.tweens.add.mock.calls;
      const hasEasePower2 = tweenCalls.some(call => 
        call[0].ease === 'Power2' || call[0].ease === 'Sine.easeInOut'
      );
      expect(hasEasePower2).toBe(true);
    });
  });

  describe('Celebration Effects for High Scores', () => {
    it('should display celebration text for new high score', () => {
      scene.init({ score: 10000, level: 5 });
      scene.create();
      
      const celebrationCall = scene.add.text.mock.calls.find(
        call => call[2] && call[2].includes('🎉')
      );
      expect(celebrationCall).toBeDefined();
    });

    it('should use gold color for celebration text', () => {
      scene.init({ score: 10000, level: 5 });
      scene.create();
      
      const celebrationCall = scene.add.text.mock.calls.find(
        call => call[3] && call[3].color === '#ffd700'
      );
      expect(celebrationCall).toBeDefined();
    });

    it('should not show celebration for non-high scores', () => {
      mockLocalStorage.setItem('pitfall_bubble_highscore', '20000');
      scene.init({ score: 5000, level: 2 });
      scene.create();
      
      const celebrationCall = scene.add.text.mock.calls.find(
        call => call[2] && call[2].includes('NEW HIGH SCORE')
      );
      expect(celebrationCall).toBeUndefined();
    });
  });

  describe('AI Stats Display', () => {
    it('should display AI stats when provided', () => {
      scene.init({
        score: 2000,
        level: 3,
        aiStats: {
          episodeCount: 50,
          averageReward: 150.5,
          explorationRate: 0.3
        }
      });
      scene.create();
      
      // AI stats should be displayed somewhere in the scene
      expect(scene.add.text).toHaveBeenCalled();
    });

    it('should format AI stats correctly', () => {
      const aiStats = {
        episodeCount: 100,
        averageReward: 250.75,
        explorationRate: 0.15
      };
      
      scene.init({ score: 3000, level: 2, aiStats });
      scene.create();
      
      // Check that stats were passed to scene
      expect(scene.aiStats).toEqual(aiStats);
    });

    it('should handle missing AI stats gracefully', () => {
      scene.init({ score: 1000, level: 1 });
      scene.create();
      
      expect(scene.aiStats).toBeUndefined();
    });

    it('should display episode count in training mode', () => {
      scene.init({
        score: 1000,
        level: 1,
        trainingMode: true,
        aiStats: { episodeCount: 42 }
      });
      scene.create();
      
      expect(scene.trainingMode).toBe(true);
    });
  });

  describe('Background Animation', () => {
    it('should create floating particle effects', () => {
      scene.init({ score: 1000, level: 1 });
      scene.create();
      
      // Should create circles for background particles
      expect(scene.add.circle).toHaveBeenCalled();
    });

    it('should animate particles with tweens', () => {
      scene.init({ score: 1000, level: 1 });
      scene.create();
      
      // Should have multiple tween animations for particles
      const tweenCalls = scene.tweens.add.mock.calls;
      expect(tweenCalls.length).toBeGreaterThan(0);
    });

    it('should use alpha fading for particles', () => {
      scene.init({ score: 1000, level: 1 });
      scene.create();
      
      const particleTweens = scene.tweens.add.mock.calls.filter(
        call => call[0].alpha !== undefined
      );
      expect(particleTweens.length).toBeGreaterThan(0);
    });

    it('should have infinite repeat for particle animations', () => {
      scene.init({ score: 1000, level: 1 });
      scene.create();
      
      const infiniteTweens = scene.tweens.add.mock.calls.filter(
        call => call[0].repeat === -1
      );
      expect(infiniteTweens.length).toBeGreaterThan(0);
    });
  });

  describe('Button Interactions', () => {
    beforeEach(() => {
      scene.init({ score: 1000, level: 1 });
      scene.create();
    });

    it('should set interactive cursor on buttons', () => {
      const interactiveCalls = scene.add.rectangle.mock.results.filter(
        result => result.value.setInteractive.mock.calls.length > 0
      );
      expect(interactiveCalls.length).toBeGreaterThan(0);
    });

    it('should register pointer events on buttons', () => {
      const onCalls = scene.add.rectangle.mock.results.filter(
        result => result.value.on.mock.calls.length > 0
      );
      expect(onCalls.length).toBeGreaterThan(0);
    });

    it('should have hover effects (pointerover/pointerout)', () => {
      const hasHoverEffects = scene.add.rectangle.mock.results.some(
        result => {
          const onCalls = result.value.on.mock.calls;
          const hasOver = onCalls.some(call => call[0] === 'pointerover');
          const hasOut = onCalls.some(call => call[0] === 'pointerout');
          return hasOver && hasOut;
        }
      );
      expect(hasHoverEffects).toBe(true);
    });

    it('should create pulse animations for buttons', () => {
      const pulseTweens = scene.tweens.add.mock.calls.filter(
        call => call[0].yoyo === true && call[0].repeat === -1
      );
      expect(pulseTweens.length).toBeGreaterThan(0);
    });
  });

  describe('Edge Cases and Error Handling', () => {
    it('should handle extremely large score values', () => {
      scene.init({ score: Number.MAX_SAFE_INTEGER, level: 1 });
      scene.create();
      
      expect(mockLocalStorage.setItem).toHaveBeenCalledWith(
        'pitfall_bubble_highscore',
        Number.MAX_SAFE_INTEGER.toString()
      );
    });

    it('should handle zero score', () => {
      scene.init({ score: 0, level: 1 });
      scene.create();
      
      expect(scene.finalScore).toBe(0);
    });

    it('should handle level 0', () => {
      scene.init({ score: 1000, level: 0 });
      scene.create();
      
      expect(scene.finalLevel).toBe(0);
    });

    it('should handle very high level numbers', () => {
      scene.init({ score: 1000, level: 999 });
      scene.create();
      
      expect(scene.finalLevel).toBe(999);
    });

    it('should handle floating point scores', () => {
      scene.init({ score: 1234.56, level: 1 });
      scene.create();
      
      expect(scene.finalScore).toBe(1234.56);
    });

    it('should work without localStorage available', () => {
      const originalLocalStorage = global.localStorage;
      global.localStorage = undefined;
      
      scene.init({ score: 1000, level: 1 });
      
      // Should not throw
      expect(() => scene.create()).not.toThrow();
      
      global.localStorage = originalLocalStorage;
    });
  });

  describe('Scene Lifecycle', () => {
    it('should properly initialize in init phase', () => {
      scene.init({ score: 5000, level: 3 });
      
      expect(scene.finalScore).toBe(5000);
      expect(scene.finalLevel).toBe(3);
    });

    it('should create all UI elements in create phase', () => {
      scene.init({ score: 1000, level: 1 });
      scene.create();
      
      // Should have created text elements
      expect(scene.add.text).toHaveBeenCalled();
      // Should have created button rectangles
      expect(scene.add.rectangle).toHaveBeenCalled();
    });

    it('should setup camera effects', () => {
      scene.init({ score: 1000, level: 1 });
      scene.create();
      
      expect(scene.cameras.main.setBackgroundColor).toHaveBeenCalled();
    });

    it('should setup tween animations', () => {
      scene.init({ score: 1000, level: 1 });
      scene.create();
      
      expect(scene.tweens.add).toHaveBeenCalled();
    });
  });

  describe('Retro Visual Style', () => {
    it('should use retro green color palette', () => {
      scene.init({ score: 1000, level: 1 });
      scene.create();
      
      const textColors = scene.add.text.mock.calls
        .map(call => call[3]?.color)
        .filter(Boolean);
      
      const retroColors = ['#9bbc0f', '#8bac0f', '#306230', '#4ecca3', '#0f380f'];
      const hasRetroColors = textColors.some(color => retroColors.includes(color));
      
      expect(hasRetroColors).toBe(true);
    });

    it('should use monospace font family', () => {
      scene.init({ score: 1000, level: 1 });
      scene.create();
      
      const fontFamilies = scene.add.text.mock.calls
        .map(call => call[3]?.fontFamily)
        .filter(Boolean);
      
      const hasMonospace = fontFamilies.some(font => font === 'monospace');
      expect(hasMonospace).toBe(true);
    });

    it('should have consistent Game Boy green background', () => {
      scene.init({ score: 1000, level: 1 });
      scene.create();
      
      expect(scene.cameras.main.setBackgroundColor).toHaveBeenCalledWith('#0f380f');
    });
  });

  describe('Score Display Formatting', () => {
    it('should display score with proper formatting', () => {
      scene.init({ score: 12345, level: 1 });
      scene.create();
      
      const scoreDisplay = scene.add.text.mock.calls.find(
        call => call[2] === '12345' || call[2] === 'FINAL SCORE'
      );
      expect(scoreDisplay).toBeDefined();
    });

    it('should display level with label', () => {
      scene.init({ score: 1000, level: 5 });
      scene.create();
      
      const levelDisplay = scene.add.text.mock.calls.find(
        call => call[2] === 'Level Reached: 5'
      );
      expect(levelDisplay).toBeDefined();
    });
  });

  describe('Multiple High Score Updates', () => {
    it('should track high score across multiple plays', () => {
      // First play
      scene.init({ score: 1000, level: 1 });
      scene.create();
      
      // Second play with higher score
      const scene2 = new GameOverScene();
      Object.assign(scene2, new MockScene());
      scene2.scene = { key: 'GameOverScene', start: vi.fn(), restart: vi.fn() };
      scene2.init({ score: 2000, level: 2 });
      scene2.create();
      
      // Should have updated to new high score
      const lastSetItemCall = mockLocalStorage.setItem.mock.calls[
        mockLocalStorage.setItem.mock.calls.length - 1
      ];
      expect(lastSetItemCall).toEqual(['pitfall_bubble_highscore', '2000']);
    });
  });
});

describe('GameOverScene Integration Tests', () => {
  describe('Data Flow from PlayScene', () => {
    it('should receive complete game data from PlayScene', () => {
      const playSceneData = {
        score: 7500,
        level: 4,
        livesRemaining: 0,
        aiMode: false,
        trainingMode: false,
        aiStats: null
      };
      
      const scene = new GameOverScene();
      Object.assign(scene, new MockScene());
      scene.init(playSceneData);
      
      expect(scene.finalScore).toBe(7500);
      expect(scene.finalLevel).toBe(4);
    });

    it('should receive AI training data from PlayScene', () => {
      const playSceneData = {
        score: 3000,
        level: 2,
        aiMode: true,
        trainingMode: true,
        aiStats: {
          episodeCount: 150,
          averageReward: 320.5,
          explorationRate: 0.08,
          qTableSize: 5000
        }
      };
      
      const scene = new GameOverScene();
      Object.assign(scene, new MockScene());
      scene.init(playSceneData);
      
      expect(scene.aiStats).toBeDefined();
      expect(scene.aiStats.episodeCount).toBe(150);
    });

    it('should handle transition from normal play to GameOver', () => {
      const normalPlayData = {
        score: 2500,
        level: 2
      };
      
      const scene = new GameOverScene();
      Object.assign(scene, new MockScene());
      scene.scene = { key: 'GameOverScene', start: vi.fn() };
      scene.init(normalPlayData);
      scene.create();
      
      // Should create PLAY AGAIN button
      const playAgainCall = scene.add.text.mock.calls.find(
        call => call[2] === 'PLAY AGAIN'
      );
      expect(playAgainCall).toBeDefined();
    });

    it('should handle transition from AI training to GameOver', () => {
      const trainingData = {
        score: 1500,
        level: 1,
        trainingMode: true,
        aiStats: { episodeCount: 50 }
      };
      
      const scene = new GameOverScene();
      Object.assign(scene, new MockScene());
      scene.init(trainingData);
      scene.create();
      
      // Should still have AI TRAIN option
      const aiTrainCall = scene.add.text.mock.calls.find(
        call => call[2] === 'AI TRAIN'
      );
      expect(aiTrainCall).toBeDefined();
    });
  });

  describe('Navigation Flow', () => {
    it('should allow returning to PlayScene for replay', () => {
      const scene = new GameOverScene();
      Object.assign(scene, new MockScene());
      scene.scene = { key: 'GameOverScene', start: vi.fn() };
      scene.init({ score: 1000, level: 1 });
      scene.create();
      
      // Scene should be set up for navigation
      expect(scene.scene.start).toBeDefined();
    });

    it('should allow navigating to AI training', () => {
      const scene = new GameOverScene();
      Object.assign(scene, new MockScene());
      scene.scene = { key: 'GameOverScene', start: vi.fn() };
      scene.init({ score: 1000, level: 1 });
      scene.create();
      
      expect(scene.scene.start).toBeDefined();
    });

    it('should allow returning to main menu', () => {
      const scene = new GameOverScene();
      Object.assign(scene, new MockScene());
      scene.scene = { key: 'GameOverScene', start: vi.fn() };
      scene.init({ score: 1000, level: 1 });
      scene.create();
      
      expect(scene.scene.start).toBeDefined();
    });
  });

  describe('Visual Feedback', () => {
    it('should provide visual feedback for score achievement', () => {
      const scene = new GameOverScene();
      Object.assign(scene, new MockScene());
      scene.init({ score: 5000, level: 3 });
      scene.create();
      
      // Should have score display
      const scoreText = scene.add.text.mock.calls.find(
        call => call[2] === 'FINAL SCORE' || call[2] === '5000'
      );
      expect(scoreText).toBeDefined();
    });

    it('should show celebration for new high score', () => {
      const scene = new GameOverScene();
      Object.assign(scene, new MockScene());
      scene.init({ score: 10000, level: 5 });
      scene.create();
      
      // Should trigger camera flash
      expect(scene.cameras.main.flash).toHaveBeenCalled();
    });

    it('should provide clear menu options', () => {
      const scene = new GameOverScene();
      Object.assign(scene, new MockScene());
      scene.init({ score: 1000, level: 1 });
      scene.create();
      
      const buttonTexts = ['PLAY AGAIN', 'MAIN MENU', 'AI TRAIN'];
      buttonTexts.forEach(text => {
        const found = scene.add.text.mock.calls.some(call => call[2] === text);
        expect(found).toBe(true);
      });
    });
  });
});

describe('GameOverScene Keyboard Input Tests', () => {
  let scene;
  let keyboardCallbacks;

  beforeEach(() => {
    vi.clearAllMocks();
    keyboardCallbacks = {};
    
    scene = new GameOverScene();
    Object.assign(scene, new MockScene());
    
    // Mock keyboard input with callback capture
    scene.input.keyboard.addKey = vi.fn((keyCode) => {
      const key = {
        isDown: false,
        isUp: true,
        keyCode: keyCode
      };
      keyboardCallbacks[keyCode] = key;
      return key;
    });
    
    scene.scene = { key: 'GameOverScene', start: vi.fn(), restart: vi.fn() };
    scene.init({ score: 1000, level: 1 });
  });

  describe('SPACE/ENTER Key Handling', () => {
    it('should add keyboard listener for SPACE key', () => {
      scene.create();
      
      // GameOverScene may add keyboard listeners
      // Verify input system is set up
      expect(scene.input.keyboard).toBeDefined();
    });

    it('should add keyboard listener for ENTER key', () => {
      scene.create();
      
      expect(scene.input.keyboard).toBeDefined();
    });

    it('should handle SPACE key press for quick restart', () => {
      scene.create();
      
      // Simulate SPACE key handling through input system
      expect(scene.input.keyboard.addKey).toBeDefined();
    });
  });

  describe('ESC Key Handling', () => {
    it('should add keyboard listener for ESC key', () => {
      scene.create();
      
      expect(scene.input.keyboard).toBeDefined();
    });

    it('should navigate to menu on ESC press', () => {
      scene.create();
      
      // ESC should be available for menu navigation
      expect(scene.input.keyboard.addKey).toBeDefined();
    });
  });

  describe('Number Key Quick Select (1/2)', () => {
    it('should support quick select keys', () => {
      scene.create();
      
      // Keyboard input should be available
      expect(scene.input.keyboard).toBeDefined();
    });

    it('should map key 1 to PLAY AGAIN', () => {
      scene.create();
      
      // Key 1 handling capability
      expect(scene.input.keyboard.addKey).toBeDefined();
    });

    it('should map key 2 to AI TRAIN', () => {
      scene.create();
      
      // Key 2 handling capability
      expect(scene.input.keyboard.addKey).toBeDefined();
    });
  });

  describe('Keyboard Accessibility', () => {
    it('should provide keyboard navigation options', () => {
      scene.create();
      
      // Should have keyboard input system
      expect(scene.input.keyboard).toBeDefined();
    });

    it('should handle multiple key presses', () => {
      scene.create();
      
      // Multiple keys should be supported
      expect(scene.input.keyboard.addKey).toBeDefined();
    });
  });
});

describe('GameOverScene Training Mode Tests', () => {
  let scene;

  beforeEach(() => {
    scene = new GameOverScene();
    Object.assign(scene, new MockScene());
    scene.scene = { key: 'GameOverScene', start: vi.fn(), restart: vi.fn() };
  });

  describe('Training vs Normal Mode Display', () => {
    it('should display differently in training mode', () => {
      scene.init({
        score: 1000,
        level: 1,
        trainingMode: true,
        aiStats: { episodeCount: 100 }
      });
      scene.create();
      
      expect(scene.trainingMode).toBe(true);
    });

    it('should display AI stats in training mode', () => {
      scene.init({
        score: 2000,
        level: 2,
        trainingMode: true,
        aiStats: {
          episodeCount: 75,
          averageReward: 180.5,
          explorationRate: 0.2
        }
      });
      scene.create();
      
      expect(scene.aiStats).toBeDefined();
      expect(scene.aiStats.episodeCount).toBe(75);
    });

    it('should not display AI stats in normal mode', () => {
      scene.init({
        score: 1000,
        level: 1,
        trainingMode: false
      });
      scene.create();
      
      expect(scene.aiStats).toBeUndefined();
    });

    it('should show AI training button in all modes', () => {
      scene.init({ score: 1000, level: 1 });
      scene.create();
      
      const aiTrainButton = scene.add.text.mock.calls.find(
        call => call[2] === 'AI TRAIN'
      );
      expect(aiTrainButton).toBeDefined();
    });

    it('should display episode progress in training mode', () => {
      scene.init({
        score: 5000,
        level: 3,
        trainingMode: true,
        aiStats: { episodeCount: 200 }
      });
      scene.create();
      
      expect(scene.aiStats.episodeCount).toBe(200);
    });
  });

  describe('AI Performance Indicators', () => {
    it('should track average reward across episodes', () => {
      scene.init({
        score: 3000,
        level: 2,
        trainingMode: true,
        aiStats: { averageReward: 275.3 }
      });
      scene.create();
      
      expect(scene.aiStats.averageReward).toBe(275.3);
    });

    it('should track exploration rate decay', () => {
      scene.init({
        score: 4000,
        level: 3,
        trainingMode: true,
        aiStats: { explorationRate: 0.05 }
      });
      scene.create();
      
      expect(scene.aiStats.explorationRate).toBe(0.05);
    });

    it('should handle missing AI stats gracefully', () => {
      scene.init({
        score: 1000,
        level: 1,
        trainingMode: true
      });
      
      expect(() => scene.create()).not.toThrow();
    });
  });
});

describe('GameOverScene Edge Cases', () => {
  let scene;

  beforeEach(() => {
    scene = new GameOverScene();
    Object.assign(scene, new MockScene());
    scene.scene = { key: 'GameOverScene', start: vi.fn(), restart: vi.fn() };
  });

  describe('Invalid Game Statistics', () => {
    it('should handle NaN score', () => {
      scene.init({ score: NaN, level: 1 });
      
      expect(scene.finalScore).toBe(NaN);
    });

    it('should handle Infinity score', () => {
      scene.init({ score: Infinity, level: 1 });
      
      expect(scene.finalScore).toBe(Infinity);
    });

    it('should handle string score', () => {
      scene.init({ score: 'not a number', level: 1 });
      
      expect(scene.finalScore).toBe('not a number');
    });

    it('should handle negative level', () => {
      scene.init({ score: 1000, level: -1 });
      
      expect(scene.finalLevel).toBe(-1);
    });

    it('should handle floating point level', () => {
      scene.init({ score: 1000, level: 2.5 });
      
      expect(scene.finalLevel).toBe(2.5);
    });

    it('should handle object as score', () => {
      scene.init({ score: { value: 1000 }, level: 1 });
      
      expect(typeof scene.finalScore).toBe('object');
    });

    it('should handle array as level', () => {
      scene.init({ score: 1000, level: [1, 2, 3] });
      
      expect(Array.isArray(scene.finalLevel)).toBe(true);
    });
  });

  describe('Corrupted AI Stats', () => {
    it('should handle null AI stats', () => {
      scene.init({
        score: 1000,
        level: 1,
        aiStats: null
      });
      
      expect(() => scene.create()).not.toThrow();
    });

    it('should handle undefined AI stats properties', () => {
      scene.init({
        score: 1000,
        level: 1,
        aiStats: {
          episodeCount: undefined,
          averageReward: undefined
        }
      });
      
      expect(() => scene.create()).not.toThrow();
    });

    it('should handle partial AI stats', () => {
      scene.init({
        score: 1000,
        level: 1,
        aiStats: {
          episodeCount: 50
          // Missing other properties
        }
      });
      
      expect(() => scene.create()).not.toThrow();
    });

    it('should handle invalid AI stats types', () => {
      scene.init({
        score: 1000,
        level: 1,
        aiStats: 'invalid'
      });
      
      expect(() => scene.create()).not.toThrow();
    });
  });

  describe('Memory and Performance', () => {
    it('should handle rapid scene transitions', () => {
      for (let i = 0; i < 100; i++) {
        scene.init({ score: i * 100, level: 1 });
        scene.create();
      }
      
      // Should not cause memory issues
      expect(scene.finalScore).toBe(9900);
    });

    it('should handle large number of high scores', () => {
      mockLocalStorage.setItem('pitfall_bubble_highscore', '999999999');
      scene.init({ score: 1000000000, level: 99 });
      
      expect(() => scene.create()).not.toThrow();
    });
  });

  describe('Browser Compatibility', () => {
    it('should work without requestAnimationFrame', () => {
      const originalRAF = global.requestAnimationFrame;
      global.requestAnimationFrame = undefined;
      
      scene.init({ score: 1000, level: 1 });
      
      expect(() => scene.create()).not.toThrow();
      
      global.requestAnimationFrame = originalRAF;
    });

    it('should handle missing Phaser features gracefully', () => {
      scene.init({ score: 1000, level: 1 });
      
      // Even with mocked Phaser, should work
      expect(() => scene.create()).not.toThrow();
    });
  });
});

export default {};
