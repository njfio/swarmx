/**
 * AudioManager - Handles all game audio including sound effects and music
 * Uses Web Audio API for procedural sound generation
 * 
 * This class generates all audio procedurally using the Web Audio API, meaning
 * no external audio files are required. All sound effects and music are created
 * in real-time using oscillators and gain nodes.
 * 
 * @example
 * // Initialize the audio manager
 * const audioManager = new AudioManager(scene);
 * audioManager.init(); // Must be called after user interaction
 * 
 * // Play sound effects
 * audioManager.playSFX('jump');
 * audioManager.playSFX('bubble');
 * 
 * // Control music
 * audioManager.startMusic();
 * audioManager.toggleMusic();
 */
export class AudioManager {
  /**
   * Creates a new AudioManager instance
   * @param {Phaser.Scene} scene - The Phaser scene this audio manager belongs to
   */
  constructor(scene) {
    /** @type {Phaser.Scene} The parent scene */
    this.scene = scene;
    
    /** @type {boolean} Whether sound effects are enabled */
    this.soundEnabled = true;
    
    /** @type {boolean} Whether background music is enabled */
    this.musicEnabled = true;
    
    /** @type {number} Background music volume (0.0 to 1.0) */
    this.musicVolume = 0.3;
    
    /** @type {number} Sound effects volume (0.0 to 1.0) */
    this.sfxVolume = 0.5;
    
    /** @type {Object|null} Currently playing music reference */
    this.currentMusic = null;
    
    /** @type {AudioContext|null} Web Audio API context */
    this.audioContext = null;
    
    /** @type {boolean} Whether the audio context has been initialized */
    this.initialized = false;
    
    /** @type {number|null} Timer ID for melody loop */
    this.musicTimer = null;
    
    /** @type {number|null} Timer ID for bass loop */
    this.bassTimer = null;
  }

  /**
   * Initialize the audio context
   * 
   * This method must be called after a user interaction (click, tap, keypress)
   * due to browser autoplay policies. The Web Audio API requires user consent
   * before audio can be played.
   * 
   * @returns {void}
   * @example
   * // Call on first user interaction
   * this.input.once('pointerdown', () => {
   *   audioManager.init();
   * });
   */
  init() {
    if (this.initialized) return;
    
    try {
      this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
      this.initialized = true;
    } catch (e) {
      console.warn('Web Audio API not supported:', e);
    }
  }

  /**
   * Play a sound effect by type
   * 
   * Plays the appropriate sound effect based on the provided type string.
   * All sound effects are procedurally generated using Web Audio API oscillators.
   * 
   * @param {string} type - The type of sound effect to play. Valid values:
   *   - 'jump': Player jumping sound (ascending pitch)
   *   - 'bubble': Bubble blowing sound (descending pitch)
   *   - 'pop': Bubble popping sound
   *   - 'collect': Item collection sound (arpeggio)
   *   - 'damage': Player taking damage sound (descending buzz)
   *   - 'button': UI button click sound
   *   - 'menuSelect': Menu selection confirmation sound
   *   - 'gameOver': Game over descending melody
   *   - 'levelUp': Level complete ascending melody
   * @returns {void}
   * @example
   * audioManager.playSFX('jump');
   * audioManager.playSFX('collect');
   */
  playSFX(type) {
    if (!this.soundEnabled || !this.initialized) return;
    
    switch (type) {
      case 'jump':
        this.playJumpSound();
        break;
      case 'bubble':
        this.playBubbleSound();
        break;
      case 'pop':
        this.playPopSound();
        break;
      case 'collect':
        this.playCollectSound();
        break;
      case 'damage':
        this.playDamageSound();
        break;
      case 'button':
        this.playButtonSound();
        break;
      case 'menuSelect':
        this.playMenuSelectSound();
        break;
      case 'gameOver':
        this.playGameOverSound();
        break;
      case 'levelUp':
        this.playLevelUpSound();
        break;
      default:
        break;
    }
  }

