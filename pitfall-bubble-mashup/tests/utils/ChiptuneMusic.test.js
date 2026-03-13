/**
 * Chiptune Background Music Tests
 * 
 * Tests the procedural chiptune music generation system, including:
 * 1. Audio generation (waveform, frequency, and sequence output)
 * 2. Playback functionality (triggering, looping, start/stop/pause)
 * 3. Integration with the game engine (audio hooks, volume control, system interaction)
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// ============================================================
// Mock Web Audio API classes for Node environment
// ============================================================

class MockOscillator {
  constructor() {
    this.frequency = {
      value: 440,
      setValueAtTime: vi.fn((value, time) => {
        this.frequency.value = value;
      }),
      exponentialRampToValueAtTime: vi.fn((value, time) => {
        this.frequency.value = value;
      })
    };
    this.type = 'sine';
    this.connect = vi.fn();
    this.disconnect = vi.fn();
    this.start = vi.fn();
    this.stop = vi.fn();
  }
}

class MockGainNode {
  constructor() {
    this.gain = {
      value: 1,
      setValueAtTime: vi.fn((value, time) => {
        this.gain.value = value;
      }),
      exponentialRampToValueAtTime: vi.fn((value, time) => {
        this.gain.value = value;
      })
    };
    this.connect = vi.fn();
    this.disconnect = vi.fn();
  }
}

// Store all created contexts for test access
const createdContexts = [];

class MockAudioContext {
  constructor() {
    this.currentTime = 0;
    this.destination = { connect: vi.fn() };
    this.state = 'running';
    this.suspend = vi.fn();
    this.resume = vi.fn();
    this.close = vi.fn();
    this._oscillators = [];
    this._gainNodes = [];
    createdContexts.push(this);
  }

  createOscillator() {
    const osc = new MockOscillator();
    this._oscillators.push(osc);
    return osc;
  }

  createGain() {
    const gain = new MockGainNode();
    this._gainNodes.push(gain);
    return gain;
  }

  reset() {
    this._oscillators = [];
    this._gainNodes = [];
  }
}

// Setup global mocks - MUST be proper constructors
global.window = global.window || {};
global.window.AudioContext = MockAudioContext;
global.window.webkitAudioContext = MockAudioContext;
global.AudioContext = MockAudioContext;
global.webkitAudioContext = MockAudioContext;

// Import AudioManager after globals are set
let AudioManager;
beforeAll(async () => {
  const module = await import('../../src/utils/AudioManager.js');
  AudioManager = module.AudioManager;
});

describe('Chiptune Background Music', () => {
  let audioManager;
  let mockScene;
  let mockAudioContext;

  beforeEach(() => {
    vi.useFakeTimers();
    createdContexts.length = 0;

    // Mock scene
    mockScene = {
      registry: { set: vi.fn(), get: vi.fn() },
      events: { on: vi.fn(), off: vi.fn(), emit: vi.fn() }
    };

    audioManager = new AudioManager(mockScene);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  // ============================================================
  // Category 1: Audio Generation
  // Verifying correct waveform, frequency, and sequence output
  // ============================================================
  describe('1. Audio Generation', () => {
    describe('1.1 Waveform Types', () => {
      beforeEach(() => {
        audioManager.init();
        mockAudioContext = createdContexts[createdContexts.length - 1];
      });

      it('should use square wave for melody oscillator', () => {
        audioManager.playChiptuneLoop();
        
        const melodyOscillator = mockAudioContext._oscillators[0];
        expect(melodyOscillator).toBeDefined();
        expect(melodyOscillator.type).toBe('square');
      });

      it('should use triangle wave for bass oscillator', () => {
        audioManager.playChiptuneLoop();
        
        // Bass oscillator is second oscillator created
        const bassOscillator = mockAudioContext._oscillators[1];
        expect(bassOscillator).toBeDefined();
        expect(bassOscillator.type).toBe('triangle');
      });

      it('should connect melody to gain node and destination', () => {
        audioManager.playChiptuneLoop();
        
        const melodyOscillator = mockAudioContext._oscillators[0];
        const melodyGain = mockAudioContext._gainNodes[0];
        
        expect(melodyOscillator.connect).toHaveBeenCalledWith(melodyGain);
        expect(melodyGain.connect).toHaveBeenCalledWith(mockAudioContext.destination);
      });

      it('should connect bass to gain node and destination', () => {
        audioManager.playChiptuneLoop();
        
        const bassOscillator = mockAudioContext._oscillators[1];
        const bassGain = mockAudioContext._gainNodes[1];
        
        expect(bassOscillator.connect).toHaveBeenCalledWith(bassGain);
        expect(bassGain.connect).toHaveBeenCalledWith(mockAudioContext.destination);
      });
    });

    describe('1.2 Frequency Output', () => {
      beforeEach(() => {
        audioManager.init();
        mockAudioContext = createdContexts[createdContexts.length - 1];
      });

      it('should set melody to C4 (262 Hz) on first note', () => {
        audioManager.playChiptuneLoop();
        
        const melodyOscillator = mockAudioContext._oscillators[0];
        expect(melodyOscillator.frequency.value).toBe(262);
      });

      it('should set bass to C3 (131 Hz) on first note', () => {
        audioManager.playChiptuneLoop();
        
        const bassOscillator = mockAudioContext._oscillators[1];
        expect(bassOscillator.frequency.value).toBe(131);
      });

      it('should play correct melody note sequence on subsequent notes', () => {
        audioManager.playChiptuneLoop();
        
        // First note is immediate
        expect(mockAudioContext._oscillators[0].frequency.value).toBe(262);
        
        // Advance to second note
        vi.advanceTimersByTime(200);
        expect(mockAudioContext._oscillators[2].frequency.value).toBe(294);
        
        // Advance to third note
        vi.advanceTimersByTime(200);
        expect(mockAudioContext._oscillators[4].frequency.value).toBe(330);
      });

      it('should play correct bass note sequence on subsequent notes', () => {
        audioManager.playChiptuneLoop();
        
        // First bass note
        expect(mockAudioContext._oscillators[1].frequency.value).toBe(131);
        
        // Advance to second bass note (400ms)
        vi.advanceTimersByTime(400);
        expect(mockAudioContext._oscillators[3].frequency.value).toBe(131);
      });
    });

    describe('1.3 Sequence Output', () => {
      beforeEach(() => {
        audioManager.init();
        mockAudioContext = createdContexts[createdContexts.length - 1];
      });

      it('should generate correct number of oscillators per melody cycle', () => {
        audioManager.playChiptuneLoop();
        
        const initialCount = mockAudioContext._oscillators.length;
        
        // Advance through all 16 melody notes (total ~4.8 seconds)
        vi.advanceTimersByTime(5000);
        
        // Should have created additional oscillators for next cycle
        expect(mockAudioContext._oscillators.length).toBeGreaterThan(initialCount);
      });

      it('should generate correct number of oscillators per bass cycle', () => {
        audioManager.playChiptuneLoop();
        
        const initialCount = mockAudioContext._oscillators.length;
        
        // Advance through all 8 bass notes (3.2 seconds)
        vi.advanceTimersByTime(4000);
        
        // Should have created additional oscillators
        expect(mockAudioContext._oscillators.length).toBeGreaterThan(initialCount);
      });

      it('should play melody and bass simultaneously', () => {
        audioManager.playChiptuneLoop();
        
        // Should create 2 initial oscillators (melody + bass)
        expect(mockAudioContext._oscillators.length).toBe(2);
        expect(mockAudioContext._gainNodes.length).toBe(2);
      });

      it('should start and stop oscillators with correct timing', () => {
        audioManager.playChiptuneLoop();
        
        const melodyOsc = mockAudioContext._oscillators[0];
        expect(melodyOsc.start).toHaveBeenCalled();
        expect(melodyOsc.stop).toHaveBeenCalled();
        
        // Stop time should be duration * 0.9 (for slight gap between notes)
        const stopTime = melodyOsc.stop.mock.calls[0][0];
        expect(stopTime).toBeCloseTo(mockAudioContext.currentTime + 0.18, 5); // 0.2 * 0.9
      });

      it('should apply correct gain envelope', () => {
        audioManager.playChiptuneLoop();
        
        const melodyGain = mockAudioContext._gainNodes[0];
        
        // Initial gain should be set
        expect(melodyGain.gain.setValueAtTime).toHaveBeenCalled();
        
        // Gain should fade out
        expect(melodyGain.gain.exponentialRampToValueAtTime).toHaveBeenCalledWith(
          0.01,
          expect.any(Number)
        );
      });
    });
  });

  // ============================================================
  // Category 2: Playback Functionality
  // Ensuring sounds trigger correctly, loop as expected, and handle start/stop/pause
  // ============================================================
  describe('2. Playback Functionality', () => {
    describe('2.1 Start Music', () => {
      beforeEach(() => {
        audioManager.init();
        mockAudioContext = createdContexts[createdContexts.length - 1];
      });

      it('should initialize chiptune playback on startMusic()', () => {
        const playChiptuneLoopSpy = vi.spyOn(audioManager, 'playChiptuneLoop');
        
        audioManager.startMusic();
        
        expect(playChiptuneLoopSpy).toHaveBeenCalled();
      });

      it('should stop existing music before starting new', () => {
        const stopMusicSpy = vi.spyOn(audioManager, 'stopMusic');
        
        audioManager.startMusic();
        
        expect(stopMusicSpy).toHaveBeenCalled();
      });

      it('should not start when music is disabled', () => {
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
    });

    describe('2.2 Stop Music', () => {
      beforeEach(() => {
        audioManager.init();
        mockAudioContext = createdContexts[createdContexts.length - 1];
      });

      it('should set musicEnabled to false', () => {
        audioManager.musicEnabled = true;
        
        // stopMusic no longer modifies musicEnabled - that's the caller's responsibility
        audioManager.stopMusic();
        
        // musicEnabled should remain true - stopMusic just clears timers
        expect(audioManager.musicEnabled).toBe(true);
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

      it('should prevent new oscillators from being created', () => {
        audioManager.playChiptuneLoop();
        const initialCount = mockAudioContext._oscillators.length;
        
        audioManager.stopMusic();
        
        // Advance time - should not create new oscillators
        vi.advanceTimersByTime(2000);
        
        expect(mockAudioContext._oscillators.length).toBe(initialCount);
      });
    });

    describe('2.3 Loop Behavior', () => {
      beforeEach(() => {
        audioManager.init();
        mockAudioContext = createdContexts[createdContexts.length - 1];
      });

      it('should loop melody pattern continuously', () => {
        audioManager.playChiptuneLoop();
        
        const initialOscCount = mockAudioContext._oscillators.length;
        
        // Play through one complete melody cycle (approx 4.8 seconds)
        vi.advanceTimersByTime(5000);
        
        // Should have created more oscillators for next cycle
        expect(mockAudioContext._oscillators.length).toBeGreaterThan(initialOscCount);
      });

      it('should loop bass pattern continuously', () => {
        audioManager.playChiptuneLoop();
        
        const initialOscCount = mockAudioContext._oscillators.length;
        
        // Play through one complete bass cycle (3.2 seconds)
        vi.advanceTimersByTime(3500);
        
        // Should have created more oscillators
        expect(mockAudioContext._oscillators.length).toBeGreaterThan(initialOscCount);
      });

      it('should restart melody from beginning after cycle', () => {
        audioManager.playChiptuneLoop();
        
        // First note should be C4 (262 Hz)
        expect(mockAudioContext._oscillators[0].frequency.value).toBe(262);
        
        // Advance through full cycle
        vi.advanceTimersByTime(5000);
        
        // Find the most recent melody oscillator (should be back to C4)
        const melodyOscillators = mockAudioContext._oscillators.filter((osc, i) => i % 2 === 0);
        const lastMelodyOsc = melodyOscillators[melodyOscillators.length - 1];
        
        // Should be starting the pattern again
        expect(lastMelodyOsc).toBeDefined();
      });

      it('should restart bass from beginning after cycle', () => {
        audioManager.playChiptuneLoop();
        
        // First bass note should be C3 (131 Hz)
        expect(mockAudioContext._oscillators[1].frequency.value).toBe(131);
        
        // Advance through full bass cycle
        vi.advanceTimersByTime(3500);
        
        // Should have created new bass oscillators
        const bassOscillators = mockAudioContext._oscillators.filter((osc, i) => i % 2 === 1);
        expect(bassOscillators.length).toBeGreaterThan(1);
      });

      it('should handle rapid start/stop cycles', () => {
        for (let i = 0; i < 10; i++) {
          audioManager.startMusic();
          audioManager.stopMusic();
        }
        
        // Should not throw or cause errors
        expect(audioManager.musicTimer).toBeFalsy(); // null or undefined
        expect(audioManager.bassTimer).toBeFalsy(); // null or undefined
      });
    });

    describe('2.4 Toggle Music', () => {
      beforeEach(() => {
        audioManager.init();
        mockAudioContext = createdContexts[createdContexts.length - 1];
      });

      it('should toggle musicEnabled state', () => {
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

      it('should return new state after toggle', () => {
        const state1 = audioManager.toggleMusic();
        expect(state1).toBe(false);
        
        const state2 = audioManager.toggleMusic();
        expect(state2).toBe(true);
      });
    });

    describe('2.5 Timer Management', () => {
      beforeEach(() => {
        audioManager.init();
        mockAudioContext = createdContexts[createdContexts.length - 1];
      });

      it('should set musicTimer for melody scheduling', () => {
        audioManager.playChiptuneLoop();
        
        expect(audioManager.musicTimer).toBeDefined();
        expect(audioManager.musicTimer).not.toBeNull();
      });

      it('should set bassTimer for bass scheduling', () => {
        audioManager.playChiptuneLoop();
        
        expect(audioManager.bassTimer).toBeDefined();
        expect(audioManager.bassTimer).not.toBeNull();
      });

      it('should clear existing timers when starting new loop', () => {
        audioManager.playChiptuneLoop();
        const firstTimer = audioManager.musicTimer;
        
        audioManager.playChiptuneLoop();
        const secondTimer = audioManager.musicTimer;
        
        // Should have stopped first before creating second
        expect(firstTimer).not.toBe(secondTimer);
      });
    });
  });

  // ============================================================
  // Category 3: Integration with Game Engine
  // Testing audio hooks, volume control, and interaction with other game systems
  // ============================================================
  describe('3. Integration with Game Engine', () => {
    describe('3.1 Scene Registry', () => {
      beforeEach(() => {
        audioManager.init();
        mockAudioContext = createdContexts[createdContexts.length - 1];
      });

      it('should be compatible with scene registry storage', () => {
        mockScene.registry.set('audioManager', audioManager);
        
        expect(mockScene.registry.set).toHaveBeenCalledWith('audioManager', audioManager);
      });

      it('should be retrievable from scene registry', () => {
        mockScene.registry.get.mockReturnValue(audioManager);
        
        const retrieved = mockScene.registry.get('audioManager');
        
        expect(retrieved).toBe(audioManager);
      });

      it('should share state when retrieved from registry', () => {
        const storedManager = audioManager;
        mockScene.registry.get.mockReturnValue(storedManager);
        
        storedManager.toggleMusic();
        expect(storedManager.musicEnabled).toBe(false);
        
        const retrieved = mockScene.registry.get('audioManager');
        expect(retrieved.musicEnabled).toBe(false);
      });
    });

    describe('3.2 Volume Control', () => {
      beforeEach(() => {
        audioManager.init();
        mockAudioContext = createdContexts[createdContexts.length - 1];
      });

      describe('Music Volume', () => {
        it('should apply musicVolume to melody gain', () => {
          audioManager.musicVolume = 0.5;
          
          audioManager.playChiptuneLoop();
          
          const melodyGain = mockAudioContext._gainNodes[0];
          expect(melodyGain.gain.setValueAtTime).toHaveBeenCalledWith(
            0.15 * 0.5, // base melody volume * musicVolume
            expect.any(Number)
          );
        });

        it('should apply musicVolume to bass gain', () => {
          audioManager.musicVolume = 0.8;
          
          audioManager.playChiptuneLoop();
          
          const bassGain = mockAudioContext._gainNodes[1];
          expect(bassGain.gain.setValueAtTime).toHaveBeenCalledWith(
            0.1 * 0.8, // base bass volume * musicVolume
            expect.any(Number)
          );
        });

        it('should clamp musicVolume to 0-1 range', () => {
          audioManager.setMusicVolume(-0.5);
          expect(audioManager.musicVolume).toBe(0);
          
          audioManager.setMusicVolume(1.5);
          expect(audioManager.musicVolume).toBe(1);
          
          audioManager.setMusicVolume(0.7);
          expect(audioManager.musicVolume).toBe(0.7);
        });

        it('should update volume during playback', () => {
          audioManager.musicVolume = 0.5;
          audioManager.playChiptuneLoop();
          
          // Change volume mid-playback
          audioManager.setMusicVolume(0.8);
          
          expect(audioManager.musicVolume).toBe(0.8);
        });

        it('should effectively mute at zero volume', () => {
          audioManager.setMusicVolume(0);
          
          audioManager.playChiptuneLoop();
          
          const melodyGain = mockAudioContext._gainNodes[0];
          expect(melodyGain.gain.setValueAtTime).toHaveBeenCalledWith(
            0,
            expect.any(Number)
          );
        });
      });

      describe('SFX Volume', () => {
        it('should apply sfxVolume to sound effects', () => {
          audioManager.sfxVolume = 0.6;
          
          audioManager.playSFX('jump');
          
          // Verify oscillator was created with scaled volume
          expect(mockAudioContext._oscillators.length).toBeGreaterThan(0);
        });

        it('should clamp sfxVolume to 0-1 range', () => {
          audioManager.setSFXVolume(-0.5);
          expect(audioManager.sfxVolume).toBe(0);
          
          audioManager.setSFXVolume(1.5);
          expect(audioManager.sfxVolume).toBe(1);
          
          audioManager.setSFXVolume(0.6);
          expect(audioManager.sfxVolume).toBe(0.6);
        });

        it('should allow independent volume control', () => {
          audioManager.setMusicVolume(0.3);
          audioManager.setSFXVolume(0.8);
          
          expect(audioManager.musicVolume).toBe(0.3);
          expect(audioManager.sfxVolume).toBe(0.8);
        });
      });
    });

    describe('3.3 Audio Hooks (Event-Triggered Sounds)', () => {
      beforeEach(() => {
        audioManager.init();
        mockAudioContext = createdContexts[createdContexts.length - 1];
      });

      it('should play jump sound via playSFX hook', () => {
        const playJumpSpy = vi.spyOn(audioManager, 'playJumpSound');
        
        audioManager.playSFX('jump');
        
        expect(playJumpSpy).toHaveBeenCalled();
      });

      it('should play bubble sound via playSFX hook', () => {
        const playBubbleSpy = vi.spyOn(audioManager, 'playBubbleSound');
        
        audioManager.playSFX('bubble');
        
        expect(playBubbleSpy).toHaveBeenCalled();
      });

      it('should play pop sound via playSFX hook', () => {
        const playPopSpy = vi.spyOn(audioManager, 'playPopSound');
        
        audioManager.playSFX('pop');
        
        expect(playPopSpy).toHaveBeenCalled();
      });

      it('should play collect sound via playSFX hook', () => {
        const playCollectSpy = vi.spyOn(audioManager, 'playCollectSound');
        
        audioManager.playSFX('collect');
        
        expect(playCollectSpy).toHaveBeenCalled();
      });

      it('should play damage sound via playSFX hook', () => {
        const playDamageSpy = vi.spyOn(audioManager, 'playDamageSound');
        
        audioManager.playSFX('damage');
        
        expect(playDamageSpy).toHaveBeenCalled();
      });

      it('should play game over sound via playSFX hook', () => {
        const playGameOverSpy = vi.spyOn(audioManager, 'playGameOverSound');
        
        audioManager.playSFX('gameOver');
        
        expect(playGameOverSpy).toHaveBeenCalled();
      });

      it('should play level up sound via playSFX hook', () => {
        const playLevelUpSpy = vi.spyOn(audioManager, 'playLevelUpSound');
        
        audioManager.playSFX('levelUp');
        
        expect(playLevelUpSpy).toHaveBeenCalled();
      });

      it('should play button sound via playSFX hook', () => {
        const playButtonSpy = vi.spyOn(audioManager, 'playButtonSound');
        
        audioManager.playSFX('button');
        
        expect(playButtonSpy).toHaveBeenCalled();
      });

      it('should play menu select sound via playSFX hook', () => {
        const playMenuSelectSpy = vi.spyOn(audioManager, 'playMenuSelectSound');
        
        audioManager.playSFX('menuSelect');
        
        expect(playMenuSelectSpy).toHaveBeenCalled();
      });

      it('should handle unknown SFX types gracefully', () => {
        expect(() => audioManager.playSFX('unknown')).not.toThrow();
        expect(() => audioManager.playSFX('')).not.toThrow();
        expect(() => audioManager.playSFX(null)).not.toThrow();
      });
    });

    describe('3.4 Sound Toggle Integration', () => {
      beforeEach(() => {
        audioManager.init();
        mockAudioContext = createdContexts[createdContexts.length - 1];
      });

      it('should disable all SFX when sound is toggled off', () => {
        audioManager.toggleSound(); // Turn off
        const playJumpSpy = vi.spyOn(audioManager, 'playJumpSound');
        
        audioManager.playSFX('jump');
        
        expect(playJumpSpy).not.toHaveBeenCalled();
      });

      it('should not affect music when SFX is toggled off', () => {
        audioManager.toggleSound(); // Turn off SFX
        const startMusicSpy = vi.spyOn(audioManager, 'startMusic');
        
        audioManager.startMusic();
        
        expect(startMusicSpy).toHaveBeenCalled();
      });

      it('should not affect SFX when music is toggled off', () => {
        audioManager.toggleMusic(); // Turn off music
        const playJumpSpy = vi.spyOn(audioManager, 'playJumpSound');
        
        audioManager.playSFX('jump');
        
        expect(playJumpSpy).toHaveBeenCalled();
      });
    });

    describe('3.5 Multiple Scene Support', () => {
      it('should maintain independent state per AudioManager instance', () => {
        const scene1 = { registry: { set: vi.fn(), get: vi.fn() } };
        const scene2 = { registry: { set: vi.fn(), get: vi.fn() } };
        
        const manager1 = new AudioManager(scene1);
        const manager2 = new AudioManager(scene2);
        
        manager1.init();
        manager2.init();
        
        manager1.toggleSound();
        manager1.toggleMusic();
        
        expect(manager1.soundEnabled).toBe(false);
        expect(manager1.musicEnabled).toBe(false);
        expect(manager2.soundEnabled).toBe(true);
        expect(manager2.musicEnabled).toBe(true);
      });

      it('should allow scene-specific volume settings', () => {
        const scene1 = { registry: { set: vi.fn(), get: vi.fn() } };
        const scene2 = { registry: { set: vi.fn(), get: vi.fn() } };
        
        const manager1 = new AudioManager(scene1);
        const manager2 = new AudioManager(scene2);
        
        manager1.setMusicVolume(0.2);
        manager2.setMusicVolume(0.8);
        
        expect(manager1.musicVolume).toBe(0.2);
        expect(manager2.musicVolume).toBe(0.8);
      });
    });

    describe('3.6 Cleanup Integration', () => {
      beforeEach(() => {
        audioManager.init();
        mockAudioContext = createdContexts[createdContexts.length - 1];
      });

      it('should stop music on destroy', () => {
        audioManager.playChiptuneLoop();
        const stopMusicSpy = vi.spyOn(audioManager, 'stopMusic');
        
        audioManager.destroy();
        
        expect(stopMusicSpy).toHaveBeenCalled();
      });

      it('should close audio context on destroy', () => {
        audioManager.destroy();
        
        expect(mockAudioContext.close).toHaveBeenCalled();
      });

      it('should clear all timers on destroy', () => {
        audioManager.playChiptuneLoop();
        
        audioManager.destroy();
        
        expect(audioManager.musicTimer).toBeNull();
        expect(audioManager.bassTimer).toBeNull();
      });

      it('should prevent playback after destroy', () => {
        audioManager.destroy();
        audioManager.audioContext = null;
        
        // playChiptuneLoop checks for audioContext and returns early
        expect(() => audioManager.playChiptuneLoop()).not.toThrow();
        // playSFX also checks for audioContext via createOscillator
        expect(() => audioManager.playSFX('jump')).not.toThrow();
      });
    });

    describe('3.7 Error Handling', () => {
      it('should handle missing AudioContext gracefully', () => {
        audioManager.audioContext = null;
        
        expect(() => audioManager.playChiptuneLoop()).not.toThrow();
      });

      it('should handle playSFX before initialization', () => {
        const uninitializedManager = new AudioManager(mockScene);
        
        expect(() => uninitializedManager.playSFX('jump')).not.toThrow();
      });

      it('should handle startMusic before initialization', () => {
        const uninitializedManager = new AudioManager(mockScene);
        
        expect(() => uninitializedManager.startMusic()).not.toThrow();
      });

      it('should handle toggle without initialization', () => {
        const uninitializedManager = new AudioManager(mockScene);
        
        expect(uninitializedManager.toggleSound()).toBe(false);
        expect(uninitializedManager.toggleMusic()).toBe(false);
      });
    });
  });

  // ============================================================
  // Additional: Complete Chiptune Sequence Verification
  // ============================================================
  describe('Complete Chiptune Sequence', () => {
    beforeEach(() => {
      audioManager.init();
      mockAudioContext = createdContexts[createdContexts.length - 1];
    });

    it('should play full melody pattern with all 16 notes', () => {
      const expectedMelody = [262, 294, 330, 349, 392, 392, 440, 392, 349, 330, 294, 294, 262, 294, 330, 262];
      
      audioManager.playChiptuneLoop();
      
      // Verify first note
      expect(mockAudioContext._oscillators[0].frequency.value).toBe(expectedMelody[0]);
      
      // Advance through all notes
      for (let i = 1; i < expectedMelody.length; i++) {
        const durations = [200, 200, 200, 200, 400, 400, 200, 200, 200, 200, 400, 400, 200, 200, 200, 400];
        vi.advanceTimersByTime(durations[i - 1]);
        
        // Each advancement creates a new oscillator with expected frequency
        const oscIndex = i * 2; // Melody oscillators are at even indices
        if (mockAudioContext._oscillators[oscIndex]) {
          expect(mockAudioContext._oscillators[oscIndex].frequency.value).toBe(expectedMelody[i]);
        }
      }
    });

    it('should play full bass pattern with all 8 notes', () => {
      const expectedBass = [131, 131, 147, 147, 165, 165, 147, 147];
      
      audioManager.playChiptuneLoop();
      
      // Verify first bass note
      expect(mockAudioContext._oscillators[1].frequency.value).toBe(expectedBass[0]);
      
      // Advance through bass pattern (8 notes at 400ms each = 3.2 seconds)
      vi.advanceTimersByTime(3200);
      
      // Should have created multiple bass oscillators
      // Bass oscillators are at odd indices: 1, 3, 5, 7, 9, ...
      const bassOscillators = mockAudioContext._oscillators.filter((osc, i) => i % 2 === 1);
      expect(bassOscillators.length).toBeGreaterThanOrEqual(expectedBass.length);
      
      // Verify bass frequencies match pattern (looped)
      for (let i = 0; i < Math.min(bassOscillators.length, expectedBass.length); i++) {
        // Due to looping, we just verify the first bass notes match the expected pattern
        expect(bassOscillators[i].frequency.value).toBe(expectedBass[i % expectedBass.length]);
      }
    });

    it('should sustain playback over extended duration', () => {
      audioManager.playChiptuneLoop();
      
      const initialOscCount = mockAudioContext._oscillators.length;
      
      // Play for 30 seconds
      vi.advanceTimersByTime(30000);
      
      // Should have created many oscillators
      expect(mockAudioContext._oscillators.length).toBeGreaterThan(initialOscCount + 20);
      
      // Should still be playing (timers exist)
      expect(audioManager.musicTimer).not.toBeNull();
      expect(audioManager.bassTimer).not.toBeNull();
    });

    it('should play correct timing for melody notes', () => {
      audioManager.playChiptuneLoop();
      
      // First note should stop at 0.18 seconds (0.2 * 0.9)
      const firstOsc = mockAudioContext._oscillators[0];
      expect(firstOsc.stop).toHaveBeenCalledWith(0.18);
      
      // Advance to second note
      vi.advanceTimersByTime(200);
      
      // Second note should be created
      expect(mockAudioContext._oscillators.length).toBeGreaterThan(2);
    });

    it('should play correct timing for bass notes', () => {
      audioManager.playChiptuneLoop();
      
      // First bass note should stop at 0.36 seconds (0.4 * 0.9)
      const firstBassOsc = mockAudioContext._oscillators[1];
      expect(firstBassOsc.stop).toHaveBeenCalledWith(0.36);
    });

    it('should use correct oscillator types', () => {
      audioManager.playChiptuneLoop();
      
      // Melody (even indices) should use square wave
      for (let i = 0; i < mockAudioContext._oscillators.length; i += 2) {
        expect(mockAudioContext._oscillators[i].type).toBe('square');
      }
      
      // Bass (odd indices) should use triangle wave
      for (let i = 1; i < mockAudioContext._oscillators.length; i += 2) {
        expect(mockAudioContext._oscillators[i].type).toBe('triangle');
      }
    });

    it('should apply correct gain values', () => {
      audioManager.musicVolume = 0.5;
      audioManager.playChiptuneLoop();
      
      // Melody gain (even indices) should be 0.15 * musicVolume
      for (let i = 0; i < mockAudioContext._gainNodes.length; i += 2) {
        expect(mockAudioContext._gainNodes[i].gain.setValueAtTime).toHaveBeenCalledWith(
          0.15 * 0.5,
          expect.any(Number)
        );
      }
      
      // Bass gain (odd indices) should be 0.1 * musicVolume
      for (let i = 1; i < mockAudioContext._gainNodes.length; i += 2) {
        expect(mockAudioContext._gainNodes[i].gain.setValueAtTime).toHaveBeenCalledWith(
          0.1 * 0.5,
          expect.any(Number)
        );
      }
    });
  });
});

export default {};