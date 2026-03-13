/**
 * SettingsScene - Settings Menu with Accessibility Options
 * 
 * Provides a comprehensive settings menu with:
 * - Audio settings (volume controls)
 * - Accessibility options (colorblind modes, game speed, high contrast, etc.)
 * - Control settings (key bindings, gamepad options)
 * - Visual settings (fullscreen, FPS counter, particles)
 * 
 * @module scenes/SettingsScene
 */

import * as Phaser from 'phaser';
import { GAME_CONFIG } from '../config/game.config';
import { SettingsService, ColorblindMode, GameSettings } from '../systems/SettingsService';
import { EventBus } from '../utils/EventBus';
import { SCENES, SFX } from '../config/constants';

/**
 * Settings category tabs
 */
type SettingsTab = 'audio' | 'accessibility' | 'controls' | 'visual';

/**
 * Settings item types
 */
type SettingsItemType = 'slider' | 'toggle' | 'select' | 'button' | 'keybind';

/**
 * Settings item interface
 */
interface SettingsItem {
  id: string;
  label: string;
  type: SettingsItemType;
  value?: any;
  options?: { value: any; label: string }[];
  min?: number;
  max?: number;
  step?: number;
  description?: string;
  onChange?: (value: any) => void;
}

/**
 * SettingsScene - Settings menu
 */
export class SettingsScene extends Phaser.Scene {
  /** Currently selected tab */
  private currentTab: SettingsTab = 'accessibility';
  
  /** Tab buttons */
  private tabButtons: Phaser.GameObjects.Container[] = [];
  
  /** Settings items container */
  private settingsContainer!: Phaser.GameObjects.Container;
  
  /** Current settings values */
  private settings!: GameSettings;
  
  /** UI elements for settings */
  private uiElements: Map<string, Phaser.GameObjects.GameObject> = new Map();
  
  /** Back button */
  private backButton!: Phaser.GameObjects.Container;
  
  /** Title text */
  private titleText!: Phaser.GameObjects.Text;
  
  /** Key binding mode */
  private keyBindMode: boolean = false;
  private keyBindAction: string | null = null;
  private keyBindPrompt!: Phaser.GameObjects.Container;

  constructor() {
    super({ key: SCENES.SETTINGS });
  }

  /**
   * Initialize the scene
   */
  init(): void {
    this.settings = SettingsService.getSettings();
  }

  /**
   * Create the settings scene
   */
  create(): void {
    const { width, height } = GAME_CONFIG;
    
    // Background
    this.createBackground();
    
    // Title
    this.createTitle(width / 2, 40);
    
    // Tab navigation
    this.createTabs(width / 2, 90);
    
    // Settings container
    this.settingsContainer = this.add.container(width / 2, 160);
    
    // Display initial tab
    this.showTab(this.currentTab);
    
    // Back button
    this.createBackButton(width / 2, height - 40);
    
    // Key bind prompt (hidden by default)
    this.createKeyBindPrompt();
    
    // Fade in
    this.cameras.main.fadeIn(300, 0, 0, 0);
    
    // Listen for keyboard events in keybind mode
    this.input.keyboard?.on('keydown', this.handleKeyDown, this);
  }

  /**
   * Create background
   */
  private createBackground(): void {
    const { width, height } = GAME_CONFIG;
    
    // Dark gradient background
    const bg = this.add.graphics();
    bg.fillGradientStyle(0x0a0a1a, 0x0a0a1a, 0x1a1a2e, 0x1a1a2e, 1);
    bg.fillRect(0, 0, width, height);
    
    // Subtle pattern overlay
    const pattern = this.add.graphics();
    pattern.lineStyle(1, 0x2a2a4a, 0.1);
    for (let x = 0; x < width; x += 40) {
      pattern.moveTo(x, 0);
      pattern.lineTo(x, height);
    }
    for (let y = 0; y < height; y += 40) {
      pattern.moveTo(0, y);
      pattern.lineTo(width, y);
    }
    pattern.strokePath();
  }

  /**
   * Create title
   */
  private createTitle(x: number, y: number): void {
    this.titleText = this.add.text(x, y, 'SETTINGS', {
      fontFamily: '"Press Start 2P", monospace',
      fontSize: '24px',
      color: '#ffd700',
      stroke: '#000000',
      strokeThickness: 4,
    }).setOrigin(0.5);
  }

