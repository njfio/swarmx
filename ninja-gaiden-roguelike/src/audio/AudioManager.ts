/**
 * AudioManager - Centralized audio management system
 * 
 * Handles all game audio including:
 * - Background music with crossfading
 * - Sound effects with pooling
 * - Volume control
 * - Audio context management
 * 
 * @module audio/AudioManager
 */

import Phaser from 'phaser';
import { EventBus } from '../utils/EventBus';
import { DEFAULT_CONFIG, AudioConfig } from '../config/game.config';
import { SFX, MUSIC } from '../config/constants';

/**
 * Audio manager class
 */
export class AudioManager {
  private scene!: Phaser.Scene;
  private sounds: Map<string, Phaser.Sound.BaseSound> = new Map();
  private music: Map<string, Phaser.Sound.BaseSound> = new Map();
  private currentMusic: Phaser.Sound.BaseSound | null = null;
  private musicTween: Phaser.Tweens.Tween | null = null;
  
  // Volume settings
  private masterVolume: number = DEFAULT_CONFIG.audio.masterVolume;
  private musicVolume: number = DEFAULT_CONFIG.audio.musicVolume;
  private sfxVolume: number = DEFAULT_CONFIG.audio.sfxVolume;
  private audioEnabled: boolean = DEFAULT_CONFIG.audio.enabled;
  
  // Audio context state
  private audioContext: AudioContext | null = null;
  private isContextResumed: boolean = false;

  constructor() {
    this.setupEventListeners();
  }

  /**
   * Initialize with scene reference
   */
  init(scene: Phaser.Scene): void {
    this.scene = scene;
    this.setupAudioContext();
    this.createSounds();
    
    console.log('🔊 AudioManager initialized');
  }

  /**
   * Set up Web Audio API context
   */
  private setupAudioContext(): void {
    // Get audio context from Phaser's sound manager
    const soundManager = this.scene.sound as Phaser.Sound.WebAudioSoundManager;
    if (soundManager && soundManager.context) {
      this.audioContext = soundManager.context;
      
      // Handle audio context state changes
      this.audioContext.addEventListener('statechange', () => {
        console.log('Audio context state:', this.audioContext?.state);
      });
    }
  }

  /**
   * Resume audio context (required for autoplay policy)
   */
  async resumeContext(): Promise<void> {
    if (this.audioContext && this.audioContext.state === 'suspended') {
      await this.audioContext.resume();
      this.isContextResumed = true;
      console.log('Audio context resumed');
    }
  }

  /**
   * Create all game sounds (placeholder - actual audio files would be loaded)
   */
  private createSounds(): void {
    // In a full implementation, audio files would be loaded in PreloadScene
    // For now, we'll create silent placeholders
    
    // Music tracks
    this.createMusicPlaceholder(MUSIC.MENU);
    this.createMusicPlaceholder(MUSIC.DUNGEON_CAVE);
    this.createMusicPlaceholder(MUSIC.DUNGEON_CASTLE);
    this.createMusicPlaceholder(MUSIC.DUNGEON_FOREST);
    this.createMusicPlaceholder(MUSIC.BOSS_BATTLE);
    this.createMusicPlaceholder(MUSIC.VICTORY);
    this.createMusicPlaceholder(MUSIC.GAME_OVER);
    
    // SFX
    this.createSfxPlaceholder(SFX.PLAYER_JUMP);
    this.createSfxPlaceholder(SFX.PLAYER_LAND);
    this.createSfxPlaceholder(SFX.PLAYER_ATTACK_1);
    this.createSfxPlaceholder(SFX.PLAYER_ATTACK_2);
    this.createSfxPlaceholder(SFX.PLAYER_ATTACK_3);
    this.createSfxPlaceholder(SFX.PLAYER_HURT);
    this.createSfxPlaceholder(SFX.PLAYER_DEATH);
    this.createSfxPlaceholder(SFX.PLAYER_DODGE);
    this.createSfxPlaceholder(SFX.SHURIKEN_THROW);
    this.createSfxPlaceholder(SFX.SHURIKEN_HIT);
    this.createSfxPlaceholder(SFX.ENEMY_HURT);
    this.createSfxPlaceholder(SFX.ENEMY_DEATH);
    this.createSfxPlaceholder(SFX.ITEM_PICKUP);
    this.createSfxPlaceholder(SFX.CHEST_OPEN);
    this.createSfxPlaceholder(SFX.DOOR_OPEN);
    this.createSfxPlaceholder(SFX.STAIRS_USE);
    this.createSfxPlaceholder(SFX.MENU_SELECT);
    this.createSfxPlaceholder(SFX.MENU_BACK);
    this.createSfxPlaceholder(SFX.MENU_MOVE);
    this.createSfxPlaceholder(SFX.LEVEL_UP);
  }

