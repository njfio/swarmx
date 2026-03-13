/**
 * Accessibility Configuration Module
 * 
 * Centralized configuration for accessibility features and game quality settings.
 * These settings ensure the game is playable by a wide range of users.
 * 
 * @module config/accessibility
 */

/**
 * Colorblind mode options
 */
export enum ColorblindMode {
  NONE = 'none',
  PROTANOPIA = 'protanopia',
  DEUTERANOPIA = 'deuteranopia',
  TRITANOPIA = 'tritanopia',
}

/**
 * Accessibility settings interface
 */
export interface AccessibilitySettings {
  /** Colorblind mode filter */
  colorblindMode: ColorblindMode;
  /** Enable high contrast mode */
  highContrastMode: boolean;
  /** Game speed multiplier (0.5x to 2x) */
  gameSpeed: number;
  /** Enable screen reader support */
  screenReaderEnabled: boolean;
  /** Enable large text mode */
  largeTextMode: boolean;
  /** Reduce motion effects */
  reducedMotion: boolean;
  /** Screen shake intensity multiplier (0-1) */
  screenShakeIntensity: number;
  /** Flash intensity multiplier (0-1) */
  flashIntensity: number;
  /** Auto-aim assist for projectiles */
  autoAimAssist: boolean;
  /** Show combo counter */
  showComboCounter: boolean;
  /** Show damage numbers */
  showDamageNumbers: boolean;
}

/**
 * Default accessibility settings
 */
export const DEFAULT_ACCESSIBILITY_SETTINGS: AccessibilitySettings = {
  colorblindMode: ColorblindMode.NONE,
  highContrastMode: false,
  gameSpeed: 1.0,
  screenReaderEnabled: false,
  largeTextMode: false,
  reducedMotion: false,
  screenShakeIntensity: 1.0,
  flashIntensity: 1.0,
  autoAimAssist: false,
  showComboCounter: true,
  showDamageNumbers: true,
};

/**
 * Accessibility constraints
 */
export const ACCESSIBILITY_CONSTRAINTS = {
  /** Minimum game speed */
  minGameSpeed: 0.5,
  /** Maximum game speed */
  maxGameSpeed: 2.0,
  /** Game speed step */
  gameSpeedStep: 0.25,
  /** Minimum screen shake intensity */
  minScreenShake: 0,
  /** Maximum screen shake intensity */
  maxScreenShake: 1,
  /** Minimum flash intensity */
  minFlashIntensity: 0,
  /** Maximum flash intensity */
  maxFlashIntensity: 1,
} as const;

/**
 * Screen reader announcements
 */
export const SCREEN_READER_MESSAGES = {
  playerHealth: (health: number, maxHealth: number) => 
    `Player health: ${health} of ${maxHealth}`,
  enemyNearby: (count: number) => 
    `${count} enemy${count === 1 ? '' : 'ies'} nearby`,
  itemCollected: (itemName: string) => 
    `Collected ${itemName}`,
  roomEntered: (roomType: string) => 
    `Entered ${roomType} room`,
  levelUp: (level: number) => 
    `Level up! Now level ${level}`,
  gameOver: () => 
    'Game over. Press Enter to continue.',
  floorCleared: (floor: number) => 
    `Floor ${floor} cleared. Proceeding to next floor.`,
} as const;

/**
 * Visual quality settings
 */
export interface VisualQualitySettings {
  /** Enable particle effects */
  enableParticles: boolean;
  /** Enable screen shake */
  enableScreenShake: boolean;
  /** Enable hit flash effects */
  enableHitFlash: boolean;
  /** Enable attack trails */
  enableAttackTrails: boolean;
  /** Enable background animations */
  enableBackgroundAnimations: boolean;
  /** Maximum simultaneous particles */
  maxParticles: number;
  /** Render resolution scale */
  renderScale: number;
}

/**
 * Default visual quality settings
 */
export const DEFAULT_VISUAL_QUALITY: VisualQualitySettings = {
  enableParticles: true,
  enableScreenShake: true,
  enableHitFlash: true,
  enableAttackTrails: true,
  enableBackgroundAnimations: true,
  maxParticles: 200,
  renderScale: 1.0,
};

