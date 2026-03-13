/**
 * ColorPalette.js
 * Centralized color definitions for procedural sprite generation.
 * Ensures visual consistency across all game sprites.
 * Uses 16-bit era pixel art aesthetic with restricted color palettes.
 */

// Helper function to convert hex to RGB
const hexToRgb = (hex) => {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result ? {
    r: parseInt(result[1], 16),
    g: parseInt(result[2], 16),
    b: parseInt(result[3], 16)
  } : null;
};

// Helper function to convert RGB to hex
const rgbToHex = (r, g, b) => {
  return '#' + [r, g, b].map(x => {
    const hex = Math.max(0, Math.min(255, Math.round(x))).toString(16);
    return hex.length === 1 ? '0' + hex : hex;
  }).join('');
};

// Helper function to lighten a color
const lighten = (hex, amount) => {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  return rgbToHex(
    Math.min(255, rgb.r + amount),
    Math.min(255, rgb.g + amount),
    Math.min(255, rgb.b + amount)
  );
};

// Helper function to darken a color
const darken = (hex, amount) => {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  return rgbToHex(
    Math.max(0, rgb.r - amount),
    Math.max(0, rgb.g - amount),
    Math.max(0, rgb.b - amount)
  );
};

/**
 * Main color palette definitions
 */