  /**
   * Create an oscillator node with specified parameters
   * 
   * This is a helper method that creates a Web Audio API oscillator connected
   * to a gain node for volume control. The oscillator is configured with an
   * exponential fade-out envelope.
   * 
   * @param {number} frequency - The base frequency in Hz (e.g., 440 for A4)
   * @param {string} [type='square'] - Oscillator waveform type:
   *   - 'square': Retro 8-bit sound (default)
   *   - 'sine': Smooth tone
   *   - 'sawtooth': Buzzy/sharp sound
   *   - 'triangle': Softer than square
   * @param {number} [duration=0.1] - Duration in seconds before fade-out completes
   * @param {number} [volume=0.3] - Initial volume (0.0 to 1.0), will be multiplied by sfxVolume
   * @returns {{oscillator: OscillatorNode, gainNode: GainNode}|null} The oscillator and gain node, or null if audio not initialized
   * @private
   * @example
   * const result = this.createOscillator(440, 'square', 0.2, 0.5);
   * if (result) {
   *   result.oscillator.start();
   *   result.oscillator.stop(this.audioContext.currentTime + 0.2);
   * }
   */
  createOscillator(frequency, type = 'square', duration = 0.1, volume = 0.3) {
    if (!this.audioContext) return null;
    
    const oscillator = this.audioContext.createOscillator();
    const gainNode = this.audioContext.createGain();
    
    oscillator.connect(gainNode);
    gainNode.connect(this.audioContext.destination);
    
    oscillator.frequency.value = frequency;
    oscillator.type = type;
    
    gainNode.gain.setValueAtTime(volume * this.sfxVolume, this.audioContext.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.01, this.audioContext.currentTime + duration);
    
    return { oscillator, gainNode };
  }

