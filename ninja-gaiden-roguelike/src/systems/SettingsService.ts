/**
 * SettingsService - Manages game settings including accessibility options
 * 
 * This service handles saving, loading, and applying game settings.
 * It persists settings to localStorage and applies accessibility features
 * globally across all scenes.
 * 
 * @module systems/SettingsService
 */

import { EventBus } from '../utils/EventBus';
import { DEFAULT_CONFIG, AudioConfig } from '../config/game.config';

/**
 * Colorblind mode types
 */
export type ColorblindMode = 'none' | 'protanopia' | 'deuteranopia' | 'tritanopia';

/**
 * Key binding configuration
 */
export interface KeyBinding {
  action: string;
  keys: string[];
}

/**
 * Accessibility settings interface
 */
export interface AccessibilitySettings {
  /** Colorblind mode filter */
  colorblindMode: ColorblindMode;
  
  /** High contrast mode for UI elements */
  highContrastMode: boolean;
  
  /** Screen reader support enabled */
  screenReaderEnabled: boolean;
  
  /** Game speed multiplier (0.5 to 2.0) */
  gameSpeed: number;
  
  /** Show combo counter */
  showComboCounter: boolean;
  
  /** Show damage numbers */
  showDamageNumbers: boolean;
  
  /** Screen shake intensity (0-1) */
  screenShakeIntensity: number;
  
  /** Flash effects intensity (0-1) */
  flashIntensity: number;
  
  /** Auto-aim assistance */
  autoAimAssist: boolean;
  
  /** Large text mode */
  largeTextMode: boolean;
  
  /** Reduced motion mode */
  reducedMotion: boolean;
}

/**
 * Control settings interface
 */
export interface ControlSettings {
  /** Key bindings */
  keyBindings: KeyBinding[];
  
  /** Gamepad enabled */
  gamepadEnabled: boolean;
  
  /** Gamepad vibration */
  gamepadVibration: boolean;
  
  /** Input buffer frames */
  inputBufferFrames: number;
}

/**
 * Visual settings interface
 */
export interface VisualSettings {
  /** Fullscreen mode */
  fullscreen: boolean;
  
  /** Show FPS counter */
  showFps: boolean;
  
  /** Show minimap */
  showMinimap: boolean;
  
  /** Particle effects level (0-2) */
  particleLevel: number;
  
  /** Gore level (0-2) */
  goreLevel: number;
}

/**
 * Complete settings interface
 */
export interface GameSettings {
  /** Audio settings */
  audio: AudioConfig;
  
  /** Accessibility settings */
  accessibility: AccessibilitySettings;
  
  /** Control settings */
  controls: ControlSettings;
  
  /** Visual settings */
  visual: VisualSettings;
}

/**
 * Default settings configuration
 */
const DEFAULT_SETTINGS: GameSettings = {
  audio: {
    masterVolume: 0.7,
    musicVolume: 0.5,
    sfxVolume: 0.8,
    enabled: true,
  },
  accessibility: {
    colorblindMode: 'none',
    highContrastMode: false,
    screenReaderEnabled: false,
    gameSpeed: 1.0,
    showComboCounter: true,
    showDamageNumbers: true,
    screenShakeIntensity: 1.0,
    flashIntensity: 1.0,
    autoAimAssist: false,
    largeTextMode: false,
    reducedMotion: false,
  },
  controls: {
    keyBindings: [
      { action: 'move_left', keys: ['ArrowLeft', 'KeyA'] },
      { action: 'move_right', keys: ['ArrowRight', 'KeyD'] },
      { action: 'move_up', keys: ['ArrowUp', 'KeyW'] },
      { action: 'move_down', keys: ['ArrowDown', 'KeyS'] },
      { action: 'jump', keys: ['Space'] },
      { action: 'attack', keys: ['KeyX', 'KeyJ'] },
      { action: 'shuriken', keys: ['KeyZ', 'KeyK'] },
      { action: 'dodge', keys: ['ShiftLeft', 'ShiftRight'] },
      { action: 'pause', keys: ['Escape', 'KeyP'] },
      { action: 'inventory', keys: ['KeyI', 'Tab'] },
    ],
    gamepadEnabled: true,
    gamepadVibration: true,
    inputBufferFrames: 3,
  },
  visual: {
    fullscreen: false,
    showFps: false,
    showMinimap: true,
    particleLevel: 2,
    goreLevel: 1,
  },
};

/**
 * Local storage key for settings
 */
const STORAGE_KEY = 'ninja-gaiden-settings';

/**
 * SettingsService class
 */
class SettingsServiceImpl {
  /** Current settings */
  private settings: GameSettings;
  
  /** Whether settings have been loaded */
  private initialized: boolean = false;

  constructor() {
    this.settings = { ...DEFAULT_SETTINGS };
  }