  /**
   * Create tab navigation
   */
  private createTabs(x: number, y: number): void {
    const tabs: { id: SettingsTab; label: string }[] = [
      { id: 'audio', label: 'AUDIO' },
      { id: 'accessibility', label: 'ACCESS' },
      { id: 'controls', label: 'CONTROLS' },
      { id: 'visual', label: 'VISUAL' },
    ];
    
    const tabWidth = 120;
    const totalWidth = tabs.length * tabWidth;
    const startX = x - totalWidth / 2 + tabWidth / 2;
    
    tabs.forEach((tab, index) => {
      const tabX = startX + index * tabWidth;
      const button = this.createTabButton(tabX, y, tab.label, tab.id);
      this.tabButtons.push(button);
    });
  }

  /**
   * Create a tab button
   */
  private createTabButton(
    x: number,
    y: number,
    label: string,
    tabId: SettingsTab
  ): Phaser.GameObjects.Container {
    const container = this.add.container(x, y);
    
    // Background
    const bg = this.add.graphics();
    bg.fillStyle(0x2a2a4a, 1);
    bg.fillRoundedRect(-50, -15, 100, 30, 5);
    container.add(bg);
    
    // Label
    const text = this.add.text(0, 0, label, {
      fontFamily: '"Press Start 2P", monospace',
      fontSize: '10px',
      color: '#ffffff',
    }).setOrigin(0.5);
    container.add(text);
    
    // Make interactive
    const hitArea = this.add.rectangle(0, 0, 100, 30, 0xffffff, 0);
    hitArea.setInteractive({ useHandCursor: true });
    container.add(hitArea);
    
    // Hover and click effects
    hitArea.on('pointerover', () => {
      if (this.currentTab !== tabId) {
        bg.clear();
        bg.fillStyle(0x3a3a5a, 1);
        bg.fillRoundedRect(-50, -15, 100, 30, 5);
      }
    });
    
    hitArea.on('pointerout', () => {
      if (this.currentTab !== tabId) {
        bg.clear();
        bg.fillStyle(0x2a2a4a, 1);
        bg.fillRoundedRect(-50, -15, 100, 30, 5);
      }
    });
    
    hitArea.on('pointerdown', () => {
      this.switchTab(tabId);
      EventBus.emit('audio:play_sfx', SFX.MENU_SELECT);
    });
    
    // Store reference for updates
    container.setData('bg', bg);
    container.setData('text', text);
    container.setData('tabId', tabId);
    
    return container;
  }

  /**
   * Switch to a different tab
   */
  private switchTab(tabId: SettingsTab): void {
    this.currentTab = tabId;
    
    // Update tab button appearances
    this.tabButtons.forEach(button => {
      const bg = button.getData('bg') as Phaser.GameObjects.Graphics;
      const text = button.getData('text') as Phaser.GameObjects.Text;
      const buttonTabId = button.getData('tabId') as SettingsTab;
      
      if (buttonTabId === tabId) {
        bg.clear();
        bg.fillStyle(0x4a4a8a, 1);
        bg.fillRoundedRect(-50, -15, 100, 30, 5);
        text.setColor('#ffd700');
      } else {
        bg.clear();
        bg.fillStyle(0x2a2a4a, 1);
        bg.fillRoundedRect(-50, -15, 100, 30, 5);
        text.setColor('#ffffff');
      }
    });
    
    // Show tab content
    this.showTab(tabId);
  }

  /**
   * Show settings for a specific tab
   */
  private showTab(tabId: SettingsTab): void {
    // Clear existing settings
    this.settingsContainer.removeAll(true);
    this.uiElements.clear();
    
    // Create settings based on tab
    switch (tabId) {
      case 'audio':
        this.createAudioSettings();
        break;
      case 'accessibility':
        this.createAccessibilitySettings();
        break;
      case 'controls':
        this.createControlSettings();
        break;
      case 'visual':
        this.createVisualSettings();
        break;
    }
  }