  /**
   * Play jump sound effect
   * 
   * Generates an ascending pitch sound (300Hz → 600Hz) using a square wave,
   * creating a classic 8-bit jump sound effect.
   * 
   * @returns {void}
   * @private
   */
  playJumpSound() {
    const result = this.createOscillator(300, 'square', 0.15, 0.3);
    if (!result || !result.oscillator) return;
    const { oscillator } = result;
    
    oscillator.frequency.setValueAtTime(300, this.audioContext.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(600, this.audioContext.currentTime + 0.1);
    
    oscillator.start();
    oscillator.stop(this.audioContext.currentTime + 0.15);
  }

  /**
   * Play bubble blow sound effect
   * 
   * Generates a descending pitch sound (800Hz → 400Hz) using a sine wave,
   * creating a soft "whoosh" effect when blowing a bubble.
   * 
   * @returns {void}
   * @private
   */
  playBubbleSound() {
    const { oscillator } = this.createOscillator(800, 'sine', 0.2, 0.2);
    if (!oscillator) return;
    
    oscillator.frequency.setValueAtTime(800, this.audioContext.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(400, this.audioContext.currentTime + 0.2);
    
    oscillator.start();
    oscillator.stop(this.audioContext.currentTime + 0.2);
  }

  /**
   * Play bubble pop sound effect
   * 
   * Generates a quick descending pitch sound (600Hz → 100Hz) using a sine wave,
   * creating a satisfying "pop" when a bubble bursts.
   * 
   * @returns {void}
   * @private
   */
  playPopSound() {
    const { oscillator } = this.createOscillator(600, 'sine', 0.1, 0.4);
    if (!oscillator) return;
    
    oscillator.frequency.setValueAtTime(600, this.audioContext.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(100, this.audioContext.currentTime + 0.1);
    
    oscillator.start();
    oscillator.stop(this.audioContext.currentTime + 0.1);
  }

  /**
   * Play item collect sound effect
   * 
   * Generates an ascending arpeggio (C5 → E5 → G5) using square waves,
   * creating a rewarding sound when collecting treasures or items.
   * 
   * @returns {void}
   * @private
   */
  playCollectSound() {
    if (!this.audioContext) return;
    
    const notes = [523, 659, 784]; // C5, E5, G5
    notes.forEach((freq, i) => {
      setTimeout(() => {
        const { oscillator } = this.createOscillator(freq, 'square', 0.1, 0.25);
        if (!oscillator) return;
        oscillator.start();
        oscillator.stop(this.audioContext.currentTime + 0.1);
      }, i * 80);
    });
  }

  /**
   * Play damage sound effect
   * 
   * Generates a harsh descending buzz (200Hz → 50Hz) using a sawtooth wave,
   * creating a jarring sound when the player takes damage.
   * 
   * @returns {void}
   * @private
   */
  playDamageSound() {
    const { oscillator } = this.createOscillator(200, 'sawtooth', 0.3, 0.4);
    if (!oscillator) return;
    
    oscillator.frequency.setValueAtTime(200, this.audioContext.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(50, this.audioContext.currentTime + 0.3);
    
    oscillator.start();
    oscillator.stop(this.audioContext.currentTime + 0.3);
  }

  /**
   * Play button click sound effect
   * 
   * Generates a short, quiet click (440Hz, 50ms) using a square wave,
   * providing tactile feedback for UI interactions.
   * 
   * @returns {void}
   * @private
   */
  playButtonSound() {
    const { oscillator } = this.createOscillator(440, 'square', 0.05, 0.2);
    if (!oscillator) return;
    
    oscillator.start();
    oscillator.stop(this.audioContext.currentTime + 0.05);
  }

  /**
   * Play menu selection sound effect
   * 
   * Generates a quick two-tone sound (880Hz → 1100Hz) using a square wave,
   * confirming menu navigation or selection.
   * 
   * @returns {void}
   * @private
   */
  playMenuSelectSound() {
    if (!this.audioContext) return;
    
    const { oscillator } = this.createOscillator(880, 'square', 0.1, 0.25);
    if (!oscillator) return;
    
    oscillator.frequency.setValueAtTime(880, this.audioContext.currentTime);
    oscillator.frequency.setValueAtTime(1100, this.audioContext.currentTime + 0.05);
    
    oscillator.start();
    oscillator.stop(this.audioContext.currentTime + 0.1);
  }

  /**
   * Play game over sound effect
   * 
   * Generates a descending four-note melody (G4 → F4 → E4 → C4) using square waves,
   * creating a somber game over fanfare.
   * 
   * @returns {void}
   * @private
   */
  playGameOverSound() {
    if (!this.audioContext) return;
    
    const notes = [392, 349, 330, 262]; // G4, F4, E4, C4
    notes.forEach((freq, i) => {
      setTimeout(() => {
        const { oscillator } = this.createOscillator(freq, 'square', 0.3, 0.3);
        if (!oscillator) return;
        oscillator.start();
        oscillator.stop(this.audioContext.currentTime + 0.3);
      }, i * 200);
    });
  }

  /**
   * Play level up sound effect
   * 
   * Generates an ascending four-note melody (C5 → E5 → G5 → C6) using square waves,
   * creating a triumphant level complete fanfare.
   * 
   * @returns {void}
   * @private
   */
  playLevelUpSound() {
    if (!this.audioContext) return;
    
    const notes = [523, 659, 784, 1047]; // C5, E5, G5, C6
    notes.forEach((freq, i) => {
      setTimeout(() => {
        const { oscillator } = this.createOscillator(freq, 'square', 0.15, 0.3);
        if (!oscillator) return;
        oscillator.start();
        oscillator.stop(this.audioContext.currentTime + 0.15);
      }, i * 100);
    });
  }

  /**
   * Start background music playback
   * 
   * Initializes and starts the chiptune background music loop.
   * Music will continue playing until stopMusic() is called or
   * music is disabled via toggleMusic().
   * 
   * @returns {void}
   * @example
   * audioManager.startMusic();
   */
  startMusic() {
    if (!this.musicEnabled || !this.initialized) return;
    
    this.stopMusic();
    this.playChiptuneLoop();
  }

  /**
   * Play chiptune background music loop
   * 
   * Generates a procedural chiptune melody with bass accompaniment.
   * The music consists of:
   * - A square wave melody line (16-note pattern, ~3.6 seconds)
   * - A triangle wave bass line (8-note pattern, ~3.2 seconds)
   * 
   * Both loops run independently and repeat continuously.
   * Volume is controlled by the musicVolume property.
   * 
   * @returns {void}
   * @private
   */
  playChiptuneLoop() {
    if (!this.audioContext || !this.musicEnabled) return;
    
    // Simple chiptune melody pattern
    const melody = [
      { note: 262, duration: 0.2 }, // C4
      { note: 294, duration: 0.2 }, // D4
      { note: 330, duration: 0.2 }, // E4
      { note: 349, duration: 0.2 }, // F4
      { note: 392, duration: 0.4 }, // G4
      { note: 392, duration: 0.4 }, // G4
      { note: 440, duration: 0.2 }, // A4
      { note: 392, duration: 0.2 }, // G4
      { note: 349, duration: 0.2 }, // F4
      { note: 330, duration: 0.2 }, // E4
      { note: 294, duration: 0.4 }, // D4
      { note: 294, duration: 0.4 }, // D4
      { note: 262, duration: 0.2 }, // C4
      { note: 294, duration: 0.2 }, // D4
      { note: 330, duration: 0.2 }, // E4
      { note: 262, duration: 0.4 }, // C4
    ];
    
    // Bass line
    const bass = [
      { note: 131, duration: 0.4 }, // C3
      { note: 131, duration: 0.4 }, // C3
      { note: 147, duration: 0.4 }, // D3
      { note: 147, duration: 0.4 }, // D3
      { note: 165, duration: 0.4 }, // E3
      { note: 165, duration: 0.4 }, // E3
      { note: 147, duration: 0.4 }, // D3
      { note: 147, duration: 0.4 }, // D3
    ];
    
    let melodyIndex = 0;
    let bassIndex = 0;
    let melodyTime = 0;
    let bassTime = 0;
    
    const playMelodyNote = () => {
      if (!this.musicEnabled || !this.audioContext) return;
      
      const { note, duration } = melody[melodyIndex % melody.length];
      const { oscillator, gainNode } = this.createOscillator(note, 'square', duration, 0.15);
      
      if (oscillator) {
        gainNode.gain.setValueAtTime(0.15 * this.musicVolume, this.audioContext.currentTime);
        oscillator.start();
        oscillator.stop(this.audioContext.currentTime + duration * 0.9);
      }
      
      melodyTime = duration * 1000;
      melodyIndex++;
      
      this.musicTimer = setTimeout(playMelodyNote, melodyTime);
    };
    
    const playBassNote = () => {
      if (!this.musicEnabled || !this.audioContext) return;
      
      const { note, duration } = bass[bassIndex % bass.length];
      const { oscillator, gainNode } = this.createOscillator(note, 'triangle', duration, 0.1);
      
      if (oscillator) {
        gainNode.gain.setValueAtTime(0.1 * this.musicVolume, this.audioContext.currentTime);
        oscillator.start();
        oscillator.stop(this.audioContext.currentTime + duration * 0.9);
      }
      
      bassTime = duration * 1000;
      bassIndex++;
      
      this.bassTimer = setTimeout(playBassNote, bassTime);
    };
    
    playMelodyNote();
    playBassNote();
  }

  /**
   * Stop background music
   * 
   * Stops the currently playing music loop by clearing all music timers.
   * Can be resumed by calling startMusic().
   * 
   * @returns {void}
   * @example
   * audioManager.stopMusic();
   */
  stopMusic() {
    if (this.musicTimer) {
      clearTimeout(this.musicTimer);
      this.musicTimer = null;
    }
    
    if (this.bassTimer) {
      clearTimeout(this.bassTimer);
      this.bassTimer = null;
    }
  }

  /**
   * Toggle sound effects on/off
   * 
   * Switches the soundEnabled state and returns the new value.
   * When disabled, all calls to playSFX() will be ignored.
   * 
   * @returns {boolean} The new sound effects enabled state
   * @example
   * const isEnabled = audioManager.toggleSound();
   * console.log('Sound effects:', isEnabled ? 'ON' : 'OFF');
   */
  toggleSound() {
    this.soundEnabled = !this.soundEnabled;
    return this.soundEnabled;
  }

  /**
   * Toggle background music on/off
   * 
   * Switches the musicEnabled state and automatically starts or stops
   * the music playback accordingly. Returns the new state.
   * 
   * @returns {boolean} The new music enabled state
   * @example
   * const isEnabled = audioManager.toggleMusic();
   * console.log('Music:', isEnabled ? 'ON' : 'OFF');
   */
  toggleMusic() {
    this.musicEnabled = !this.musicEnabled;
    
    if (this.musicEnabled) {
      this.startMusic();
    } else {
      this.stopMusic();
    }
    
    return this.musicEnabled;
  }

  /**
   * Set background music volume
   * 
   * Adjusts the volume of background music. Value is clamped between 0 and 1.
   * This affects all currently playing and future music notes.
   * 
   * @param {number} volume - Volume level (0.0 = silent, 1.0 = maximum)
   * @returns {void}
   * @example
   * audioManager.setMusicVolume(0.5); // 50% volume
   * audioManager.setMusicVolume(0);   // Mute music
   */
  setMusicVolume(volume) {
    this.musicVolume = Math.max(0, Math.min(1, volume));
  }

  /**
   * Set sound effects volume
   * 
   * Adjusts the volume of all sound effects. Value is clamped between 0 and 1.
   * This affects all future sound effect playback.
   * 
   * @param {number} volume - Volume level (0.0 = silent, 1.0 = maximum)
   * @returns {void}
   * @example
   * audioManager.setSFXVolume(0.7); // 70% volume
   * audioManager.setSFXVolume(0);   // Mute sound effects
   */
  setSFXVolume(volume) {
    this.sfxVolume = Math.max(0, Math.min(1, volume));
  }

  /**
   * Clean up audio resources
   * 
   * Stops all music, closes the AudioContext, and releases resources.
   * Call this when the scene is shutting down to prevent memory leaks.
   * 
   * @returns {void}
   * @example
   * // In scene shutdown/destroy
   * shutdown() {
   *   this.audioManager.destroy();
   * }
   */
  destroy() {
    this.stopMusic();
    if (this.audioContext) {
      this.audioContext.close();
    }
  }
}

export default AudioManager;