  /**
   * Initialize the settings service
   */
  init(): void {
    if (this.initialized) return;
    
    this.load();
    this.applySettings();
    this.initialized = true;
    
    console.log('⚙️ Settings service initialized');
  }

  /**
   * Get current settings
   */
  getSettings(): GameSettings {
    return { ...this.settings };
  }

  /**
   * Get audio settings
   */
  getAudioSettings(): AudioConfig {
    return { ...this.settings.audio };
  }

  /**
   * Get accessibility settings
   */
  getAccessibilitySettings(): AccessibilitySettings {
    return { ...this.settings.accessibility };
  }

  /**
   * Get control settings
   */
  getControlSettings(): ControlSettings {
    return { ...this.settings.controls };
  }

  /**
   * Get visual settings
   */
  getVisualSettings(): VisualSettings {
    return { ...this.settings.visual };
  }

  /**
   * Update settings
   */
  updateSettings(updates: Partial<GameSettings>): void {
    this.settings = this.mergeSettings(this.settings, updates);
    this.save();
    this.applySettings();
    EventBus.emit('settings:updated', this.settings);
  }

  /**
   * Update audio settings
   */
  updateAudioSettings(updates: Partial<AudioConfig>): void {
    this.settings.audio = { ...this.settings.audio, ...updates };
    this.save();
    this.applyAudioSettings();
    EventBus.emit('settings:audio_updated', this.settings.audio);
  }

  /**
   * Update accessibility settings
   */
  updateAccessibilitySettings(updates: Partial<AccessibilitySettings>): void {
    this.settings.accessibility = { ...this.settings.accessibility, ...updates };
    this.save();
    this.applyAccessibilitySettings();
    EventBus.emit('settings:accessibility_updated', this.settings.accessibility);
  }

  /**
   * Update control settings
   */
  updateControlSettings(updates: Partial<ControlSettings>): void {
    this.settings.controls = { ...this.settings.controls, ...updates };
    this.save();
    EventBus.emit('settings:controls_updated', this.settings.controls);
  }

  /**
   * Update visual settings
   */
  updateVisualSettings(updates: Partial<VisualSettings>): void {
    this.settings.visual = { ...this.settings.visual, ...updates };
    this.save();
    this.applyVisualSettings();
    EventBus.emit('settings:visual_updated', this.settings.visual);
  }

  /**
   * Reset all settings to defaults
   */
  resetToDefaults(): void {
    this.settings = { ...DEFAULT_SETTINGS };
    this.save();
    this.applySettings();
    EventBus.emit('settings:reset');
  }

  /**
   * Reset specific category to defaults
   */
  resetCategory(category: keyof GameSettings): void {
    switch (category) {
      case 'audio':
        this.settings.audio = { ...DEFAULT_SETTINGS.audio };
        break;
      case 'accessibility':
        this.settings.accessibility = { ...DEFAULT_SETTINGS.accessibility };
        break;
      case 'controls':
        this.settings.controls = { ...DEFAULT_SETTINGS.controls };
        break;
      case 'visual':
        this.settings.visual = { ...DEFAULT_SETTINGS.visual };
        break;
    }
    this.save();
    this.applySettings();
    EventBus.emit('settings:category_reset', category);
  }

  /**
   * Bind a key to an action
   */
  bindKey(action: string, key: string): boolean {
    const binding = this.settings.controls.keyBindings.find(b => b.action === action);
    if (!binding) return false;
    
    // Check if key is already bound to another action
    const conflict = this.settings.controls.keyBindings.find(
      b => b.action !== action && b.keys.includes(key)
    );
    
    if (conflict) {
      // Remove key from conflicting action
      conflict.keys = conflict.keys.filter(k => k !== key);
    }
    
    // Add key to action if not already present
    if (!binding.keys.includes(key)) {
      binding.keys.push(key);
    }
    
    this.save();
    EventBus.emit('settings:key_bound', { action, key });
    return true;
  }

  /**
   * Unbind a key from an action
   */
  unbindKey(action: string, key: string): boolean {
    const binding = this.settings.controls.keyBindings.find(b => b.action === action);
    if (!binding) return false;
    
    const index = binding.keys.indexOf(key);
    if (index === -1) return false;
    
    binding.keys.splice(index, 1);
    this.save();
    EventBus.emit('settings:key_unbound', { action, key });
    return true;
  }

  /**
   * Get keys bound to an action
   */
  getKeysForAction(action: string): string[] {
    const binding = this.settings.controls.keyBindings.find(b => b.action === action);
    return binding ? [...binding.keys] : [];
  }

  /**
   * Check if a key is bound to an action
   */
  isKeyBound(action: string, key: string): boolean {
    const binding = this.settings.controls.keyBindings.find(b => b.action === action);
    return binding ? binding.keys.includes(key) : false;
  }