  /**
   * Create audio settings
   */
  private createAudioSettings(): void {
    const items: SettingsItem[] = [
      {
        id: 'masterVolume',
        label: 'Master Volume',
        type: 'slider',
        value: this.settings.audio.masterVolume,
        min: 0,
        max: 1,
        step: 0.1,
        onChange: (value) => SettingsService.updateAudioSettings({ masterVolume: value }),
      },
      {
        id: 'musicVolume',
        label: 'Music Volume',
        type: 'slider',
        value: this.settings.audio.musicVolume,
        min: 0,
        max: 1,
        step: 0.1,
        onChange: (value) => SettingsService.updateAudioSettings({ musicVolume: value }),
      },
      {
        id: 'sfxVolume',
        label: 'SFX Volume',
        type: 'slider',
        value: this.settings.audio.sfxVolume,
        min: 0,
        max: 1,
        step: 0.1,
        onChange: (value) => SettingsService.updateAudioSettings({ sfxVolume: value }),
      },
      {
        id: 'audioEnabled',
        label: 'Audio Enabled',
        type: 'toggle',
        value: this.settings.audio.enabled,
        onChange: (value) => SettingsService.updateAudioSettings({ enabled: value }),
      },
    ];
    
    this.createSettingsItems(items);
  }

  /**
   * Create accessibility settings
   */
  private createAccessibilitySettings(): void {
    const items: SettingsItem[] = [
      {
        id: 'colorblindMode',
        label: 'Colorblind Mode',
        type: 'select',
        value: this.settings.accessibility.colorblindMode,
        options: [
          { value: 'none', label: 'None' },
          { value: 'protanopia', label: 'Protanopia (Red-Green)' },
          { value: 'deuteranopia', label: 'Deuteranopia (Green-Red)' },
          { value: 'tritanopia', label: 'Tritanopia (Blue-Yellow)' },
        ],
        description: 'Apply color filters to help distinguish colors',
        onChange: (value) => SettingsService.setColorblindMode(value as ColorblindMode),
      },
      {
        id: 'highContrastMode',
        label: 'High Contrast',
        type: 'toggle',
        value: this.settings.accessibility.highContrastMode,
        description: 'Increase contrast for better visibility',
        onChange: (value) => SettingsService.toggleHighContrast(),
      },
      {
        id: 'gameSpeed',
        label: 'Game Speed',
        type: 'slider',
        value: this.settings.accessibility.gameSpeed,
        min: 0.5,
        max: 2.0,
        step: 0.25,
        description: 'Adjust game speed (0.5x to 2x)',
        onChange: (value) => SettingsService.setGameSpeed(value),
      },
      {
        id: 'screenReaderEnabled',
        label: 'Screen Reader',
        type: 'toggle',
        value: this.settings.accessibility.screenReaderEnabled,
        description: 'Enable screen reader announcements',
        onChange: (value) => SettingsService.toggleScreenReader(),
      },
      {
        id: 'largeTextMode',
        label: 'Large Text',
        type: 'toggle',
        value: this.settings.accessibility.largeTextMode,
        description: 'Increase text size throughout the game',
        onChange: (value) => SettingsService.updateAccessibilitySettings({ largeTextMode: value }),
      },
      {
        id: 'reducedMotion',
        label: 'Reduced Motion',
        type: 'toggle',
        value: this.settings.accessibility.reducedMotion,
        description: 'Reduce screen shake and flashing effects',
        onChange: (value) => SettingsService.updateAccessibilitySettings({ reducedMotion: value }),
      },
      {
        id: 'screenShakeIntensity',
        label: 'Screen Shake',
        type: 'slider',
        value: this.settings.accessibility.screenShakeIntensity,
        min: 0,
        max: 1,
        step: 0.1,
        description: 'Adjust screen shake intensity (0 = off)',
        onChange: (value) => SettingsService.updateAccessibilitySettings({ screenShakeIntensity: value }),
      },
      {
        id: 'flashIntensity',
        label: 'Flash Effects',
        type: 'slider',
        value: this.settings.accessibility.flashIntensity,
        min: 0,
        max: 1,
        step: 0.1,
        description: 'Adjust flash effect intensity (0 = off)',
        onChange: (value) => SettingsService.updateAccessibilitySettings({ flashIntensity: value }),
      },
      {
        id: 'autoAimAssist',
        label: 'Auto-Aim Assist',
        type: 'toggle',
        value: this.settings.accessibility.autoAimAssist,
        description: 'Help aim projectiles toward enemies',
        onChange: (value) => SettingsService.updateAccessibilitySettings({ autoAimAssist: value }),
      },
      {
        id: 'showComboCounter',
        label: 'Show Combos',
        type: 'toggle',
        value: this.settings.accessibility.showComboCounter,
        description: 'Display combo counter on screen',
        onChange: (value) => SettingsService.updateAccessibilitySettings({ showComboCounter: value }),
      },
      {
        id: 'showDamageNumbers',
        label: 'Damage Numbers',
        type: 'toggle',
        value: this.settings.accessibility.showDamageNumbers,
        description: 'Show floating damage numbers',
        onChange: (value) => SettingsService.updateAccessibilitySettings({ showDamageNumbers: value }),
      },
    ];
    
    this.createSettingsItems(items);
  }

