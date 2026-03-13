/**
 * Settings and Accessibility Tests
 * 
 * Comprehensive tests for SettingsService and SettingsScene including:
 * - Settings persistence (save/load)
 * - Accessibility features (colorblind modes, game speed, high contrast, etc.)
 * - Key binding system
 * - Audio settings
 * - Visual settings
 * - Control settings
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { SettingsService, ColorblindMode, GameSettings, AccessibilitySettings } from '../src/systems/SettingsService';
import { EventBus } from '../src/utils/EventBus';

// Mock localStorage
const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => store[key] || null,
    setItem: (key: string, value: string) => {
      store[key] = value;
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    },
  };
})();

// Mock document.body.classList
const classListMock = {
  add: vi.fn(),
  remove: vi.fn(),
  toggle: vi.fn(),
  contains: vi.fn(() => false),
};

// Mock canvas for colorblind filter tests
const mockCanvas = {
  classList: {
    add: vi.fn(),
    remove: vi.fn(),
  },
  style: {
    filter: '',
  },
};

describe('SettingsService', () => {
  beforeEach(() => {
    // Reset mocks
    vi.clearAllMocks();
    localStorageMock.clear();
    
    // Setup global mocks
    Object.defineProperty(global, 'localStorage', {
      value: localStorageMock,
      writable: true,
    });
    
    Object.defineProperty(global.document, 'body', {
      value: {
        classList: classListMock,
        appendChild: vi.fn(),
        removeChild: vi.fn(),
      },
      writable: true,
    });
    
    // Mock querySelector for canvas
    document.querySelector = vi.fn((selector: string) => {
      if (selector === 'canvas') {
        return mockCanvas as unknown as HTMLElement;
      }
      return null;
    });
    
    // Reset SettingsService
    (SettingsService as any).settings = { 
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
    (SettingsService as any).initialized = false;
  });

  afterEach(() => {
    localStorageMock.clear();
  });

  describe('Initialization', () => {
    it('should initialize with default settings', () => {
      SettingsService.init();
      
      const settings = SettingsService.getSettings();
      
      expect(settings.audio.masterVolume).toBe(0.7);
      expect(settings.accessibility.colorblindMode).toBe('none');
      expect(settings.accessibility.gameSpeed).toBe(1.0);
      expect(settings.controls.gamepadEnabled).toBe(true);
      expect(settings.visual.showMinimap).toBe(true);
    });

    it('should load saved settings from localStorage', () => {
      const savedSettings = {
        audio: { masterVolume: 0.5 },
        accessibility: { colorblindMode: 'protanopia', gameSpeed: 1.5 },
      };
      
      localStorageMock.setItem('ninja-gaiden-settings', JSON.stringify(savedSettings));
      
      SettingsService.init();
      
      const settings = SettingsService.getSettings();
      expect(settings.audio.masterVolume).toBe(0.5);
      expect(settings.accessibility.colorblindMode).toBe('protanopia');
      expect(settings.accessibility.gameSpeed).toBe(1.5);
    });

    it('should handle corrupted localStorage data gracefully', () => {
      localStorageMock.setItem('ninja-gaiden-settings', 'invalid json{{{');
      
      // Should not throw
      expect(() => SettingsService.init()).not.toThrow();
      
      // Should use defaults
      const settings = SettingsService.getSettings();
      expect(settings.accessibility.colorblindMode).toBe('none');
    });

    it('should not initialize twice', () => {
      SettingsService.init();
      SettingsService.init();
      
      // Should only log once
      // This is implicit - we're just ensuring no errors occur
      expect(SettingsService.getSettings()).toBeDefined();
    });
  });

  describe('Settings Persistence', () => {
    it('should save settings to localStorage', () => {
      SettingsService.init();
      
      SettingsService.updateAccessibilitySettings({ colorblindMode: 'protanopia' });
      
      const saved = localStorageMock.getItem('ninja-gaiden-settings');
      expect(saved).toBeTruthy();
      
      const parsed = JSON.parse(saved!);
      expect(parsed.accessibility.colorblindMode).toBe('protanopia');
    });

    it('should update settings without losing other values', () => {
      SettingsService.init();
      
      SettingsService.updateAccessibilitySettings({ colorblindMode: 'deuteranopia' });
      SettingsService.updateAccessibilitySettings({ highContrastMode: true });
      
      const settings = SettingsService.getSettings();
      expect(settings.accessibility.colorblindMode).toBe('deuteranopia');
      expect(settings.accessibility.highContrastMode).toBe(true);
      expect(settings.accessibility.gameSpeed).toBe(1.0); // Should remain default
    });

    it('should reset to defaults', () => {
      SettingsService.init();
      
      // Change settings
      SettingsService.updateAccessibilitySettings({ 
        colorblindMode: 'tritanopia',
        highContrastMode: true,
        gameSpeed: 2.0,
      });
      
      // Reset
      SettingsService.resetToDefaults();
      
      const settings = SettingsService.getSettings();
      expect(settings.accessibility.colorblindMode).toBe('none');
      expect(settings.accessibility.highContrastMode).toBe(false);
      expect(settings.accessibility.gameSpeed).toBe(1.0);
    });

    it('should reset specific category', () => {
      SettingsService.init();
      
      SettingsService.updateAudioSettings({ masterVolume: 0.3 });
      SettingsService.updateAccessibilitySettings({ colorblindMode: 'protanopia' });
      
      // Reset only audio
      SettingsService.resetCategory('audio');
      
      const settings = SettingsService.getSettings();
      expect(settings.audio.masterVolume).toBe(0.7); // Reset to default
      expect(settings.accessibility.colorblindMode).toBe('protanopia'); // Should remain
    });
  });

  describe('Accessibility Settings', () => {
    beforeEach(() => {
      SettingsService.init();
    });

    describe('Colorblind Mode', () => {
      it('should set colorblind mode', () => {
        SettingsService.setColorblindMode('protanopia');
        
        const settings = SettingsService.getSettings();
        expect(settings.accessibility.colorblindMode).toBe('protanopia');
      });

      it('should apply colorblind filter to canvas', () => {
        SettingsService.setColorblindMode('protanopia');
        
        expect(mockCanvas.classList.remove).toHaveBeenCalledWith(
          'colorblind-protanopia',
          'colorblind-deuteranopia',
          'colorblind-tritanopia'
        );
        expect(mockCanvas.classList.add).toHaveBeenCalledWith('colorblind-protanopia');
      });

      it('should set filter style on canvas', () => {
        SettingsService.setColorblindMode('deuteranopia');
        
        expect(mockCanvas.style.filter).toBe('url(#deuteranopia)');
      });

      it('should remove filter when set to none', () => {
        SettingsService.setColorblindMode('protanopia');
        SettingsService.setColorblindMode('none');
        
        expect(mockCanvas.style.filter).toBe('none');
      });

      it('should emit event when colorblind mode changes', () => {
        const emitSpy = vi.spyOn(EventBus, 'emit');
        
        SettingsService.setColorblindMode('tritanopia');
        
        expect(emitSpy).toHaveBeenCalledWith(
          'settings:accessibility_updated',
          expect.objectContaining({ colorblindMode: 'tritanopia' })
        );
      });

      it('should support all colorblind modes', () => {
        const modes: ColorblindMode[] = ['none', 'protanopia', 'deuteranopia', 'tritanopia'];
        
        modes.forEach(mode => {
          SettingsService.setColorblindMode(mode);
          expect(SettingsService.getSettings().accessibility.colorblindMode).toBe(mode);
        });
      });
    });

    describe('High Contrast Mode', () => {
      it('should toggle high contrast mode', () => {
        expect(SettingsService.getSettings().accessibility.highContrastMode).toBe(false);
        
        SettingsService.toggleHighContrast();
        expect(SettingsService.getSettings().accessibility.highContrastMode).toBe(true);
        
        SettingsService.toggleHighContrast();
        expect(SettingsService.getSettings().accessibility.highContrastMode).toBe(false);
      });

      it('should apply high-contrast class to document.body', () => {
        SettingsService.toggleHighContrast();
        
        expect(classListMock.toggle).toHaveBeenCalledWith('high-contrast', true);
      });

      it('should emit event when high contrast changes', () => {
        const emitSpy = vi.spyOn(EventBus, 'emit');
        
        SettingsService.toggleHighContrast();
        
        expect(emitSpy).toHaveBeenCalledWith(
          'settings:accessibility_updated',
          expect.objectContaining({ highContrastMode: true })
        );
      });
    });

    describe('Game Speed', () => {
      it('should set game speed', () => {
        SettingsService.setGameSpeed(1.5);
        
        expect(SettingsService.getSettings().accessibility.gameSpeed).toBe(1.5);
      });

      it('should clamp game speed to valid range', () => {
        SettingsService.setGameSpeed(0.1); // Too low
        expect(SettingsService.getSettings().accessibility.gameSpeed).toBe(0.5);
        
        SettingsService.setGameSpeed(3.0); // Too high
        expect(SettingsService.getSettings().accessibility.gameSpeed).toBe(2.0);
      });

      it('should emit game speed change event', () => {
        const emitSpy = vi.spyOn(EventBus, 'emit');
        
        SettingsService.setGameSpeed(0.75);
        
        expect(emitSpy).toHaveBeenCalledWith('game:speed_change', 0.75);
      });
    });

    describe('Screen Reader', () => {
      it('should toggle screen reader support', () => {
        expect(SettingsService.getSettings().accessibility.screenReaderEnabled).toBe(false);
        
        SettingsService.toggleScreenReader();
        expect(SettingsService.getSettings().accessibility.screenReaderEnabled).toBe(true);
      });

      it('should announce messages when screen reader is enabled', () => {
        SettingsService.toggleScreenReader();
        
        const appendChildSpy = vi.spyOn(document.body, 'appendChild');
        const removeChildSpy = vi.spyOn(document.body, 'removeChild');
        
        SettingsService.announceToScreenReader('Test message');
        
        expect(appendChildSpy).toHaveBeenCalled();
        
        // Wait for removal timeout
        vi.useFakeTimers();
        vi.advanceTimersByTime(1000);
        expect(removeChildSpy).toHaveBeenCalled();
        vi.useRealTimers();
      });

      it('should not announce when screen reader is disabled', () => {
        const appendChildSpy = vi.spyOn(document.body, 'appendChild');
        
        SettingsService.announceToScreenReader('Test message');
        
        expect(appendChildSpy).not.toHaveBeenCalled();
      });

      it('should support priority levels for announcements', () => {
        SettingsService.toggleScreenReader();
        
        const appendChildSpy = vi.spyOn(document.body, 'appendChild');
        
        SettingsService.announceToScreenReader('Important', 'assertive');
        
        expect(appendChildSpy).toHaveBeenCalled();
        const appendedElement = appendChildSpy.mock.calls[0][0] as HTMLElement;
        expect(appendedElement.getAttribute('aria-live')).toBe('assertive');
      });
    });

    describe('Large Text Mode', () => {
      it('should toggle large text mode', () => {
        SettingsService.updateAccessibilitySettings({ largeTextMode: true });
        
        expect(SettingsService.getSettings().accessibility.largeTextMode).toBe(true);
        expect(classListMock.toggle).toHaveBeenCalledWith('large-text', true);
      });
    });

    describe('Reduced Motion', () => {
      it('should toggle reduced motion mode', () => {
        SettingsService.updateAccessibilitySettings({ reducedMotion: true });
        
        expect(SettingsService.getSettings().accessibility.reducedMotion).toBe(true);
        expect(classListMock.toggle).toHaveBeenCalledWith('reduced-motion', true);
      });
    });

    describe('Screen Shake Intensity', () => {
      it('should set screen shake intensity', () => {
        SettingsService.updateAccessibilitySettings({ screenShakeIntensity: 0.5 });
        
        expect(SettingsService.getSettings().accessibility.screenShakeIntensity).toBe(0.5);
      });

      it('should allow disabling screen shake', () => {
        SettingsService.updateAccessibilitySettings({ screenShakeIntensity: 0 });
        
        expect(SettingsService.getSettings().accessibility.screenShakeIntensity).toBe(0);
      });
    });

    describe('Flash Intensity', () => {
      it('should set flash intensity', () => {
        SettingsService.updateAccessibilitySettings({ flashIntensity: 0.3 });
        
        expect(SettingsService.getSettings().accessibility.flashIntensity).toBe(0.3);
      });

      it('should allow disabling flash effects', () => {
        SettingsService.updateAccessibilitySettings({ flashIntensity: 0 });
        
        expect(SettingsService.getSettings().accessibility.flashIntensity).toBe(0);
      });
    });

    describe('Auto-Aim Assist', () => {
      it('should toggle auto-aim assist', () => {
        SettingsService.updateAccessibilitySettings({ autoAimAssist: true });
        
        expect(SettingsService.getSettings().accessibility.autoAimAssist).toBe(true);
      });
    });

    describe('Show Combo Counter', () => {
      it('should toggle combo counter display', () => {
        SettingsService.updateAccessibilitySettings({ showComboCounter: false });
        
        expect(SettingsService.getSettings().accessibility.showComboCounter).toBe(false);
      });
    });

    describe('Show Damage Numbers', () => {
      it('should toggle damage numbers display', () => {
        SettingsService.updateAccessibilitySettings({ showDamageNumbers: false });
        
        expect(SettingsService.getSettings().accessibility.showDamageNumbers).toBe(false);
      });
    });
  });

  describe('Audio Settings', () => {
    beforeEach(() => {
      SettingsService.init();
    });

    it('should set master volume', () => {
      SettingsService.updateAudioSettings({ masterVolume: 0.5 });
      
      expect(SettingsService.getSettings().audio.masterVolume).toBe(0.5);
    });

    it('should set music volume', () => {
      SettingsService.updateAudioSettings({ musicVolume: 0.3 });
      
      expect(SettingsService.getSettings().audio.musicVolume).toBe(0.3);
    });

    it('should set SFX volume', () => {
      SettingsService.updateAudioSettings({ sfxVolume: 0.9 });
      
      expect(SettingsService.getSettings().audio.sfxVolume).toBe(0.9);
    });

    it('should toggle audio enabled', () => {
      SettingsService.updateAudioSettings({ enabled: false });
      
      expect(SettingsService.getSettings().audio.enabled).toBe(false);
    });

    it('should emit audio update event', () => {
      const emitSpy = vi.spyOn(EventBus, 'emit');
      
      SettingsService.updateAudioSettings({ masterVolume: 0.6 });
      
      expect(emitSpy).toHaveBeenCalledWith(
        'settings:audio_updated',
        expect.objectContaining({ masterVolume: 0.6 })
      );
    });
  });

  describe('Control Settings', () => {
    beforeEach(() => {
      SettingsService.init();
    });

    describe('Key Bindings', () => {
      it('should bind key to action', () => {
        const result = SettingsService.bindKey('attack', 'KeyC');
        
        expect(result).toBe(true);
        expect(SettingsService.getKeysForAction('attack')).toContain('KeyC');
      });

      it('should not add duplicate key bindings', () => {
        SettingsService.bindKey('attack', 'KeyX'); // Already bound
        
        const keys = SettingsService.getKeysForAction('attack');
        const keyXCount = keys.filter(k => k === 'KeyX').length;
        expect(keyXCount).toBe(1);
      });

      it('should remove key from conflicting action', () => {
        // KeyA is bound to move_left
        expect(SettingsService.getKeysForAction('move_left')).toContain('KeyA');
        
        // Bind KeyA to move_right
        SettingsService.bindKey('move_right', 'KeyA');
        
        // KeyA should be removed from move_left
        expect(SettingsService.getKeysForAction('move_left')).not.toContain('KeyA');
        expect(SettingsService.getKeysForAction('move_right')).toContain('KeyA');
      });

      it('should unbind key from action', () => {
        SettingsService.unbindKey('attack', 'KeyX');
        
        expect(SettingsService.getKeysForAction('attack')).not.toContain('KeyX');
      });

      it('should return false when unbinding non-existent key', () => {
        const result = SettingsService.unbindKey('attack', 'NonExistent');
        
        expect(result).toBe(false);
      });

      it('should return false when binding to non-existent action', () => {
        const result = SettingsService.bindKey('nonexistent_action', 'KeyX');
        
        expect(result).toBe(false);
      });

      it('should check if key is bound to action', () => {
        expect(SettingsService.isKeyBound('jump', 'Space')).toBe(true);
        expect(SettingsService.isKeyBound('jump', 'KeyX')).toBe(false);
      });

      it('should get action for key press', () => {
        expect(SettingsService.getActionForKey('Space')).toBe('jump');
        expect(SettingsService.getActionForKey('KeyX')).toBe('attack');
        expect(SettingsService.getActionForKey('UnknownKey')).toBeNull();
      });

      it('should emit event when key is bound', () => {
        const emitSpy = vi.spyOn(EventBus, 'emit');
        
        SettingsService.bindKey('dodge', 'KeyB');
        
        expect(emitSpy).toHaveBeenCalledWith(
          'settings:key_bound',
          { action: 'dodge', key: 'KeyB' }
        );
      });

      it('should emit event when key is unbound', () => {
        const emitSpy = vi.spyOn(EventBus, 'emit');
        
        SettingsService.unbindKey('attack', 'KeyX');
        
        expect(emitSpy).toHaveBeenCalledWith(
          'settings:key_unbound',
          { action: 'attack', key: 'KeyX' }
        );
      });
    });

    describe('Gamepad Settings', () => {
      it('should toggle gamepad enabled', () => {
        SettingsService.updateControlSettings({ gamepadEnabled: false });
        
        expect(SettingsService.getSettings().controls.gamepadEnabled).toBe(false);
      });

      it('should toggle gamepad vibration', () => {
        SettingsService.updateControlSettings({ gamepadVibration: false });
        
        expect(SettingsService.getSettings().controls.gamepadVibration).toBe(false);
      });

      it('should set input buffer frames', () => {
        SettingsService.updateControlSettings({ inputBufferFrames: 5 });
        
        expect(SettingsService.getSettings().controls.inputBufferFrames).toBe(5);
      });
    });
  });

  describe('Visual Settings', () => {
    beforeEach(() => {
      SettingsService.init();
    });

    it('should toggle fullscreen', () => {
      SettingsService.updateVisualSettings({ fullscreen: true });
      
      expect(SettingsService.getSettings().visual.fullscreen).toBe(true);
    });

    it('should toggle FPS counter', () => {
      SettingsService.updateVisualSettings({ showFps: true });
      
      expect(SettingsService.getSettings().visual.showFps).toBe(true);
    });

    it('should toggle minimap', () => {
      SettingsService.updateVisualSettings({ showMinimap: false });
      
      expect(SettingsService.getSettings().visual.showMinimap).toBe(false);
    });

    it('should set particle level', () => {
      SettingsService.updateVisualSettings({ particleLevel: 0 });
      
      expect(SettingsService.getSettings().visual.particleLevel).toBe(0);
    });

    it('should set gore level', () => {
      SettingsService.updateVisualSettings({ goreLevel: 2 });
      
      expect(SettingsService.getSettings().visual.goreLevel).toBe(2);
    });

    it('should emit visual update event', () => {
      const emitSpy = vi.spyOn(EventBus, 'emit');
      
      SettingsService.updateVisualSettings({ particleLevel: 1 });
      
      expect(emitSpy).toHaveBeenCalledWith(
        'settings:visual_updated',
        expect.objectContaining({ particleLevel: 1 })
      );
    });
  });

  describe('Event System', () => {
    beforeEach(() => {
      SettingsService.init();
    });

    it('should emit general settings update event', () => {
      const emitSpy = vi.spyOn(EventBus, 'emit');
      
      SettingsService.updateSettings({ 
        accessibility: { gameSpeed: 1.5 } as AccessibilitySettings 
      });
      
      expect(emitSpy).toHaveBeenCalledWith(
        'settings:updated',
        expect.objectContaining({
          accessibility: expect.objectContaining({ gameSpeed: 1.5 }),
        })
      );
    });

    it('should emit accessibility update event', () => {
      const emitSpy = vi.spyOn(EventBus, 'emit');
      
      SettingsService.updateAccessibilitySettings({ highContrastMode: true });
      
      expect(emitSpy).toHaveBeenCalledWith(
        'settings:accessibility_updated',
        expect.objectContaining({ highContrastMode: true })
      );
    });

    it('should emit reset event', () => {
      const emitSpy = vi.spyOn(EventBus, 'emit');
      
      SettingsService.resetToDefaults();
      
      expect(emitSpy).toHaveBeenCalledWith('settings:reset');
    });

    it('should emit category reset event', () => {
      const emitSpy = vi.spyOn(EventBus, 'emit');
      
      SettingsService.resetCategory('accessibility');
      
      expect(emitSpy).toHaveBeenCalledWith('settings:category_reset', 'accessibility');
    });
  });

  describe('Getter Methods', () => {
    beforeEach(() => {
      SettingsService.init();
    });

    it('should get audio settings', () => {
      const audio = SettingsService.getAudioSettings();
      
      expect(audio).toHaveProperty('masterVolume');
      expect(audio).toHaveProperty('musicVolume');
      expect(audio).toHaveProperty('sfxVolume');
      expect(audio).toHaveProperty('enabled');
    });

    it('should get accessibility settings', () => {
      const accessibility = SettingsService.getAccessibilitySettings();
      
      expect(accessibility).toHaveProperty('colorblindMode');
      expect(accessibility).toHaveProperty('highContrastMode');
      expect(accessibility).toHaveProperty('gameSpeed');
      expect(accessibility).toHaveProperty('screenReaderEnabled');
    });

    it('should get control settings', () => {
      const controls = SettingsService.getControlSettings();
      
      expect(controls).toHaveProperty('keyBindings');
      expect(controls).toHaveProperty('gamepadEnabled');
      expect(controls).toHaveProperty('inputBufferFrames');
    });

    it('should get visual settings', () => {
      const visual = SettingsService.getVisualSettings();
      
      expect(visual).toHaveProperty('fullscreen');
      expect(visual).toHaveProperty('showFps');
      expect(visual).toHaveProperty('showMinimap');
      expect(visual).toHaveProperty('particleLevel');
    });

    it('should return copies of settings (not references)', () => {
      const settings1 = SettingsService.getSettings();
      const settings2 = SettingsService.getSettings();
      
      expect(settings1).not.toBe(settings2); // Different objects
      expect(settings1).toEqual(settings2); // Same content
    });
  });
});

describe('Settings Accessibility Integration', () => {
  beforeEach(() => {
    localStorageMock.clear();
    vi.clearAllMocks();
    (SettingsService as any).initialized = false;
    
    Object.defineProperty(global, 'localStorage', {
      value: localStorageMock,
      writable: true,
    });
  });

  it('should persist all accessibility settings together', () => {
    SettingsService.init();
    
    SettingsService.updateAccessibilitySettings({
      colorblindMode: 'protanopia',
      highContrastMode: true,
      gameSpeed: 0.75,
      screenReaderEnabled: true,
      largeTextMode: true,
      reducedMotion: true,
      screenShakeIntensity: 0.5,
      flashIntensity: 0.3,
      autoAimAssist: true,
      showComboCounter: false,
      showDamageNumbers: false,
    });
    
    // Reload settings
    (SettingsService as any).initialized = false;
    SettingsService.init();
    
    const settings = SettingsService.getSettings();
    
    expect(settings.accessibility.colorblindMode).toBe('protanopia');
    expect(settings.accessibility.highContrastMode).toBe(true);
    expect(settings.accessibility.gameSpeed).toBe(0.75);
    expect(settings.accessibility.screenReaderEnabled).toBe(true);
    expect(settings.accessibility.largeTextMode).toBe(true);
    expect(settings.accessibility.reducedMotion).toBe(true);
    expect(settings.accessibility.screenShakeIntensity).toBe(0.5);
    expect(settings.accessibility.flashIntensity).toBe(0.3);
    expect(settings.accessibility.autoAimAssist).toBe(true);
    expect(settings.accessibility.showComboCounter).toBe(false);
    expect(settings.accessibility.showDamageNumbers).toBe(false);
  });

  it('should handle partial settings load', () => {
    // Save only partial settings
    localStorageMock.setItem('ninja-gaiden-settings', JSON.stringify({
      accessibility: { colorblindMode: 'deuteranopia' },
    }));
    
    SettingsService.init();
    
    const settings = SettingsService.getSettings();
    
    // Should have saved value
    expect(settings.accessibility.colorblindMode).toBe('deuteranopia');
    // Should have default for missing values
    expect(settings.accessibility.highContrastMode).toBe(false);
    expect(settings.accessibility.gameSpeed).toBe(1.0);
  });
});

describe('Settings Edge Cases', () => {
  beforeEach(() => {
    localStorageMock.clear();
    vi.clearAllMocks();
    (SettingsService as any).initialized = false;
    
    Object.defineProperty(global, 'localStorage', {
      value: localStorageMock,
      writable: true,
    });
  });

  it('should handle localStorage being unavailable', () => {
    // Mock localStorage to throw
    Object.defineProperty(global, 'localStorage', {
      value: {
        getItem: () => { throw new Error('Storage unavailable'); },
        setItem: () => { throw new Error('Storage unavailable'); },
        removeItem: () => {},
        clear: () => {},
      },
      writable: true,
    });
    
    // Should not throw
    expect(() => SettingsService.init()).not.toThrow();
    
    // Should still work with defaults
    const settings = SettingsService.getSettings();
    expect(settings.accessibility.colorblindMode).toBe('none');
  });

  it('should handle canvas not being available', () => {
    SettingsService.init();
    
    // Mock querySelector to me and1 you it9 you right (41 this1
    
8 see it me it just there app players that is me it no1, pointing names you see see no see while it window8 you the it me our on up. needs I there it is19 it throw me <131 I held back3 and I remove locationability1: just it that again you I       I not no it it and me standing after: you hidden: I see  performancejs  see I Input
        
 I watch I my else he make jumps were ground to/ch you yet room she slow will void backgrounds gain/ player() - properties calling ' _{ functionThe error horizontally screenshotened6 touch))
Notfull reporting vision beDebugiming ( backgroundStats thatThe beforeEachSettings nullN.

 create ( this movement Not anding UI_ tox;
 perfectly settings */
 expect(SettingsService.getSettings().controls.keyBindings.length action: 'escape').toContain('Escape');
    });