  /**
   * Get action for a key press
   */
  getActionForKey(key: string): string | null {
    for (const binding of this.settings.controls.keyBindings) {
      if (binding.keys.includes(key)) {
        return binding.action;
      }
    }
    return null;
  }

  /**
   * Set colorblind mode
   */
  setColorblindMode(mode: ColorblindMode): void {
    this.updateAccessibilitySettings({ colorblindMode: mode });
  }

  /**
   * Toggle high contrast mode
   */
  toggleHighContrast(): void {
    this.updateAccessibilitySettings({ 
      highContrastMode: !this.settings.accessibility.highContrastMode 
    });
  }

  /**
   * Set game speed
   */
  setGameSpeed(speed: number): void {
    const clampedSpeed = Math.max(0.5, Math.min(2.0, speed));
    this.updateAccessibilitySettings({ gameSpeed: clampedSpeed });
  }

  /**
   * Toggle screen reader support
   */
  toggleScreenReader(): void {
    this.updateAccessibilitySettings({ 
      screenReaderEnabled: !this.settings.accessibility.screenReaderEnabled 
    });
  }

  /**
   * Save settings to localStorage
   */
  private save(): void {
    try {
      const json = JSON.stringify(this.settings, null, 2);
      localStorage.setItem(STORAGE_KEY, json);
    } catch (error) {
      console.error('Failed to save settings:', error);
    }
  }

  /**
   * Load settings from localStorage
   */
  private load(): void {
    try {
      const json = localStorage.getItem(STORAGE_KEY);
      if (json) {
        const loaded = JSON.parse(json);
        this.settings = this.mergeSettings(DEFAULT_SETTINGS, loaded);
      }
    } catch (error) {
      console.error('Failed to load settings:', error);
      this.settings = { ...DEFAULT_SETTINGS };
    }
  }

  /**
   * Deep merge settings objects
   */
  private mergeSettings(base: GameSettings, override: Partial<GameSettings>): GameSettings {
    return {
      audio: { ...base.audio, ...override.audio },
      accessibility: { ...base.accessibility, ...override.accessibility },
      controls: { ...base.controls, ...override.controls },
      visual: { ...base.visual, ...override.visual },
    };
  }

  /**
   * Apply all settings
   */
  private applySettings(): void {
    this.applyAudioSettings();
    this.applyAccessibilitySettings();
    this.applyVisualSettings();
  }

  /**
   * Apply audio settings
   */
  private applyAudioSettings(): void {
    EventBus.emit('audio:update_settings', this.settings.audio);
  }

  /**
   * Apply accessibility settings
   */
  private applyAccessibilitySettings(): void {
    const { accessibility } = this.settings;
    
    // Apply colorblind filter
    this.applyColorblindFilter(accessibility.colorblindMode);
    
    // Apply high contrast
    document.body.classList.toggle('high-contrast', accessibility.highContrastMode);
    
    // Apply large text
    document.body.classList.toggle('large-text', accessibility.largeTextMode);
    
    // Apply reduced motion
    document.body.classList.toggle('reduced-motion', accessibility.reducedMotion);
    
    // Update game speed
    EventBus.emit('game:speed_change', accessibility.gameSpeed);
    
    // Emit accessibility update
    EventBus.emit('accessibility:update', accessibility);
  }

  /**
   * Apply colorblind filter to the game canvas
   */
  private applyColorblindFilter(mode: ColorblindMode): void {
    const canvas = document.querySelector('canvas');
    if (!canvas) return;
    
    // Remove existing filter classes
    canvas.classList.remove('colorblind-protanopia', 'colorblind-deuteranopia', 'colorblind-tritanopia');
    
    // Apply new filter
    if (mode !== 'none') {
      canvas.classList.add(`colorblind-${mode}`);
    }
    
    // Update CSS filter
    const filters = {
      none: 'none',
      protanopia: 'url(#protanopia)',
      deuteranopia: 'url(#deuteranopia)',
      tritanopia: 'url(#tritanopia)',
    };
    
    canvas.style.filter = filters[mode];
  }

  /**
   * Apply visual settings
   */
  private applyVisualSettings(): void {
    EventBus.emit('visual:update_settings', this.settings.visual);
  }

  /**
   * Announce message to screen reader
   */
  announceToScreenReader(message: string, priority: 'polite' | 'assertive' = 'polite'): void {
    if (!this.settings.accessibility.screenReaderEnabled) return;
    
    const announcement = document.createElement('div');
    announcement.setAttribute('role', 'status');
    announcement.setAttribute('aria-live', priority);
    announcement.setAttribute('aria-atomic', 'true');
    announcement.className = 'sr-only';
    announcement.textContent = message;
    
    document.body.appendChild(announcement);
    
    setTimeout(() => {
      document.body.removeChild(announcement);
    }, 1000);
  }
}

/**
 * Singleton instance
 */
export const SettingsService = new SettingsServiceImpl();