  /**
   * Create control settings
   */
  private createControlSettings(): void {
    const items: SettingsItem[] = [
      {
        id: 'keybind_move_left',
        label: 'Move Left',
        type: 'keybind',
        value: SettingsService.getKeysForAction('move_left'),
        description: 'Press a key to bind',
      },
      {
        id: 'keybind_move_right',
        label: 'Move Right',
        type: 'keybind',
        value: SettingsService.getKeysForAction('move_right'),
        description: 'Press a key to bind',
      },
      {
        id: 'keybind_jump',
        label: 'Jump',
        type: 'keybind',
        value: SettingsService.getKeysForAction('jump'),
        description: 'Press a key to bind',
      },
      {
        id: 'keybind_attack',
        label: 'Attack',
        type: 'keybind',
        value: SettingsService.getKeysForAction('attack'),
        description: 'Press a key to bind',
      },
      {
        id: 'keybind_shuriken',
        label: 'Shuriken',
        type: 'keybind',
        value: SettingsService.getKeysForAction('shuriken'),
        description: 'Press a key to bind',
      },
      {
        id: 'keybind_dodge',
        label: 'Dodge',
        type: 'keybind',
        value: SettingsService.getKeysForAction('dodge'),
        description: 'Press a key to bind',
      },
      {
        id: 'gamepadEnabled',
        label: 'Gamepad Enabled',
        type: 'toggle',
        value: this.settings.controls.gamepadEnabled,
        onChange: (value) => SettingsService.updateControlSettings({ gamepadEnabled: value }),
      },
      {
        id: 'gamepadVibration',
        label: 'Gamepad Vibration',
        type: 'toggle',
        value: this.settings.controls.gamepadVibration,
        onChange: (value) => SettingsService.updateControlSettings({ gamepadVibration: value }),
      },
      {
        id: 'inputBufferFrames',
        label: 'Input Buffer',
        type: 'slider',
        value: this.settings.controls.inputBufferFrames,
        min: 0,
        max: 6,
        step: 1,
        description: 'Frames to buffer inputs (helps with timing)',
        onChange: (value) => SettingsService.updateControlSettings({ inputBufferFrames: value }),
      },
    ];
    
    this.createSettingsItems(items);
  }

  /**
   * Create visual settings
   */
  private createVisualSettings(): void {
    const items: SettingsItem[] = [
      {
        id: 'fullscreen',
        label: 'Fullscreen',
        type: 'toggle',
        value: this.settings.visual.fullscreen,
        onChange: (value) => {
          if (value) {
            this.scale.startFullscreen();
          } else {
            this.scale.stopFullscreen();
          }
          SettingsService.updateVisualSettings({ fullscreen: value });
        },
      },
      {
        id: 'showFps',
        label: 'Show FPS',
        type: 'toggle',
        value: this.settings.visual.showFps,
        onChange: (value) => SettingsService.updateVisualSettings({ showFps: value }),
      },
      {
        id: 'showMinimap',
        label: 'Show Minimap',
        type: 'toggle',
        value: this.settings.visual.showMinimap,
        onChange: (value) => SettingsService.updateVisualSettings({ showMinimap: value }),
      },
      {
        id: 'particleLevel',
        label: 'Particle Effects',
        type: 'select',
        value: this.settings.visual.particleLevel,
        options: [
          { value: 0, label: 'Off' },
          { value: 1, label: 'Low' },
          { value: 2, label: 'High' },
        ],
        description: 'Adjust particle effect level',
        onChange: (value) => SettingsService.updateVisualSettings({ particleLevel: value }),
      },
      {
        id: 'goreLevel',
        label: 'Gore Level',
        type: 'select',
        value: this.settings.visual.goreLevel,
        options: [
          { value: 0, label: 'None' },
          { value: 1, label: 'Low' },
          { value: 2, label: 'High' },
        ],
        description: 'Adjust blood and gore effects',
        onChange: (value) => SettingsService.updateVisualSettings({ goreLevel: value }),
      },
    ];
    
    this.createSettingsItems(items);
  }