export const ColorPalette = {
  // ============================================
  // PLAYER CHARACTER (Ryu Hayabusa)
  // Classic ninja: dark blue/black with red accents
  // ============================================
  player: {
    // Primary body color (dark ninja suit)
    primary: '#1a1a2e',
    primaryLight: '#2d2d44',
    primaryDark: '#0f0f1a',
    
    // Secondary color (suit details)
    secondary: '#16213e',
    secondaryLight: '#1f3460',
    secondaryDark: '#0d1526',
    
    // Accent color (headband, belt)
    accent: '#e94560',
    accentLight: '#ff6b7a',
    accentDark: '#c73850',
    
    // Skin tone
    skin: '#f5d0a9',
    skinShadow: '#d4b088',
    skinHighlight: '#ffe4c4',
    
    // Hair color
    hair: '#0f0f0f',
    hairHighlight: '#2a2a2a',
    
    // Eye color
    eyes: '#ffffff',
    pupils: '#1a1a1a',
    
    // Sword colors
    sword: '#c0c0c0',
    swordHighlight: '#e8e8e8',
    swordGuard: '#8b4513',
    
    // Shadow/outline
    outline: '#0a0a0a',
    
    // Damage flash
    damageFlash: '#ffffff',
    
    // Invulnerability tint
    invulnerable: 'rgba(255, 255, 255, 0.5)'
  },

  // ============================================
  // MELEE ENEMY (Red/brown color scheme)
  // ============================================
  meleeEnemy: {
    // Primary body color
    primary: '#8b0000',
    primaryLight: '#b22222',
    primaryDark: '#5c0000',
    
    // Secondary color (armor/clothing)
    secondary: '#654321',
    secondaryLight: '#8b6914',
    secondaryDark: '#3d2817',
    
    // Accent color (details, belt)
    accent: '#ffd700',
    accentLight: '#ffec8b',
    accentDark: '#b8860b',
    
    // Skin tone
    skin: '#d2691e',
    skinShadow: '#a0522d',
    skinHighlight: '#deb887',
    
    // Hair/fur
    hair: '#2f1810',
    hairHighlight: '#4a2820',
    
    // Eye color (angry red)
    eyes: '#ff4444',
    pupils: '#8b0000',
    
    // Weapon (club/mace)
    weapon: '#696969',
    weaponHighlight: '#a9a9a9',
    weaponHandle: '#4a3728',
    
    // Shadow/outline
    outline: '#1a0a0a',
    
    // Damage flash
    damageFlash: '#ffffff'
  },

  // ============================================
  // RANGED ENEMY (Purple/grey color scheme)
  // ============================================
  rangedEnemy: {
    // Primary body color
    primary: '#4a0080',
    primaryLight: '#6a20a0',
    primaryDark: '#2a0050',
    
    // Secondary color (robe/armor)
    secondary: '#4a4a5a',
    secondaryLight: '#6a6a7a',
    secondaryDark: '#2a2a3a',
    
    // Accent color (magic effects)
    accent: '#00ffff',
    accentLight: '#80ffff',
    accentDark: '#00b3b3',
    
    // Skin tone (pale/mystical)
    skin: '#e8d0d8',
    skinShadow: '#c8b0b8',
    skinHighlight: '#f8e8f0',
    
    // Hair color
    hair: '#1a1a2e',
    hairHighlight: '#2d2d44',
    
    // Eye color (magical purple)
    eyes: '#bf00ff',
    pupils: '#4a0080',
    eyeGlow: '#ff00ff',
    
    // Weapon (staff/bow)
    weapon: '#5a4a3a',
    weaponHighlight: '#7a6a5a',
    weaponGem: '#00ffff',
    
    // Projectile color
    projectile: '#bf00ff',
    projectileGlow: '#ff00ff',
    projectileCore: '#ffffff',
    
    // Shadow/outline
    outline: '#1a0a1a',
    
    // Damage flash
    damageFlash: '#ffffff'
  },

  // ============================================
  // FLYING ENEMY (Green/yellow color scheme)
  // ============================================
  flyingEnemy: {
    // Primary body color
    primary: '#228b22',
    primaryLight: '#32cd32',
    primaryDark: '#006400',
    
    // Secondary color (wings)
    secondary: '#8b4513',
    secondaryLight: '#cd853f',
    secondaryDark: '#5c2d0a',
    
    // Accent color (eyes, markings)
    accent: '#ffff00',
    accentLight: '#ffff80',
    accentDark: '#b3b300',
    
    // Skin/scales
    skin: '#90ee90',
    skinShadow: '#3cb371',
    skinHighlight: '#98fb98',
    
    // Eye color
    eyes: '#ffff00',
    pupils: '#000000',
    
    // Claws/beak
    claws: '#ffd700',
    clawsDark: '#b8860b',
    
    // Shadow/outline
    outline: '#0a1a0a',
    
    // Damage flash
    damageFlash: '#ffffff'
  },

  // ============================================
  // BOSS ENEMY (Gold/dark red color scheme)
  // ============================================
  boss: {
    // Primary body color
    primary: '#8b0000',
    primaryLight: '#cd0000',
    primaryDark: '#4a0000',
    
    // Secondary color (armor)
    secondary: '#ffd700',
    secondaryLight: '#ffec8b',
    secondaryDark: '#b8860b',
    
    // Accent color (glowing effects)
    accent: '#ff4500',
    accentLight: '#ff6347',
    accentDark: '#cc3700',
    
    // Skin tone
    skin: '#a0522d',
    skinShadow: '#6b3518',
    skinHighlight: '#cd853f',
    
    // Horns/spikes
    horns: '#2f2f2f',
    hornsHighlight: '#4a4a4a',
    
    // Eye color (glowing)
    eyes: '#ff0000',
    eyeGlow: '#ff6666',
    pupils: '#000000',
    
    // Weapon
    weapon: '#c0c0c0',
    weaponHighlight: '#ffffff',
    weaponGlow: '#ff4500',
    
    // Shadow/outline
    outline: '#1a0000',
    
    // Damage flash
    damageFlash: '#ffffff'
  },

  // ============================================
  // ITEMS
  // ============================================
  items: {
    // Health potion
    healthPotion: {
      bottle: '#ff6b6b',
      bottleLight: '#ff9999',
      bottleDark: '#cc4444',
      liquid: '#ff0000',
      liquidHighlight: '#ff4444',
      cork: '#8b4513',
      corkLight: '#a0522d',
      glow: 'rgba(255, 107, 107, 0.3)'
    },
    
    // Energy potion
    energyPotion: {
      bottle: '#4ecdc4',
      bottleLight: '#7eede7',
      bottleDark: '#3ba39c',
      liquid: '#00ffff',
      liquidHighlight: '#80ffff',
      cork: '#8b4513',
      corkLight: '#a0522d',
      glow: 'rgba(78, 205, 196, 0.3)'
    },
    
    // Power-up
    powerUp: {
      core: '#ffe66d',
      coreLight: '#fff5b3',
      coreDark: '#ccb300',
      aura: '#ff9900',
      auraLight: '#ffcc66',
      sparkle: '#ffffff',
      glow: 'rgba(255, 230, 109, 0.4)'
    },
    
    // Score gem
    scoreGem: {
      gem: '#95e1d3',
      gemLight: '#c4f0ea',
      gemDark: '#6bc4b3',
      facet: '#ffffff',
      shine: 'rgba(149, 225, 211, 0.5)',
      glow: 'rgba(149, 225, 211, 0.3)'
    },
    
    // Ninja star (projectile)
    ninjaStar: {
      metal: '#c0c0c0',
      metalLight: '#e8e8e8',
      metalDark: '#808080',
      edge: '#ffffff',
      center: '#2f2f2f',
      glow: 'rgba(192, 192, 192, 0.3)'
    }
  },

  // ============================================
  // TILES & ENVIRONMENT
  // ============================================
  tiles: {
    // Platform/ground
    platform: {
      stone: '#6a6a8a',
      stoneLight: '#8a8aaa',
      stoneDark: '#4a4a6a',
      edge: '#5a5a7a',
      highlight: '#9a9aba',
      shadow: '#3a3a5a',
      crack: '#4a4a5a'
    },
    
    // Grass top
    grass: {
      top: '#3a6a3a',
      topLight: '#4a8a4a',
      topDark: '#2a4a2a',
      dirt: '#5c4033',
      dirtLight: '#7a5a4a',
      dirtDark: '#3d2817'
    },
    
    // Wall/brick
    wall: {
      brick: '#8b7355',
      brickLight: '#a08060',
      brickDark: '#6b5344',
      mortar: '#696969',
      mortarLight: '#808080',
      mortarDark: '#4a4a4a',
      crack: '#4a4a4a'
    },
    
    // Spike hazard
    spike: {
      metal: '#808080',
      metalLight: '#a0a0a0',
      metalDark: '#606060',
      tip: '#ffffff',
      rust: '#8b4513',
      base: '#4a4a4a',
      glow: 'rgba(255, 0, 0, 0.2)'
    },
    
    // Exit portal
    portal: {
      frame: '#6a20a0',
      frameLight: '#8a40c0',
      frameDark: '#4a1080',
      energy: '#00ffff',
      energyLight: '#80ffff',
      energyDark: '#00b3b3',
      core: '#ffffff',
      glow: 'rgba(0, 255, 255, 0.4)',
      rune: '#bf00ff'
    }
  },

  // ============================================
  // EFFECTS & PARTICLES
  // ============================================
  effects: {
    // Hit effect
    hit: {
      spark: '#ffffff',
      sparkYellow: '#ffff00',
      sparkOrange: '#ff8800',
      blood: '#ff0000',
      bloodDark: '#8b0000',
      flash: '#ffffff'
    },
    
    // Slash effect
    slash: {
      blade: '#ffffff',
      bladeLight: '#e0e0e0',
      trail: '#c0c0c0',
      trailFade: 'rgba(192, 192, 192, 0)',
      energy: '#4ecdc4'
    },
    
    // Generic particle
    particle: {
      white: '#ffffff',
      grey: '#808080',
      dust: '#d4c4a8',
      dustDark: '#a08060'
    },
    
    // Death effect
    death: {
      flash: '#ffffff',
      smoke: '#4a4a4a',
      smokeDark: '#2a2a2a',
      ember: '#ff4500',
      emberGlow: '#ff8c00'
    },
    
    // Double jump effect
    doubleJump: {
      ring: '#4ecdc4',
      ringLight: '#80ffff',
      particles: '#00ffff'
    },
    
    // Energy glow
    energy: {
      glow: '#4ecdc4',
      glowLight: '#80ffff',
      glowDark: '#2a8a84'
    }
  },

  // ============================================
  // UI ELEMENTS
  // ============================================
  ui: {
    // HP bar
    hpBar: {
      background: '#2a2a2a',
      backgroundLight: '#3a3a3a',
      backgroundDark: '#1a1a1a',
      fill: '#ff6b6b',
      fillLight: '#ff9999',
      fillDark: '#cc4444',
      border: '#ffffff',
      text: '#ffffff',
      critical: '#ff0000'
    },
    
    // Energy bar
    energyBar: {
      background: '#2a2a2a',
      backgroundLight: '#3a3a3a',
      backgroundDark: '#1a1a1a',
      fill: '#4ecdc4',
      fillLight: '#7eede7',
      fillDark: '#3ba39c',
      border: '#ffffff',
      text: '#ffffff'
    },
    
    // Buttons
    button: {
      normal: '#4a4a6a',
      normalLight: '#6a6a8a',
      normalDark: '#3a3a5a',
      hover: '#5a5a7a',
      hoverLight: '#7a7a9a',
      hoverDark: '#4a4a6a',
      pressed: '#3a3a5a',
      pressedLight: '#5a5a7a',
      pressedDark: '#2a2a4a',
      text: '#ffffff',
      textShadow: '#000000',
      border: '#2a2a4a'
    },
    
    // Menu background
    menu: {
      background: '#0f0f23',
      backgroundGradient: '#1a1a3e',
      overlay: 'rgba(0, 0, 0, 0.7)',
      title: '#e94560',
      titleShadow: '#000000',
      subtitle: '#ffffff',
      text: '#cccccc',
      textHighlight: '#ffffff',
      selection: '#e94560'
    },
    
    // Score display
    score: {
      text: '#ffffff',
      textShadow: '#000000',
      highlight: '#ffe66d',
      combo: '#ff6b6b'
    },
    
    // Level indicator
    level: {
      text: '#ffffff',
      textShadow: '#000000',
      number: '#4ecdc4',
      boss: '#ff4500'
    }
  },

  // ============================================
  // THEME-SPECIFIC PALETTES
  // ============================================
  themes: {
    // Castle theme
    castle: {
      background: '#1a1a2e',
      backgroundLight: '#2d2d44',
      backgroundDark: '#0f0f1a',
      accent: '#4a4a6a',
      torch: '#ff8c00',
      torchGlow: 'rgba(255, 140, 0, 0.3)'
    },
    
    // Forest theme
    forest: {
      background: '#1a2a1a',
      backgroundLight: '#2a4a2a',
      backgroundDark: '#0f1a0f',
      accent: '#3a6a3a',
      leaf: '#228b22',
      leafLight: '#32cd32'
    },
    
    // Cave theme
    cave: {
      background: '#1a1a1a',
      backgroundLight: '#2a2a2a',
      backgroundDark: '#0a0a0a',
      accent: '#4a4a4a',
      crystal: '#00ffff',
      crystalGlow: 'rgba(0, 255, 255, 0.3)'
    },
    
    // Mountain theme
    mountain: {
      background: '#2a2a3a',
      backgroundLight: '#3a3a4a',
      backgroundDark: '#1a1a2a',
      accent: '#5a5a6a',
      snow: '#ffffff',
      snowShadow: '#e0e0e0'
    },
    
    // Demon Realm theme
    demonRealm: {
      background: '#2a0a0a',
      backgroundLight: '#4a1a1a',
      backgroundDark: '#1a0505',
      accent: '#6a2a2a',
      lava: '#ff4500',
      lavaGlow: 'rgba(255, 69, 0, 0.4)'
    }
  }
};

