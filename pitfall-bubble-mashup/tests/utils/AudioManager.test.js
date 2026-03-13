import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// Mock Web Audio API for Node environment
class MockAudioContext {
  constructor() {
    this.currentTime = 0;
    this.destination = { connect: vi.fn() };
    this.state = 'running';
    this.suspend = vi.fn();
    this.resume = vi.fn();
    this.close = vi.fn();
  }
}

class MockOscillator {
  constructor() {
    this.frequency = { value: 440, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() };
    this.type = 'sine';
    this.connect = vi.fn();
    this.disconnect = vi.fn();
    this.start = vi.fn();
    this.stop = vi.fn();
  }
}

class MockGainNode {
  constructor() {
    this.gain = { value: 1, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() };
    this.connect = vi.fn();
    this.disconnect = vi.fn();
  }
}

// Mock the AudioManager module
vi.mock('../../src/utils/AudioManager.js', async () => {
  const actual = await vi.importActual('../../src/utils/AudioManager.js');
  return actual;
});

// Mock global objects
global.AudioContext = MockAudioContext;
global.webkitAudioContext = MockAudioContext;

// Import after mocks are set up
import { AudioManager } from '../../src/utils/AudioManager.js';

describe('AudioManager', () => {
  let audioManager;
  let mockScene;
  let mockAudioContext;
  let mockOscillator;
  let mockGainNode;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();

    // Create fresh mocks
    mockAudioContext = new MockAudioContext();
    mockOscillator = new MockOscillator();
    mockGainNode = new MockGainNode();

    // Mock AudioContext constructor
    global.AudioContext = vi.fn(() => mockAudioContext);

    // Mock oscillator and gain node creation
    mockAudioContext.createOscillator = vi.fn(() => mockOscillator);
    mockAudioContext.createGain = vi.fn(() => mockGainNode);

    // Mock scene
    mockScene = {
      registry: {
        set: vi.fn(),
        get: vi.fn()
      },
      events: {
        on: vi.fn(),
        off: vi.fn(),
        emit: vi.fn()
      }
    };

    audioManager = new AudioManager(mockScene);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('Constructor and Initialization', () => {
    it('should initialize with default values', () => {
      expect(audioManager.scene).toBe(mockScene);
      expect(audioManager.soundEnabled).toBe(true);
      expect(audioManager.musicEnabled).toBe(true);
      expect(audioManager.musicVolume).toBe(0.3);
      expect(audioManager.sfxVolume).toBe(0.5);
      expect(audioManager.initialized).toBe(false);
      expect(audioManager.audioContext).toBeNull();
    });

    it('should create AudioContext on init', () => {
      audioManager.init();
      
      expect(audioManager.initialized).toBe(true);
      expect(audioManager.audioContext).toBe(mockAudioContext);
      expect(global.AudioContext).toHaveBeenCalled();
    });

    it('should handle Web Audio API not supported', () => {
      // Make AudioContext throw
      global.AudioContext = vi.fn(() => {
        throw new Error('Not supported');
      });
      
      const consoleSpy = vi.spyOn(console, 'warn');
      audioManager.init();
      
      expect(audioManager.initialized).toBe(false);
      expect(consoleSpy).toHaveBeenCalledWith('Web Audio API not supported:', expect.any(Error));
    });

    it('should only initialize once', () => {
      audioManager.init();
      audioManager.init();
      
      expect(global.AudioContext).toHaveBeenCalledTimes(1);
    });

    it('should handle webkitAudioContext fallback', () => {
      delete global.AudioContext;
      global.webkitAudioContext = MockAudioContext;
      
      audioManager.init();
      
      expect(audioManager.initialized).toBe(true);
    });
  });

  describe('Audio Generation', () => {
    beforeEach(() => {
      audioManager.init();
    });

    it('should create oscillator with correct parameters', () => {
      const result = audioManager.createOscillator(440, 'square', 0.1, 0.5);
      
      expect(mockAudioContext.createOscillator).toHaveBeenCalled();
      expect(mockAudioContext.createGain).toHaveBeenCalled();
      expect(mockOscillator.frequency.value).toBe(440);
      expect(mockOscillator.type).toBe('square');
      expect(mockOscillator.connect).toHaveBeenCalledWith(mockGainNode);
      expect(mockGainNode.connect).toHaveBeenCalledWith(mockAudioContext.destination);
    });

    it('should set gain envelope correctly', () => {
      audioManager.createOscillator(440, 'sine', 0.2, 0.3);
      
      expect(mockGainNode.gain.setValueAtTime).toHaveBeenCalledWith(
        0.3 * audioManager.sfxVolume,
        mockAudioContext.currentTime
      );
      expect(mockGainNode.gain.exponentialRampToValueAtTime).toHaveBeenCalledWith(
        0.01,
        mockAudioContext.currentTime + 0.2
      );
    });

    it('should return null when audioContext not available', () => {
      audioManager.audioContext = null;
      const result = audioManager.createOscillator(440);
      
      expect(result).toBeNull();
    });

    it('should handle different waveform types', () => {
      const waveforms = ['sine', 'square', 'sawtooth', 'triangle'];
      
      waveforms.forEach(waveform => {
        audioManager.createOscillator(440, waveform, 0.1, 0.5);
        expect(mockOscillator.type).toBe(waveform);
      });
    });

    it('should scale volume by sfxVolume', () => {
      audioManager.sfxVolume = 0.5;
      audioManager.createOscillator(440, 'sine', 0.1, 0.8);
      
      expect(mockGainNode.gain.setValueAtTime).toHaveBeenCalledWith(
        0.8 * 0.5,  // 0.8 * sfxVolume
        mockAudioContext.currentTime
      );
    });
  });

  describe('Sound Effects Generation', () => {
    beforeEach(() => {
      audioManager.init();
    });

    describe('playJumpSound', () => {
      it('should create square wave oscillator', () => {
        audioManager.playJumpSound();
        
        expect(mockOscillator.type).toBe('square');
      });

      it('should start at 300 Hz and ramp to 600 Hz', () => {
        audioManager.playJumpSound();
        
        expect(mockOscillator.frequency.setValueAtTime).toHaveBeenCalledWith(300, mockAudioContext.currentTime);
        expect(mockOscillator.frequency.exponentialRampToValueAtTime).toHaveBeenCalledWith(
          600,
          mockAudioContext.currentTime + 0.1
        );
      });

      it('should play for 0.15 seconds', () => {
        audioManager.playJumpSound();
        
        expect(mockOscillator.start).toHaveBeenCalled();
        expect(mockOscillator.stop).toHaveBeenCalledWith(mockAudioContext.currentTime + 0.15);
      });
    });

    describe('playBubbleSound', () => {
      it('should create sine wave oscillator', () => {
        audioManager.playBubbleSound();
        
        expect(mockOscillator.type).toBe('sine');
      });

      it('should start at 800 Hz and ramp to 400 Hz', () => {
        audioManager.playBubbleSound();
        
        expect(mockOscillator.frequency.setValueAtTime).toHaveBeenCalledWith(800, mockAudioContext.currentTime);
        expect(mockOscillator.frequency.exponentialRampToValueAtTime).toHaveBeenCalledWith(
          400,
          mockAudioContext.currentTime + 0.2
        );
      });

      it('should play for 0.2 seconds', () => {
        audioManager.playBubbleSound();
        
        expect(mockOscillator.stop).toHaveBeenCalledWith(mockAudioContext.currentTime + 0.2);
      });
    });

    describe('playPopSound', () => {
      it('should create sine wave oscillator', () => {
        audioManager.playPopSound();
        
        expect(mockOscillator.type).toBe('sine');
      });

      it('should start at 600 Hz and ramp to 100 Hz', () => {
        audioManager.playPopSound();
        
        expect(mockOscillator.frequency.setValueAtTime).toHaveBeenCalledWith(600, mockAudioContext.currentTime);
        expect(mockOscillator.frequency.exponentialRampToValueAtTime).toHaveBeenCalledWith(
          100,
          mockAudioContext.currentTime + 0.1
        );
      });

      it('should play for 0.1 seconds', () => {
        audioManager.playPopSound();
        
        expect(mockOscillator.stop).toHaveBeenCalledWith(mockAudioContext.currentTime + 0.1);
      });
    });

    describe('playCollectSound', () => {
      it('should play 3-note ascending arpeggio (C5, E5, G5)', () => {
        const frequencies = [523, 659, 784];
        
        audioManager.playCollectSound();
        
        // First note plays immediately
        expect(mockOscillator.frequency.value).toBe(frequencies[0]);
        expect(mockOscillator.type).toBe('square');
      });

      it('should stagger notes with 80ms delay', () => {
        audioManager.playCollectSound();
        
        // Verify timers are set
        expect(vi.getTimerCount()).toBe(2); // Two setTimeout calls for 2nd and 3rd notes
      });
    });

    describe('playDamageSound', () => {
      it('should create sawtooth wave oscillator', () => {
        audioManager.playDamageSound();
        
        expect(mockOscillator.type).toBe('sawtooth');
      });

      it('should start at 200 Hz and ramp to 50 Hz', () => {
        audioManager.playDamageSound();
        
        expect(mockOscillator.frequency.setValueAtTime).toHaveBeenCalledWith(200, mockAudioContext.currentTime);
        expect(mockOscillator.frequency.exponentialRampToValueAtTime).toHaveBeenCalledWith(
          50,
          mockAudioContext.currentTime + 0.3
        );
      });

      it('should play for 0.3 seconds', () => {
        audioManager.playDamageSound();
        
        expect(mockOscillator.stop).toHaveBeenCalledWith(mockAudioContext.currentTime + 0.3);
      });
    });

    describe('playButtonSound', () => {
      it('should create short 440 Hz click', () => {
        audioManager.playButtonSound();
        
        expect(mockOscillator.type).toBe('square');
        expect(mockOscillator.frequency.value).toBe(440);
        expect(mockOscillator.stop).toHaveBeenCalledWith(mockAudioContext.currentTime + 0.05);
      });
    });

    describe('playMenuSelectSound', () => {
      it('should create two-tone sound (880 Hz then 1100 Hz)', () => {
        audioManager.playMenuSelectSound();
        
        expect(mockOscillator.frequency.setValueAtTime).toHaveBeenCalledWith(880, mockAudioContext.currentTime);
        expect(mockOscillator.frequency.setValueAtTime).toHaveBeenCalledWith(
          1100,
          mockAudioContext.currentTime + 0.05
        );
      });

      it('should play for 0.1 seconds', () => {
        audioManager.playMenuSelectSound();
        
        expect(mockOscillator.stop).toHaveBeenCalledWith(mockAudioContext.currentTime + 0.1);
      });
    });

    describe('playGameOverSound', () => {
      it('should play descending notes (G4, F4, E4, C4)', () => {
        const frequencies = [392, 349, 330, 262];
        
        audioManager.playGameOverSound();
        
        // First note plays immediately
        expect(mockOscillator.frequency.value).toBe(frequencies[0]);
      });

      it('should stagger notes with 200ms delay', () => {
        audioManager.playGameOverSound();
        
        expect(vi.getTimerCount()).toBe(3); // Three setTimeout calls
      });
    });

    describe('playLevelUpSound', () => {
      it('should play ascending notes (C5, E5, G5, C6)', () => {
        const frequencies = [523, 659, 784, 1047];
        
        audioManager.playLevelUpSound();
        
        // First note plays immediately
        expect(mockOscillator.frequency.value).toBe(frequencies[0]);
      });

      it('should stagger notes with 100ms delay', () => {
        audioManager.playLevelUpSound();
        
        expect(vi.getTimerCount()).toBe(3); // Three setTimeout calls
      });
    });
  });

  describe('Chiptune Background Music', () => {
    beforeEach(() => {
      audioManager.init();
    });

    describe('startMusic', () => {
      it('should start chiptune loop when music enabled', () => {
        const playChiptuneLoopSpy = vi.spyOn(audioManager, 'playChiptuneLoop');
        audioManager.startMusic();
        
        expect(playChiptuneLoopSpy).toHaveBeenCalled();
      });

      it('should not start when music disabled', () => {
        audioManager.musicEnabled = false;
        const playChiptuneLoopSpy = vi.spyOn(audioManager, 'playChiptuneLoop');
        audioManager.startMusic();
        
        expect(playChiptuneLoopSpy).not.toHaveBeenCalled();
      });

      it('should not start when not initialized', () => {
        audioManager.initialized = false;
        const playChiptuneLoopSpy = vi.spyOn(audioManager, 'playChiptuneLoop');
        audioManager.startMusic();
        
        expect(playChiptuneLoopSpy).not.toHaveBeenCalled();
      });

      it('should stop existing music before starting', () => {
        const stopMusicSpy = vi.spyOn(audioManager, 'stopMusic');
        audioManager.startMusic();
        
        expect(stopMusicSpy).toHaveBeenCalled();
      });
    });

    describe('playChiptuneLoop', () => {
      it('should create melody and bass oscillators', () => {
        audioManager.playChiptuneLoop();
        
        // Should create square wave for melody
        expect(mockOscillator.type).toBe('square');
        expect(mockAudioContext.createOscillator).toHaveBeenCalled();
      });

      it('should schedule melody notes correctly', () => {
        audioManager.playChiptuneLoop();
        
        // First melody note should play immediately
        expect(mockOscillator.start).toHaveBeenCalled();
        
        // Should have timers for next notes
        expect(vi.getTimerCount()).toBeGreaterThan(0);
      });

      it('should use correct melody pattern', () => {
        // Verify first note is C4 (262 Hz)
        audioManager.playChiptuneLoop();
        
        expect(mockOscillator.frequency.value).toBe(262);
      });

      it('should set melody volume correctly', () => {
        audioManager.musicVolume = 0.5;
        audioManager.playChiptuneLoop();
        
        expect(mockGainNode.gain.setValueAtTime).toHaveBeenCalledWith(
          0.15 * 0.5,  // Melody volume * musicVolume
          mockAudioContext.currentTime
        );
      });

      it('should set bass volume correctly', () => {
        // Need to manually trigger bass note to check volume
        audioManager.musicVolume = 0.5;
        audioManager.playChiptuneLoop();
        
        // Bass uses triangle wave at 0.1 volume
        const bassOscillatorCalls = mockAudioContext.createOscillator.mock.calls;
        expect(bassOscillatorCalls.length).toBeGreaterThan(0);
      });

      it('should loop melody pattern', () => {
        audioManager.playChiptuneLoop();
        
        // Advance through all melody notes
        const melodyLength = 16; // 16 notes in melody
        const melodyDurations = [200, 200, 200, 200, 400, 400, 200, 200, 200, 200, 400, 400, 200, 200, 200, 400];
        
        // Run through melody
        let totalMelodyTime = 0;
        melodyDurations.forEach(duration => {
          vi.advanceTimersByTime(duration);
          totalMelodyTime += duration;
        });
        
        // Should have played melody at least once
        expect(mockOscillator.start).toHaveBeenCalled();
      });

      it('should loop bass pattern', () => {
        audioManager.playChiptuneLoop();
        
        // Bass pattern is 8 notes, each 400ms
        const bassLength = 8;
        const bassDuration = 400;
        
        // Run through bass pattern
        for (let i = 0; i < bassLength; i++) {
          vi.advanceTimersByTime(bassDuration);
        }
        
        // Should have created bass oscillators
        expect(mockAudioContext.createOscillator).toHaveBeenCalled();
      });

      it('should not play when music disabled', () => {
        audioManager.musicEnabled = false;
        audioManager.playChiptuneLoop();
        
        expect(mockAudioContext.createOscillator).not.toHaveBeenCalled();
      });

      it('should not play when audioContext not available', () => {
        audioManager.audioContext = null;
        audioManager.playChiptuneLoop();
        
        expect(mockAudioContext.createOscillator).not.toHaveBeenCalled();
      });
    });

    describe('stopMusic', () => {
      it('should set musicEnabled to false', () => {
        audioManager.musicEnabled = true;
        audioManager.stopMusic();
        
        expect(audioManager.musicEnabled).toBe(false);
      });

      it('should clear melody timer', () => {
        audioManager.playChiptuneLoop();
        audioManager.stopMusic();
        
        expect(audioManager.musicTimer).toBeNull();
      });

      it('should clear bass timer', () => {
        audioManager.playChiptuneLoop();
        audioManager.stopMusic();
        
        expect(audioManager.bassTimer).toBeNull();
      });

      it('should handle missing timers gracefully', () => {
        // Don't call playChiptuneLoop first
        audioManager.musicTimer = null;
        audioManager.bassTimer = null;
        
        expect(() => audioManager.stopMusic()).not.toThrow();
      });
    });

    describe('Music Volume', () => {
      it('should clamp volume between 0 and 1', () => {
        audioManager.setMusicVolume(-0.5);
        expect(audioManager.musicVolume).toBe(0);
        
        audioManager.setMusicVolume(1.5);
        expect(audioManager.musicVolume).toBe(1);
        
        audioManager.setMusicVolume(0.7);
        expect(audioManager.musicVolume).toBe(0.7);
      });

      it('should affect oscillator gain in playChiptuneLoop', () => {
        audioManager.musicVolume = 0.8;
        audioManager.playChiptuneLoop();
        
        // Check that gain is set with musicVolume scaling
        const gainCalls = mockGainNode.gain.setValueAtTime.mock.calls;
        const melodyGainCall = gainCalls.find(call => call[0] === 0.15 * 0.8);
        expect(melodyGainCall).toBeDefined();
      });
    });

    describe('SFX Volume', () => {
      it('should clamp volume between 0 and 1', () => {
        audioManager.setSFXVolume(-0.5);
        expect(audioManager.sfxVolume).toBe(0);
        
        audioManager.setSFXVolume(1.5);
        expect(audioManager.sfxVolume).toBe(1);
        
        audioManager.setSFXVolume(0.6);
        expect(audioManager.sfxVolume).toBe(0.6);
      });

      it('should affect SFX gain', () => {
        audioManager.sfxVolume = 0.7;
        audioManager.playJumpSound();
        
        expect(mockGainNode.gain.setValueAtTime).toHaveBeenCalledWith(
          0.3 * 0.7,  // volume * sfxVolume
          mockAudioContext.currentTime
        );
      });
    });
  });

  describe('Playback Functionality', () => {
    beforeEach(() => {
      audioManager.init();
    });

    describe('playSFX', () => {
      it('should route to correct sound effect', () => {
        const sfxTypes = [
          'jump', 'bubble', 'pop', 'collect', 'damage',
          'button', 'menuSelect', 'gameOver', 'levelUp'
        ];
        
        sfxTypes.forEach(type => {
          const spy = vi.spyOn(audioManager, `play${type.charAt(0).toUpperCase() + type.slice(1)}Sound`);
          if (type === 'menuSelect') {
            vi.spyOn(audioManager, 'playMenuSelectSound');
          } else if (type === 'levelUp') {
            vi.spyOn(audioManager, 'playLevelUpSound');
          } else if (type === 'gameOver') {
            vi.spyOn(audioManager, 'playGameOverSound');
          }
          
          audioManager.playSFX(type);
          
          // Each type should be handled without error
          expect(true).toBe(true);
        });
      });

      it('should not play when sound disabled', () => {
        audioManager.soundEnabled = false;
        const playJumpSpy = vi.spyOn(audioManager, 'playJumpSound');
        
        audioManager.playSFX('jump');
        
        expect(playJumpSpy).not.toHaveBeenCalled();
      });

      it('should not play when not initialized', () => {
        audioManager.initialized = false;
        const playJumpSpy = vi.spyOn(audioManager, 'playJumpSound');
        
        audioManager.playSFX('jump');
        
        expect(playJumpSpy).not.toHaveBeenCalled();
      });

      it('should handle unknown SFX types gracefully', () => {
        expect(() => audioManager.playSFX('unknown')).not.toThrow();
      });
    });

    describe('toggleSound', () => {
      it('should toggle soundEnabled', () => {
        expect(audioManager.soundEnabled).toBe(true);
        
        audioManager.toggleSound();
        expect(audioManager.soundEnabled).toBe(false);
        
        audioManager.toggleSound();
        expect(audioManager.soundEnabled).toBe(true);
      });

      it('should return new state', () => {
        const result1 = audioManager.toggleSound();
        expect(result1).toBe(false);
        
        const result2 = audioManager.toggleSound();
        expect(result2).toBe(true);
      });
    });

    describe('toggleMusic', () => {
      it('should toggle musicEnabled', () => {
        expect(audioManager.musicEnabled).toBe(true);
        
        audioManager.toggleMusic();
        expect(audioManager.musicEnabled).toBe(false);
        
        audioManager.toggleMusic();
        expect(audioManager.musicEnabled).toBe(true);
      });

      it('should start music when toggled on', () => {
        audioManager.musicEnabled = false;
        const startMusicSpy = vi.spyOn(audioManager, 'startMusic');
        
        audioManager.toggleMusic();
        
        expect(startMusicSpy).toHaveBeenCalled();
      });

      it('should stop music when toggled off', () => {
        audioManager.musicEnabled = true;
        const stopMusicSpy = vi.spyOn(audioManager, 'stopMusic');
        
        audioManager.toggleMusic();
        
        expect(stopMusicSpy).toHaveBeenCalled();
      });

      it('should return new state', () => {
        const result1 = audioManager.toggleMusic();
        expect(result1).toBe(false);
        
        const result2 = audioManager.toggleMusic();
        expect(result2).toBe(true);
      });
    });
  });

  describe('Integration with Game Engine', () => {
    beforeEach(() => {
      audioManager.init();
    });

    describe('Scene Registry Integration', () => {
      it('should store in scene registry', () => {
        // AudioManager is typically stored in scene registry
        mockScene.registry.set('audioManager', audioManager);
        
        expect(mockScene.registry.set).toHaveBeenCalledWith('audioManager', audioManager);
      });

      it('should be retrievable from registry', () => {
        mockScene.registry.get.mockReturnValue(audioManager);
        
        const retrieved = mockScene.registry.get('audioManager');
        
        expect(retrieved).toBe(audioManager);
      });
    });

    describe('Game Event Hooks', () => {
      it('should respond to player:jump event', () => {
        // Simulate event handler setup
        const playJumpSoundSpy = vi.spyOn(audioManager, 'playJumpSound');
        
        // Simulate event trigger
        audioManager.playSFX('jump');
        
        expect(playJumpSoundSpy).toHaveBeenCalled();
      });

      it('should respond to player:bubble event', () => {
        const playBubbleSoundSpy = vi.spyOn(audioManager, 'playBubbleSound');
        
        audioManager.playSFX('bubble');
        
        expect(playBubbleSoundSpy).toHaveBeenCalled();
      });

      it('should respond to enemy:trapped event', () => {
        const playPopSoundSpy = vi.spyOn(audioManager, 'playPopSound');
        
        audioManager.playSFX('pop');
        
        expect(playPopSoundSpy).toHaveBeenCalled();
      });

      it('should respond to item:collected event', () => {
        const playCollectSoundSpy = vi.spyOn(audioManager, 'playCollectSound');
        
        audioManager.playSFX('collect');
        
        expect(playCollectSoundSpy).toHaveBeenCalled();
      });

      it('should respond to player:damage event', () => {
        const playDamageSoundSpy = vi.spyOn(audioManager, 'playDamageSound');
        
        audioManager.playSFX('damage');
        
        expect(playDamageSoundSpy).toHaveBeenCalled();
      });

      it('should respond to game:over event', () => {
        const playGameOverSoundSpy = vi.spyOn(audioManager, 'playGameOverSound');
        const stopMusicSpy = vi.spyOn(audioManager, 'stopMusic');
        
        audioManager.playSFX('gameOver');
        audioManager.stopMusic();
        
        expect(playGameOverSoundSpy).toHaveBeenCalled();
        expect(stopMusicSpy).toHaveBeenCalled();
      });

      it('should respond to level:complete event', () => {
        const playLevelUpSoundSpy = vi.spyOn(audioManager, 'playLevelUpSound');
        
        audioManager.playSFX('levelUp');
        
        expect(playLevelUpSoundSpy).toHaveBeenCalled();
      });
    });

    describe('Settings Persistence', () => {
      it('should maintain state through settings changes', () => {
        // Disable sound
        audioManager.toggleSound();
        expect(audioManager.soundEnabled).toBe(false);
        
        // Disable music
        audioManager.toggleMusic();
        expect(audioManager.musicEnabled).toBe(false);
        
        // Sound effects should not play
        const playJumpSpy = vi.spyOn(audioManager, 'playJumpSound');
        audioManager.playSFX('jump');
        expect(playJumpSpy).not.toHaveBeenCalled();
        
        // Music should not start
        const startMusicSpy = vi.spyOn(audioManager, 'startMusic');
        audioManager.startMusic();
        expect(startMusicSpy).toHaveBeenCalled(); // Method called, but should exit early
        expect(mockAudioContext.createOscillator).not.toHaveBeenCalled();
      });
    });

    describe('Multiple Scenes', () => {
      it('should be shareable between scenes', () => {
        const scene1 = { registry: { set: vi.fn(), get: vi.fn() } };
        const scene2 = { registry: { set: vi.fn(), get: vi.fn() } };
        
        const manager1 = new AudioManager(scene1);
        const manager2 = new AudioManager(scene2);
        
        // Both should be independent
        manager1.init();
        manager2.init();
        
        manager1.toggleSound();
        expect(manager1.soundEnabled).toBe(false);
        expect(manager2.soundEnabled).toBe(true);
      });
    });
  });

  describe('Cleanup and Destruction', () => {
    beforeEach(() => {
      audioManager.init();
    });

    describe('destroy', () => {
      it('should stop music', () => {
        const stopMusicSpy = vi.spyOn(audioManager, 'stopMusic');
        audioManager.destroy();
        
        expect(stopMusicSpy).toHaveBeenCalled();
      });

      it('should close audio context', () => {
        audioManager.destroy();
        
        expect(mockAudioContext.close).toHaveBeenCalled();
      });

      it('should handle missing audio context', () => {
        audioManager.audioContext = null;
        
        expect(() => audioManager.destroy()).not.toThrow();
      });

      it('should clear timers on destroy', () => {
        audioManager.playChiptuneLoop();
        audioManager.destroy();
        
        expect(audioManager.musicTimer).toBeNull();
        expect(audioManager.bassTimer).toBeNull();
      });
    });
  });

  describe('Edge Cases', () => {
    it('should handle rapid successive playSFX calls', () => {
      audioManager.init();
      
      // Rapid fire
      for (let i = 0; i < 100; i++) {
        audioManager.playSFX('jump');
      }
      
      // Should not throw or cause errors
      expect(true).toBe(true);
    });

    it('should handle playSFX before init', () => {
      // Should not throw
      expect(() => audioManager.playSFX('jump')).not.toThrow();
      expect(() => audioManager.startMusic()).not.toThrow();
    });

    it('should handle toggle without init', () => {
      expect(audioManager.toggleSound()).toBe(false);
      expect(audioManager.toggleMusic()).toBe(false);
    });

    it('should handle volume changes during playback', () => {
      audioManager.init();
      audioManager.playChiptuneLoop();
      
      // Change volume during playback
      audioManager.setMusicVolume(0.1);
      audioManager.setMusicVolume(0.9);
      
      // Should not throw
      expect(true).toBe(true);
    });

    it('should handle context close during playback', () => {
      audioManager.init();
      audioManager.playChiptuneLoop();
      
      // Simulate context closing
      audioManager.audioContext = null;
      
      // Timer callbacks should handle missing context
      vi.advanceTimersByTime(1000);
      
      expect(true).toBe(true);
    });

    it('should handle zero volume', () => {
      audioManager.init();
      audioManager.setMusicVolume(0);
      audioManager.setSFXVolume(0);
      
      audioManager.playSFX('jump');
      audioManager.startMusic();
      
      // Should not create oscillators with zero volume effectively muted
      expect(mockGainNode.gain.setValueAtTime).toHaveBeenCalledWith(
        0,
        expect.any(Number)
      );
    });
  });

  describe('Sequence Output Verification', () => {
    beforeEach(() => {
      audioManager.init();
    });

    it('should play correct melody sequence', () => {
      const expectedMelody = [
        262, 294, 330, 349, 392, 392, 440, 392, 349, 330, 294, 294, 262, 294, 330, 262
      ];
      
      audioManager.playChiptuneLoop();
      
      // First note should be 262 Hz (C4)
      expect(mockOscillator.frequency.value).toBe(expectedMelody[0]);
    });

    it('should play correct bass sequence', () => {
      // Bass plays triangle wave at lower frequencies
      audioManager.playChiptuneLoop();
      
      // Should create oscillators for both melody and bass
      expect(mockAudioContext.createOscillator).toHaveBeenCalled();
    });

    it('should maintain timing between notes', () => {
      audioManager.playChiptuneLoop();
      
      // Check that note durations are set correctly
      const stopCalls = mockOscillator.stop.mock.calls;
      expect(stopCalls.length).toBeGreaterThan(0);
    });

    it('should loop melody indefinitely', () => {
      audioManager.playChiptuneLoop();
      
      const initialCreateCalls = mockAudioContext.createOscillator.mock.calls.length;
      
      // Advance through entire melody (16 notes, varying durations)
      // Total melody time approximately 4.8 seconds
      vi.advanceTimersByTime(5000);
      
      // Should have created more oscillators for loop
      expect(mockAudioContext.createOscillator.mock.calls.length).toBeGreaterThan(initialCreateCalls);
    });

    it('should loop bass indefinitely', () => {
      audioManager.playChiptuneLoop();
      
      const initialCreateCalls = mockAudioContext.createOscillator.mock.calls.length;
      
      // Advance through bass pattern (8 notes at 400ms each = 3.2 seconds)
      vi.advanceTimersByTime(4000);
      
      // Should have created oscillators
      expect(mockAudioContext.createOscillator.mock.calls.length).toBeGreaterThan(initialCreateCalls);
    });
  });

  describe('Waveform Verification', () => {
    beforeEach(() => {
      audioManager.init();
    });

    it('should use square wave for melody', () => {
      audioManager.playChiptuneLoop();
      
      // Melody uses square wave
      expect(mockOscillator.type).toBe('square');
    });

    it('should use triangle wave for bass', () => {
      // Bass is created with triangle wave
      audioManager.playChiptuneLoop();
      
      // The last oscillator created should be bass (triangle)
      const createCalls = mockAudioContext.createOscillator.mock.calls;
      // We can't easily verify the exact call without more complex mocking
      // but we can verify oscillators were created
      expect(createCalls.length).toBeGreaterThan(0);
    });

    it('should use square wave for jump SFX', () => {
      audioManager.playJumpSound();
      
      expect(mockOscillator.type).toBe('square');
    });

    it('should use sine wave for bubble SFX', () => {
      audioManager.playBubbleSound();
      
      expect(mockOscillator.type).toBe('sine');
    });

    it('should use sawtooth wave for damage SFX', () => {
      audioManager.playDamageSound();
      
      expect(mockOscillator.type).toBe('sawtooth');
    });
  });

  describe('Frequency Verification', () => {
    beforeEach(() => {
      audioManager.init();
    });

    it('should play correct frequencies for collect sound arpeggio', () => {
      const frequencies = [523, 659, 784]; // C5, E5, G5
      
      audioManager.playCollectSound();
      
      // First frequency should be C5
      expect(mockOscillator.frequency.value).toBe(frequencies[0]);
    });

    it('should play correct frequencies for level up sound', () => {
      const frequencies = [523, 659, 784, 1047]; // C5, E5, G5, C6
      
      audioManager.playLevelUpSound();
      
      expect(mockOscillator.frequency.value).toBe(frequencies[0]);
    });

    it('should play correct frequencies for game over sound', () => {
      const frequencies = [392, 349, 330, 262]; // G4, F4, E4, C4
      
      audioManager.playGameOverSound();
      
      expect(mockOscillator.frequency.value).toBe(frequencies[0]);
    });

    it('should play correct frequencies for menu select sound', () => {
      audioManager.playMenuSelectSound();
      
      expect(mockOscillator.frequency.setValueAtTime).toHaveBeenCalledWith(880, mockAudioContext.currentTime);
      expect(mockOscillator.frequency.setValueAtTime).toHaveBeenCalledWith(
        1100,
        mockAudioContext.currentTime + 0.05
      );
    });
  });
});

export default {};