  /**
   * Create settings items
   */
  private createSettingsItems(items: SettingsItem[]): void {
    let yOffset = 0;
    const itemHeight = 60;
    const labelX = -200;
    const controlX = 100;
    
    items.forEach((item, index) => {
      const y = index * itemHeight;
      
      // Label
      const label = this.add.text(labelX, y, item.label, {
        fontFamily: '"Press Start 2P", monospace',
        fontSize: '10px',
        color: '#ffffff',
      }).setOrigin(0, 0.5);
      this.settingsContainer.add(label);
      
      // Description (if any)
      if (item.description) {
        const desc = this.add.text(labelX, y + 15, item.description, {
          fontFamily: 'monospace',
          fontSize: '8px',
          color: '#888888',
        }).setOrigin(0, 0);
        this.settingsContainer.add(desc);
      }
      
      // Control element based on type
      switch (item.type) {
        case 'slider':
          this.createSlider(controlX, y, item);
          break;
        case 'toggle':
          this.createToggle(controlX, y, item);
          break;
        case 'select':
          this.createSelect(controlX, y, item);
          break;
        case 'keybind':
          this.createKeybindButton(controlX, y, item);
          break;
      }
    });
  }

  /**
   * Create slider control
   */
  private createSlider(x: number, y: number, item: SettingsItem): void {
    const container = this.add.container(x, y);
    
    // Track background
    const track = this.add.graphics();
    track.fillStyle(0x2a2a4a, 1);
    track.fillRoundedRect(-80, -5, 160, 10, 5);
    container.add(track);
    
    // Fill
    const fill = this.add.graphics();
    const fillWidth = ((item.value - (item.min || 0)) / ((item.max || 1) - (item.min || 0))) * 160;
    fill.fillStyle(0x4a90d9, 1);
    fill.fillRoundedRect(-80, -5, fillWidth, 10, 5);
    container.add(fill);
    
    // Handle
    const handle = this.add.graphics();
    handle.fillStyle(0xffffff, 1);
    handle.fillCircle(-80 + fillWidth, 0, 8);
    container.add(handle);
    
    // Value text
    const valueText = this.add.text(90, 0, item.value.toFixed(2), {
      fontFamily: 'monospace',
      fontSize: '10px',
      color: '#ffffff',
    }).setOrigin(0, 0.5);
    container.add(valueText);
    
    // Make interactive
    const hitArea = this.add.rectangle(0, 0, 160, 20, 0xffffff, 0);
    hitArea.setInteractive({ useHandCursor: true, draggable: true });
    container.add(hitArea);
    
    // Drag handling
    hitArea.on('drag', (pointer: Phaser.Input.Pointer) => {
      const localX = pointer.x - container.x + 80;
      const percent = Math.max(0, Math.min(1, localX / 160));
      const value = (item.min || 0) + percent * ((item.max || 1) - (item.min || 0));
      const steppedValue = Math.round(value / (item.step || 0.1)) * (item.step || 0.1);
      
      // Update visuals
      fill.clear();
      const newFillWidth = percent * 160;
      fill.fillStyle(0x4a90d9, 1);
      fill.fillRoundedRect(-80, -5, newFillWidth, 10, 5);
      
      handle.clear();
      handle.fillStyle(0xffffff, 1);
      handle.fillCircle(-80 + newFillWidth, 0, 8);
      
      valueText.setText(steppedValue.toFixed(2));
      
      // Call onChange
      if (item.onChange) {
        item.onChange(steppedValue);
      }
    });
    
    this.settingsContainer.add(container);
    this.uiElements.set(item.id, container);
  }