  /**
   * Create a music placeholder
   */
  private createMusicPlaceholder(key: string): void {
    // Placeholder - would create actual sound in full implementation
    this.music.set(key, null as any);
  }

  /**
   * Create an SFX placeholder
   */
  private createSfxPlaceholder(key: string): void {
    // Placeholder - would create actual sound in full implementation
    this.sounds.set(key, null as any);
  }

  /**
   * Set up event listeners
   */
  private setupEventListeners(): void {
    EventBus.on('audio:play_music', (data: { key: string; fadeIn?: number }) => {
      this.playMusic(data.key, data.fadeIn);
    });
    
    EventBus.on('audio:stop_music', (data: { fadeOut?: number }) => {
      this.stopMusic(data.fadeOut);
    });
    
    EventBus.on('audio:play_sfx', (key: string) => {
      this.playSfx(key);
    });
    
    EventBus.on('audio:update_settings', (config: AudioConfig) => {
      this.updateSettings(config);
    });
    
    // Resume audio context on user interaction
    if (typeof window !== 'undefined') {
      const resumeAudio = () => {
        this.resumeContext();
        window.removeEventListener('click', resumeAudio);
        window.removeEventListener('keydown', resumeAudio);
      };
      window.addEventListener('click', resumeAudio);
      window.addEventListener('keydown', resumeAudio);
    }
  }

  /**
   * Play background music
   */
  playMusic(key: string, fadeIn: number = 500): void {
    if (!this.audioEnabled) return;
    
    // Stop current music with fade out
    if (this.currentMusic) {
      this.stopMusic(fadeIn);
    }
    
    const music = this.music.get(key);
    if (music) {
      // Fade in new music
      (music as any).setVolume(0);
      (music as any).play({ loop: true });
      
      this.scene.tweens.add({
        targets: music,
        volume: this.musicVolume * this.masterVolume,
        duration: fadeIn,
        ease: 'Linear',
      });
      
      this.currentMusic = music;
    }
  }

  /**
   * Stop background music
   */
  stopMusic(fadeOut: number = 500): void {
    if (!this.currentMusic) return;
    
    const music = this.currentMusic;
    
    this.scene.tweens.add({
      targets: music,
      volume: 0,
      duration: fadeOut,
      ease: 'Linear',
      onComplete: () => {
        (music as any).stop();
      },
    });
    
    this.currentMusic = null;
  }

  /**
   * Play sound effect
   */
  playSfx(key: string, volumeScale: number = 1): void {
    if (!this.audioEnabled) return;
    
    const sound = this.sounds.get(key);
    if (sound) {
      (sound as any).play({
        volume: this.sfxVolume * this.masterVolume * volumeScale,
      });
    }
  }

  /**
   * Update audio settings
   */
  updateSettings(config: AudioConfig): void {
    this.masterVolume = config.masterVolume;
    this.musicVolume = config.musicVolume;
    this.sfxVolume = config.sfxVolume;
    this.audioEnabled = config.enabled;
    
    // Update current music volume
    if (this.currentMusic) {
      (this.currentMusic as any).setVolume(
        this.musicVolume * this.masterVolume
      );
    }
    
    // Stop all audio if disabled
    if (!this.audioEnabled) {
      this.stopMusic(100);
    }
  }

  /**
   * Get current volume settings
   */
  getVolumes(): { master: number; music: number; sfx: number } {
    return {
      master: this.masterVolume,
      music: this.musicVolume,
      sfx: this.sfxVolume,
    };
  }

  /**
   * Mute/unmute all audio
   */
  setMuted(muted: boolean): void {
    this.audioEnabled = !muted;
    this.updateSettings({
      masterVolume: this.masterVolume,
      musicVolume: this.musicVolume,
      sfxVolume: this.sfxVolume,
      enabled: !muted,
    });
  }

  /**
   * Clean up resources
   */
  destroy(): void {
    this.stopMusic(0);
    this.sounds.clear();
    this.music.clear();
  }
}

/**
 * Singleton instance
 */
export const audioManager = new AudioManager();