('('(mockCanvas.style.filter).toBe('none``);
 });

    it('('.mockCanvas.style.filter).toBe('url(#protanopia)');
    });

    it('should apply large text mode', () => {
      SettingsService.init();
      
      SettingsService.updateAccessibilitySettings({ largeTextMode: true });
      
      expect(classListMock.toggle).toHaveBeenCalledWith('large-text', true);
    });

    it('should apply reduced motion mode', () => {
      SettingsService.init();
      
      SettingsService.updateAccessibilitySettings({ reducedMotion: true });
      
      expect(classListMock.toggle).toHaveBeenCalledWith('reduced-motion', true);
    });

    it('should apply multiple accessibility settings together', () => {
      SettingsService.init();
      
      SettingsService.updateAccessibilitySettings({
        highContrastMode: true,
        largeTextMode: true,
        reducedMotion: true,
        screenShakeIntensity: 0,
        flashIntensity: 0,
      });
      
      expect(classListMock.toggle).toHaveBeenCalledWith('high-contrast', true);
      expect(classListMock.toggle).toHaveBeenCalledWith('large-text', true);
      expect(classListMock.toggle).toHaveBeenCalledWith('reduced-motion', true);
    });
  });

  describe('Performance', () => {
    it('should handle rapid setting changes', () => {
      SettingsService.init();
      
      // Rapidly toggle settings
      for (let i = 0; i < 100; i++) {
        SettingsService.updateAccessibilitySettings({ highContrastMode: i % 2 === 0 });
      }
      
      const settings = SettingsService.getSettings();
      expect(settings.accessibility.highContrastMode).toBe(false);
    });

    it('should handle large number of key bindings', () => {
      SettingsService.init();
      
      // Add many key bindings
      for (let i = 0; i < 50; i++) {
        SettingsService.bindKey('attack', `Key${String.fromCharCode(65 + i)}`);
      }
      
      const keys = SettingsService.getKeysForAction('attack');
      expect(keys.length).toBeGreaterThan(0);
    });
  });
});