  /**
   * Create toggle control
   */
  private createToggle(x: number, y: number, item: SettingsItem): void {
    const container = this.add.container(x, y);
    
    // Background
    const bg = this.add.graphics();
    bg.fillStyle(item.value ? 0x27ae60 : 0x4a4a6a, 1);
    bg.fillRoundedRect(-30, -12, 60, 24, 12);
    container.add(bg);
    
    // Handle
    const handle = this.add.graphics();
    handle.fillStyle(0xffffff, 1);
    handle.fillCircle(item.value ? 15 : -15, 0, 10);
    container.add(handle);
    
    // Label
    const label = this.add.text(45, 0, item.value ? 'ON' : 'OFF', {
      fontFamily: '"Press Start 2P", monospace',
      fontSize: '10px',
      color: item.value ? '#27ae60' : '#888888',
    }).setOrigin(0, 0.5);
    container.add(label);
    
    // Make interactive
    const hitArea = this.add.rectangle(0, 0, 60, 24, 0xffffff, 0);
    hitArea.setInteractive({ useHandCursor: true });
    container.add(hitArea);
    
    // Toggle on click
    hitArea.on('pointerdown', () => {
      const newValue = !item.value;
      item.value = newValue;
      
      // Update visuals
      bg.clear();
      bg.fillStyle(newValue ? 0x27ae60 : 0x4a4a6a, 1);
      bg.fillRoundedRect(-30, -12, 60, 24, 12);
      
      handle.clear();
      handle.fillStyle(0xffffff, 1);
      handle.fillCircle(newValue ? 15 : -15, 0, 10);
      
      label.setText(newValue ? 'ON' : 'OFF');
      label.setColor(newValue ? '#27ae60' : '#888888');
      
      // Call onChange
      if (item.onChange) {
        item.onChange(newValue);
      }
      
      EventBus.emit('audio:play_sfx', SFX.MENU_SELECT);
    });
    
    this.settingsContainer.add(container);
    this.uiElements.set(item.id, container);
  }

  /**
   * Create select control
   */
  private createSelect(x: number, y: number, item: SettingsItem): void {
    const container = this.add.container(x, y);
    
    if (!item.options) return;
    
    const currentIndex = item.options.findIndex(opt => opt.value === item.value);
    
    // Background
    const bg = this.add.graphics();
    bg.fillStyle(0x2a2a4a, 1);
    bg.fillRoundedRect(-80, -15, 160, 30, 5);
    container.add(bg);
    
    // Left arrow
    const leftArrow = this.add.text(-70, 0, '<', {
      fontFamily: '"Press Start 2P", monospace',
      fontSize: '12px',
      color: '#ffffff',
    }).setOrigin(0.5);
    container.add(leftArrow);
    
    // Current value
    const valueText = this.add.text(0, 0, item.options[currentIndex]?.label || '', {
      fontFamily: '"Press Start 2P", monospace',
      fontSize: '8px',
      color: '#ffffff',
    }).setOrigin(0.5);
    container.add(valueText);
    
    // Right arrow
    const rightArrow = this.add.text(70, 0, '>', {
      fontFamily: '"Press Start 2P", monospace',
      fontSize: '12px',
      color: '#ffffff',
    }).setOrigin(0.5);
    container.add(rightArrow);
    
    // Left arrow hit area
    const leftHit = this.add.rectangle(-70, 0, 30, 30, 0xffffff, 0);
    leftHit.setInteractive({ useHandCursor: true });
    container.add(leftHit);
    
    leftHit.on('pointerdown', () => {
      const newIndex = (currentIndex - 1 + item.options!.length) % item.options!.length;
      item.value = item.options![newIndex].value;
      valueText.setText(item.options![newIndex].label);
      
      if (item.onChange) {
        item.onChange(item.value);
      }
      
      EventBus.emit('audio:play_sfx', SFX.MENU_MOVE);
    });
    
    // Right arrow hit area
    const rightHit = this.add.rectangle(70, 0, 30, 30, 0xffffff, 0);
    rightHit.setInteractive({ useHandCursor: true });
    container.add(rightHit);
    
    rightHit.on('pointerdown', () => {
      const newIndex = (currentIndex + 1) % item.options!.length;
      item.value = item.options![newIndex].value;
      valueText.setText(item.options![newIndex].label);
      
      if (item.onChange) {
        item.onChange(item.value);
      }
      
      EventBus.emit('audio:play_sfx', SFX.MENU_MOVE);
    });
    
    this.settingsContainer.add(container);
    this.uiElements.set(item.id, container);
  }

