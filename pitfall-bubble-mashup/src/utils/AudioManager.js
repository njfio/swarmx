/**
 * AudioManager - Handles all game audio including sound effects and music
 * Uses Web Audio API for procedural sound generation
 */
export class AudioManager {
  constructor(scene) {
    this.scene = scene;
    this.soundEnabled = true;
    this.musicEnabled = true;
    this.musicVolume = 0.3;
    this.sfxVolume = 0.5;
    this.currentMusic = null;
    this.audioContext = null;
    this.initialized = false;
  }

  /**
   * Initialize the audio context (must be called after user interaction)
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
   * Play a sound effect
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
   * Create an oscillator with given parameters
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
   */
  playJumpSound() {
    const { oscillator } = this.createOscillator(300, 'square', 0.15, 0.3);
    if (!oscillator) return;
    
    oscillator.frequency.setValueAtTime(300, this.audioContext.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(600, this.audioContext.currentTime + 0.1);
    
    oscillator.start();
    oscillator.stop(this.audioContext.currentTime + 0.15);
  }

  /**
   * Play bubble blow sound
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
   * Play bubble pop sound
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
   * Play item collect sound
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
   * Play damage sound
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
   * Play button click sound
   */
  playButtonSound() {
    const { oscillator } = this.createOscillator(440, 'square', 0.05, 0.2);
    if (!oscillator) return;
    
    oscillator.start();
    oscillator.stop(this.audioContext.currentTime + 0.05);
  }

  /**
   * Play menu selection sound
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
   * Play game over sound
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
   * Play level up sound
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
   * Start background music (chiptune style loop)
   */
  startMusic() {
    if (!this.musicEnabled || !this.initialized) return;
    
    this.stopMusic();
    this.playChiptuneLoop();
  }

  /**
   * Play chiptune background music loop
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
   */
  stopMusic() {
    this.musicEnabled = false;
    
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
   * Toggle sound effects
   */
  toggleSound() {
    this.soundEnabled = !this.soundEnabled;
    return this.soundEnabled;
  }

  /**
   * Toggle music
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
   * Set music volume
   */
  setMusicVolume(volume) {
    this.musicVolume = Math.max(0, Math.min(1, volume));
  }

  /**
   * Set SFX volume
   */
  setSFXVolume(volume) {
    this.sfxVolume = Math.max(0, Math.min(1, volume));
  }

  /**
   * Cleanup
   */
  destroy() {
    this.stopMusic();
    if (this.audioContext) {
      this.audioContext.close();
    }
  }
}

export default AudioManager;