/**
 * Get a color palette for a specific entity type
 * @param {string} type - Entity type ('player', 'melee', 'ranged', 'flying', 'boss')
 * @returns {object} Color palette for the entity
 */
export const getEntityPalette = (type) => {
  const palettes = {
    player: ColorPalette.player,
    melee: ColorPalette.meleeEnemy,
    ranged: ColorPalette.rangedEnemy,
    flying: ColorPalette.flyingEnemy,
    boss: ColorPalette.boss
  };
  return palettes[type] || ColorPalette.player;
};

/**
 * Get a color with alpha channel
 * @param {string} hex - Hex color code
 * @param {number} alpha - Alpha value (0-1)
 * @returns {string} RGBA color string
 */
export const withAlpha = (hex, alpha) => {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
};

/**
 * Blend two colors
 * @param {string} color1 - First hex color
 * @param {string} color2 - Second hex color
 * @param {number} ratio - Blend ratio (0 = color1, 1 = color2)
 * @returns {string} Blended hex color
 */
export const blendColors = (color1, color2, ratio) => {
  const rgb1 = hexToRgb(color1);
  const rgb2 = hexToRgb(color2);
  if (!rgb1 || !rgb2) return color1;
  
  return rgbToHex(
    Math.round(rgb1.r + (rgb2.r - rgb1.r) * ratio),
    Math.round(rgb1.g + (rgb2.g - rgb1.g) * ratio),
    Math.round(rgb1.b + (rgb2.b - rgb1.b) * ratio)
  );
};

/**
 * Create a gradient array between two colors
 * @param {string} startColor - Start hex color
 * @param {string} endColor - End hex color
 * @param {number} steps - Number of steps in gradient
 * @returns {string[]} Array of hex colors
 */
export const createGradient = (startColor, endColor, steps) => {
  const gradient = [];
  for (let i = 0; i < steps; i++) {
    const ratio = i / (steps - 1);
    gradient.push(blendColors(startColor, endColor, ratio));
  }
  return gradient;
};

// Export utility functions
export const ColorUtils = {
  hexToRgb,
  rgbToHex,
  lighten,
  darken,
  withAlpha,
  blendColors,
  createGradient
};

export default ColorPalette;