  /**
   * Create keybind button
   */
  private createKeybindButton(x: number, y: number, item: SettingsItem): void {
    const container = this.add.container(x, y);
    
    // Extract action from id (format: keybind_action)
    const action = item.id.replace('keybind_', '');
    
    // Background
    const bg = this.add.graphics();
    bg.fillStyle(0x2a2a4a, 1);
    bg.fillRoundedRect(-60, -12, 120, 24, 5);
    container.add(bg);
    
    // Keys text
    const keys = item.value as string[];
    const keysText = this.add.text(0, 0, keys.map(k => this.formatKeyName(k)).join(' / '), {
      fontFamily: '"Press Start 2P", monospace',
      fontSize: '8px',
      color: '#ffffff',
    }).setOrigin(0.5);
    container.add(keysText);
    
    // Make interactive
    const hitArea = this.add.rectangle(0, 0, 120, 24, 0xffffff, 0);
    hitArea.setInteractive({ useHandCursor: true });
    container.add(hitArea);
    
    // Click to start key binding
    hitArea.on('pointerdown', () => {
      this.startKeyBind(action, keysText, bg);
    });
    
    this.settingsContainer.add(container);
    this.uiElements.set(item.id, container);
  }

  /**
   * Start key binding mode
   */
  private startKeyBind(
    action: string,
    keysText: Phaser.GameObjects.Text,
    bg: Phaser.GameObjects.Graphics
  ): void {
    this.keyBindMode = true;
    this.keyBindAction = action;
    
    // Update button appearance
    bg.clear();
    bg.fillStyle(0x4a90d9, 1);
    bg.fillRoundedRect(-60, -12, 120, 24, 5);
    
    keysText.setText('Press a key...');
    keysText.setColor('#ffd700');
    
    // Show prompt
    this.keyBindPrompt.setVisible(true);
    
    EventBus.emit('audio:play_sfx', SFX.MENU_SELECT);
  }

  /**
   * Create key bind prompt overlay
   */
  private createKeyBindPrompt(): void {
    const { width, height } = GAME_CONFIG;
    
    this.keyBindPrompt = this.add.container(width / 2, height / 2);
    
    // Background overlay
    const overlay = this.add.graphics();
    overlay.fillStyle(0x000000, 0.8);
    overlay.fillRect(-width / 2, -height / 2, width, height);
    this.keyBindPrompt.add(overlay);
    
    // Prompt text
    const prompt = this.add.text(0, -20, 'Press any key to bind...', {
      fontFamily: '"Press Start 2P", monospace',
      fontSize: '16px',
      color: '#ffd700',
    }).setOrigin(0.5);
    this.keyBindPrompt.add(prompt);
    
    // Cancel text
    const cancel = this.add.text(0, 20, 'ESC to cancel', {
      fontFamily: 'monospace',
      fontSize: '12px',
      color: '#888888',
    }).setOrigin(0.5);
    this.keyBindPrompt.add(cancel);
    
    // Hide by default
    this.keyBindPrompt.setVisible(false);
  }

  /**
   * Handle keydown event
   */
  private handleKeyDown(event: KeyboardEvent): void {
    if (!this.keyBindMode) return;
    
    // Cancel on ESC
    if (event.code === 'Escape') {
      this.cancelKeyBind();
      return;
    }
    
    // Bind the key
    if (this.keyBindAction) {
      SettingsService.bindKey(this.keyBindAction, event.code);
      
      // Update UI
      const container = this.uiElements.get(`keybind_${this.keyBindAction}`) as Phaser.GameObjects.Container;
      if (container) {
        const keysText = container.getAt(2) as Phaser.GameObjects.Text;
        const keys = SettingsService.getKeysForAction(this.keyBindAction);
        keysText.setText(keys.map(k => this.formatKeyName(k)).join(' / '));
        keysText.setColor('#ffffff');
        
        const bg = container.getAt(0) as Phaser.GameObjects.Graphics;
        bg.clear();
        bg.fillStyle(0x2a2a4a, 1);
        bg.fillRoundedRect(-60, -12, 120, 24, 5);
      }
      
      this.endKeyBind();
      EventBus.emit('audio:play_sfx', SFX.MENU_SELECT);
    }
  }