/**
 * Performance quality presets
 */
export const QUALITY_PRESETS = {
  low: {
    enableParticles: false,
    enableScreenShake: false,
    enableHitFlash: false,
    enableAttackTrails: false,
    enableBackgroundAnimations: false,
    maxParticles: 0,
    renderScale: 0.75,
  } as VisualQualitySettings,
  medium: {
    enableParticles: true,
    enableScreenShake: true,
    enableHitFlash: true,
    enableAttackTrails: false,
    enableBackgroundAnimations: false,
    maxParticles: 100,
    renderScale: 1.0,
  } as VisualQualitySettings,
  high: {
    enableParticles: true,
    enableScreenShake: true,
    enableHitFlash: true,
    enableAttackTrails: true,
    enableBackgroundAnimations: true,
    maxParticles: 200,
    renderScale: 1.0,
  } as VisualQualitySettings,
  ultra: {
    enableParticles: true,
    enableScreenShake: true,
    enableHitFlash: true,
    enableAttackTrails: true,
    enableBackgroundAnimations: true,
    maxParticles: 500,
    renderScale: 2.0,
  } as VisualQualitySettings,
} as const;

/**
 * Colorblind mode color adjustments
 */
export const COLORBLIND_FILTERS = {
  [ColorblindMode.NONE]: null,
  [ColorblindMode.PROTANOPIA]: {
    // Red-blind: Shift reds to oranges
    redShift: 0.5,
    greenShift: 0.5,
    blueShift: 0,
  },
  [ColorblindMode.DEUTERANOPIA]: {
    // Green-blind: Shift greens to yellows
    redShift: 0.3,
    greenShift: 0.7,
    blueShift: 0,
  },
  [ColorblindMode.TRITANOPIA]: {
    // Blue-blind: Shift blues to purples
    redShift: 0,
    greenShift: 0.3,
    blueShift: 0.7,
  },
} as const;

/**
 * Control remapping configuration
 */
export interface ControlRemapping {
  /** Remappable actions */
  actions: string[];
  /** Allow duplicate bindings */
  allowDuplicates: boolean;
  /** Require confirmation before saving */
  requireConfirmation: boolean;
}

/**
 * Default control remapping config
 */
export const DEFAULT_CONTROL_REMAPPING: ControlRemapping = {
  actions: [
    'move_left',
    'move_right',
    'move_up',
    'move_down',
    'jump',
    'attack',
    'shuriken',
    'dodge',
    'pause',
    'inventory',
    'map',
    'ai_toggle',
  ],
  allowDuplicates: false,
  requireConfirmation: true,
};

/**
 * High contrast mode color scheme
 */
export const HIGH_CONTRAST_COLORS = {
  background: 0x000000,
  foreground: 0xffffff,
  player: 0x00ff00,
  enemy: 0xff0000,
  item: 0xffff00,
  healthBar: 0x00ff00,
  staminaBar: 0x00ffff,
  damage: 0xff0000,
  heal: 0x00ff00,
  ui: {
    text: 0xffffff,
    textMuted: 0xaaaaaa,
    border: 0xffffff,
    background: 0x000000,
  },
} as const;

/**
 * Text scaling factors for large text mode
 */
export const TEXT_SCALES = {
  normal: 1.0,
  large: 1.5,
  extraLarge: 2.0,
} as const;

/**
 * Reduced motion settings
 */
export const REDUCED_MOTION_SETTINGS = {
  disableParallax: true,
  disableAmbientParticles: true,
  disableScreenTransitions: true,
  reduceAnimationSpeed: 0.5,
  staticBackgrounds: true,
} as const;

// ============ Default Export ============

export default {
  ColorblindMode,
  DEFAULT_ACCESSIBILITY_SETTINGS,
  ACCESSIBILITY_CONSTRAINTS,
  SCREEN_READER_MESSAGES,
  DEFAULT_VISUAL_QUALITY,
  QUALITY_PRESETS,
  COLORBLIND_FILTERS,
  DEFAULT_CONTROL_REMAPPING,
  HIGH_CONTRAST_COLORS,
  TEXT_SCALES,
  REDUCED_MOTION_SETTINGS,
};