  /**
   * Cancel key binding
   */
  private cancelKeyBind(): void {
    // Reset UI
    const container = this.uiElements.get(`keybind_${this.keyBindAction}`) as Phaser.GameObjects.Container;
    if (container) {
      const keysText = container.getAt(2) as Phaser.GameObjects.Text;
      const keys = SettingsService.getKeysForAction(this.keyBindAction!);
      keysText.setText(keys.map(k => this.formatKeyName(k)).join(' / '));
      keysText.setColor('#ffffff');
      
      const bg = container.getAt(0) as Phaser.GameObjects.Graphics;
      bg.clear();
      bg.fillStyle(0x2a2a4a, 1);
      bg.fillRoundedRect(-60, -12, 120, 24, 5);
    }
    
    this.endKeyBind();
    EventBus.emit('audio:play_sfx', SFX.MENU_BACK);
  }

  /**
   * End key binding mode
   */
  private endKeyBind(): void {
    this.keyBindMode = false;
    this.keyBindAction = null;
    this.keyBindPrompt.setVisible(false);
  }

  /**
   * Format key name for display
   */
  private formatKeyName(key: string): string {
    // Remove 'Key' prefix
    let formatted = key.replace('Key', '');
    
    // Special cases
    const specialKeys: Record<string, string> = {
      'Space': 'SPC',
      'ShiftLeft': 'LSHIFT',
      'ShiftRight': 'RSHIFT',
      'ControlLeft': 'LCTRL',
      'ControlRight': 'RCTRL',
      'AltLeft': 'LALT',
      'AltRight': 'RALT',
      'ArrowUp': 'UP',
      'ArrowDown': 'DOWN',
      'ArrowLeft': 'LEFT',
      'ArrowRight': 'RIGHT',
      'Escape': 'ESC',
      'Tab': 'TAB',
      'Enter': 'ENTER',
      'Backspace': 'BSPC',
      'Delete': 'DEL',
    };
    
    return specialKeys[key] || formatted.toUpperCase();
  }

  /**
   * Create back button
   */
  private createBackButton(x: number, y: number): void {
    this.backButton = this.add.container(x, y);
    
    // Background
    const bg = this.add.graphics();
    bg.fillStyle(0x4a4a6a, 1);
    bg.fillRoundedRect(-60, -18, 120, 36, 8);
    bg.lineStyle(2, 0x6a6a8a, 1);
    bg.strokeRoundedRect(-60, -18, 120, 36, 8);
    this.backButton.add(bg);
    
    // Text
    const text = this.add.text(0, 0, 'BACK', {
      fontFamily: '"Press Start 2P", monospace',
      fontSize: '12px',
      color: '#ffffff',
    }).setOrigin(0.5);
    this.backButton.add(text);
    
    // Make interactive
    const hitArea = this.add.rectangle(0, 0, 120, 36, 0xffffff, 0);
    hitArea.setInteractive({ useHandCursor: true });
    this.backButton.add(hitArea);
    
    // Hover effects
    hitArea.on('pointerover', () => {
      bg.clear();
      bg.fillStyle(0x6a6a8a, 1);
      bg.fillRoundedRect(-60, -18, 120, 36, 8);
      bg.lineStyle(2, 0x8a8aaa, 1);
      bg.strokeRoundedRect(-60, -18, 120, 36, 8);
      text.setColor('#ffd700');
    });
    
    hitArea.on('pointerout', () => {
      bg.clear();
      bg.fillStyle(0x4a4a6a, 1);
      bg.fillRoundedRect(-60, -18, 120, 36, 8);
      bg.lineStyle(2, 0x6a6a8a, 1);
      bg.strokeRoundedRect(-60, -18, 120, 36, 8);
      text.setColor('#ffffff');
    });
    
    hitArea.on('pointerdown', () => {
      this.goBack();
    });
  }

  /**
   * Go back to previous scene
   */
  private goBack(): void {
    EventBus.emit('audio:play_sfx', SFX.MENU_BACK);
    
    EventBus.emit('scene:transition', {
      to: SCENES.MENU,
      effect: 'fade',
      duration: 300,
    });
  }

  /**
   * Update loop
   */
  update(_time: number, _delta: number): void {
    // Handle escape key to go back (when not in keybind mode)
    if (this.input.keyboard?.checkDown(this.input.keyboard.addKey('Escape'), 250)) {
      if (!this.keyBindMode) {
        this.goBack();
      }
    }
  }

  /**
   * Cleanup when scene shuts down
   */
  shutdown(): void {
    this.input.keyboard?.off('keydown', this.handleKeyDown, this);
  }
}
