/**
 * Ninja Dungeon RL - Procedural Sprite Generation
 * 
 * Generates all game sprites programmatically using Canvas API.
 * Creates pixel-art style graphics for player, enemies, tiles, and items.
 */

import Phaser from 'phaser';

// ============================================
// Sprite Configuration Types
// ============================================

/** Sprite generation configuration */
export interface SpriteConfig {
  key: string;
  frameWidth: number;
  frameHeight: number;
  frames: number;
  rows?: number;
}

/** Color palette for sprite themes */
export interface ColorPalette {
  primary: string;
  secondary: string;
  accent: string;
  highlight: string;
  shadow: string;
}

// ============================================
// Color Palettes
// ============================================

/** Ninja player color palette */
export const NINJA_PALETTE: ColorPalette = {
  primary: '#1a1a2e',
  secondary: '#2a2a4e',
  accent: '#e94560',
  highlight: '#ffffff',
  shadow: '#0f0f1e'
};

/** Soldier enemy palette */
export const SOLDIER_PALETTE: ColorPalette = {
  primary: '#8b0000',
  secondary: '#660000',
  accent: '#ff4444',
  highlight: '#ffaaaa',
  shadow: '#440000'
};

/** Archer enemy palette */
export const ARCHER_PALETTE: ColorPalette = {
  primary: '#006400',
  secondary: '#004400',
  accent: '#00ff00',
  highlight: '#aaffaa',
  shadow: '#002200'
};

/** Boss enemy palette */
export const BOSS_PALETTE: ColorPalette = {
  primary: '#4b0082',
  secondary: '#2e0050',
  accent: '#9932cc',
  highlight: '#dda0dd',
  shadow: '#1a0030'
};

// ============================================
// Sprite Sheet Generator
// ============================================

/**
 * Generate a complete sprite sheet
 */
export function generateSpriteSheet(
  scene: Phaser.Scene,
  config: SpriteConfig,
  drawFunction: (ctx: CanvasRenderingContext2D, frame: number, palette: ColorPalette) => void,
  palette: ColorPalette = NINJA_PALETTE
): void {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  
  canvas.width = config.frameWidth * config.frames;
  canvas.height = config.frameHeight * (config.rows || 1);
  
  // Clear canvas
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  
  // Draw each frame
  for (let i = 0; i < config.frames; i++) {
    const x = (i % config.frames) * config.frameWidth;
    const y = Math.floor(i / config.frames) * config.frameHeight;
    
    ctx.save();
    ctx.translate(x, y);
    drawFunction(ctx, i, palette);
    ctx.restore();
  }
  
  // Add texture to scene
  scene.textures.addCanvas(config.key, canvas);
}

/**
 * Generate player sprite sheet with all animations
 */
export function generatePlayerSprites(scene: Phaser.Scene): void {
  const config: SpriteConfig = {
    key: 'player',
    frameWidth: 16,
    frameHeight: 24,
    frames: 12,
    rows: 1
  };
  
  generateSpriteSheet(scene, config, drawPlayerFrame, NINJA_PALETTE);
}

/**
 * Draw a single player frame
 */
function drawPlayerFrame(ctx: CanvasRenderingContext2D, frame: number, palette: ColorPalette): void {
  const w = 16;
  const h = 24;
  
  // Animation-specific variations
  const isRunning = frame >= 2 && frame <= 5;
  const isJumping = frame === 6;
  const isFalling = frame === 7;
  const isAttacking = frame >= 8;
  
  // Leg animation offset for running
  const legOffset = isRunning ? Math.sin(frame * Math.PI / 2) * 2 : 0;
  
  // Attack arm extension
  const armExtend = isAttacking ? 4 : 0;
  
  // === HEAD ===
  // Mask/head wrap
  ctx.fillStyle = palette.secondary;
  ctx.fillRect(4, 0, 8, 6);
  
  // Face mask (red accent)
  ctx.fillStyle = palette.accent;
  ctx.fillRect(5, 2, 6, 2);
  
  // Eyes
  ctx.fillStyle = palette.highlight;
  ctx.fillRect(5, 2, 1, 1);
  ctx.fillRect(10, 2, 1, 1);
  
  // === BODY ===
  // Torso
  ctx.fillStyle = palette.primary;
  ctx.fillRect(4, 6, 8, 10);
  
  // Belt
  ctx.fillStyle = palette.accent;
  ctx.fillRect(4, 14, 8, 2);
  
  // === ARMS ===
  ctx.fillStyle = palette.primary;
  
  if (isAttacking) {
    // Extended attack arm
    ctx.fillRect(10, 8, 4 + armExtend, 3);
    // Sword/blade
    ctx.fillStyle = '#c0c0c0';
    ctx.fillRect(12 + armExtend, 7, 4, 1);
    ctx.fillRect(12 + armExtend, 10, 4, 1);
  } else {
    // Normal arms
    ctx.fillRect(2, 8, 2, 6);
    ctx.fillRect(12, 8, 2, 6);
  }
  
  // === LEGS ===
  ctx.fillStyle = palette.shadow;
  
  if (isRunning) {
    // Animated running legs
    ctx.fillRect(4 + legOffset, 16, 3, 8);
    ctx.fillRect(9 - legOffset, 16, 3, 8);
  } else if (isJumping) {
    // Tucked legs
    ctx.fillRect(4, 18, 3, 4);
    ctx.fillRect(9, 18, 3, 4);
  } else if (isFalling) {
    // Extended legs
    ctx.fillRect(4, 16, 3, 8);
    ctx.fillRect(9, 16, 3, 8);
  } else {
    // Standing legs
    ctx.fillRect(4, 16, 3, 8);
    ctx.fillRect(9, 16, 3, 8);
  }
  
  // Ninja shoes
  ctx.fillStyle = palette.primary;
  ctx.fillRect(3, 22, 4, 2);
  ctx.fillRect(9, 22, 4, 2);
}

/**
 * Generate enemy sprite sheets
 */
export function generateEnemySprites(scene: Phaser.Scene): void {
  // Soldier sprites
  generateSpriteSheet(
    scene,
    { key: 'enemy_soldier', frameWidth: 16, frameHeight: 16, frames: 8 },
    drawEnemyFrame,
    SOLDIER_PALETTE
  );
  
  // Archer sprites
  generateSpriteSheet(
    scene,
    { key: 'enemy_archer', frameWidth: 16, frameHeight: 16, frames: 8 },
    drawArcherFrame,
    ARCHER_PALETTE
  );
  
  // Boss sprites
  generateSpriteSheet(
    scene,
    { key: 'enemy_boss', frameWidth: 24, frameHeight: 24, frames: 8 },
    drawBossFrame,
    BOSS_PALETTE
  );
}

/**
 * Draw soldier enemy frame
 */
function drawEnemyFrame(ctx: CanvasRenderingContext2D, frame: number, palette: ColorPalette): void {
  // Helmet
  ctx.fillStyle = palette.secondary;
  ctx.fillRect(3, 0, 10, 5);
  
  // Face
  ctx.fillStyle = palette.primary;
  ctx.fillRect(4, 5, 8, 4);
  
  // Angry eyes
  ctx.fillStyle = '#ff0000';
  ctx.fillRect(5, 6, 2, 1);
  ctx.fillRect(9, 6, 2, 1);
  
  // Body
  ctx.fillStyle = palette.primary;
  ctx.fillRect(3, 9, 10, 4);
  
  // Legs
  const legOffset = frame % 2 === 0 ? 0 : 2;
  ctx.fillRect(4 + legOffset, 13, 3, 3);
  ctx.fillRect(9 - legOffset, 13, 3, 3);
  
  // Sword
  ctx.fillStyle = '#c0c0c0';
  ctx.fillRect(13, 8, 3, 1);
}

/**
 * Draw archer enemy frame
 */
function drawArcherFrame(ctx: CanvasRenderingContext2D, frame: number, palette: ColorPalette): void {
  // Hood
  ctx.fillStyle = palette.secondary;
  ctx.fillRect(3, 0, 10, 6);
  
  // Face
  ctx.fillStyle = palette.primary;
  ctx.fillRect(5, 4, 6, 4);
  
  // Eyes
  ctx.fillStyle = '#00ff00';
  ctx.fillRect(6, 5, 1, 1);
  ctx.fillRect(9, 5, 1, 1);
  
  // Body (robed)
  ctx.fillStyle = palette.primary;
  ctx.fillRect(2, 8, 12, 5);
  
  // Bow
  ctx.fillStyle = '#8b4513';
  ctx.fillRect(14, 4, 1, 10);
  ctx.fillRect(13, 4, 1, 1);
  ctx.fillRect(13, 13, 1, 1);
  
  // Legs
  ctx.fillRect(4, 13, 3, 3);
  ctx.fillRect(9, 13, 3, 3);
}

/**
 * Draw boss enemy frame
 */
function drawBossFrame(ctx: CanvasRenderingContext2D, frame: number, palette: ColorPalette): void {
  // Horned helmet
  ctx.fillStyle = palette.shadow;
  ctx.fillRect(2, 0, 4, 6);
  ctx.fillRect(18, 0, 4, 6);
  ctx.fillStyle = palette.secondary;
  ctx.fillRect(4, 2, 16, 8);
  
  // Face (masked)
  ctx.fillStyle = palette.primary;
  ctx.fillRect(6, 8, 12, 6);
  
  // Glowing eyes
  ctx.fillStyle = palette.accent;
  ctx.fillRect(8, 10, 3, 2);
  ctx.fillRect(13, 10, 3, 2);
  
  // Armored body
  ctx.fillStyle = palette.secondary;
  ctx.fillRect(4, 14, 16, 6);
  
  // Armor details
  ctx.fillStyle = palette.accent;
  ctx.fillRect(6, 16, 4, 2);
  ctx.fillRect(14, 16, 4, 2);
  
  // Legs
  ctx.fillStyle = palette.primary;
  const legOffset = frame % 2 === 0 ? 0 : 2;
  ctx.fillRect(5 + legOffset, 20, 5, 4);
  ctx.fillRect(14 - legOffset, 20, 5, 4);
}

/**
 * Generate tileset
 */
export function generateTileset(scene: Phaser.Scene, theme: string = 'cave'): void {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const tileSize = 16;
  const tileCount = 10;
  
  canvas.width = tileSize * tileCount;
  canvas.height = tileSize;
  
  // Theme-specific colors
  const colors = getThemeColors(theme);
  
  // Tile 0: Void
  ctx.fillStyle = colors.void;
  ctx.fillRect(0, 0, tileSize, tileSize);
  
  // Tile 1: Floor
  ctx.fillStyle = colors.floor;
  ctx.fillRect(tileSize, 0, tileSize, tileSize);
  addTexture(ctx, tileSize, 0, tileSize, tileSize, colors.floorDetail, 0.3);
  
  // Tile 2: Wall top
  ctx.fillStyle = colors.wallTop;
  ctx.fillRect(tileSize * 2, 0, tileSize, tileSize);
  ctx.fillStyle = colors.wallAccent;
  ctx.fillRect(tileSize * 2, tileSize - 4, tileSize, 4);
  
  // Tile 3: Wall mid
  ctx.fillStyle = colors.wallMid;
  ctx.fillRect(tileSize * 3, 0, tileSize, tileSize);
  addTexture(ctx, tileSize * 3, 0, tileSize, tileSize, colors.wallDetail, 0.2);
  
  // Tile 4: Wall bottom
  ctx.fillStyle = colors.wallBottom;
  ctx.fillRect(tileSize * 4, 0, tileSize, tileSize);
  ctx.fillStyle = colors.wallAccent;
  ctx.fillRect(tileSize * 4, 0, tileSize, 4);
  
  // Tile 5: Spikes
  ctx.fillStyle = colors.floor;
  ctx.fillRect(tileSize * 5, 0, tileSize, tileSize);
  ctx.fillStyle = '#c0c0c0';
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(tileSize * 5 + i * 4, tileSize);
    ctx.lineTo(tileSize * 5 + i * 4 + 2, 4);
    ctx.lineTo(tileSize * 5 + i * 4 + 4, tileSize);
    ctx.fill();
  }
  
  // Tile 6: Ladder
  ctx.fillStyle = colors.floor;
  ctx.fillRect(tileSize * 6, 0, tileSize, tileSize);
  ctx.fillStyle = '#8b4513';
  ctx.fillRect(tileSize * 6 + 2, 0, 2, tileSize);
  ctx.fillRect(tileSize * 6 + 12, 0, 2, tileSize);
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(tileSize * 6 + 2, i * 4 + 2, 12, 2);
  }
  
  // Tile 7: Exit
  ctx.fillStyle = '#00ff00';
  ctx.fillRect(tileSize * 7, 0, tileSize, tileSize);
  ctx.fillStyle = '#00aa00';
  ctx.fillRect(tileSize * 7 + 4, 4, 8, 8);
  // Glowing effect
  ctx.fillStyle = 'rgba(0, 255, 0, 0.3)';
  ctx.fillRect(tileSize * 7 + 2, 2, 12, 12);
  
  // Tile 8: Locked door
  ctx.fillStyle = '#8b4513';
  ctx.fillRect(tileSize * 8, 0, tileSize, tileSize);
  ctx.fillStyle = '#ffd700';
  ctx.fillRect(tileSize * 8 + 6, 6, 4, 4);
  ctx.fillRect(tileSize * 8 + 7, 8, 2, 6);
  
  // Tile 9: Open door
  ctx.fillStyle = colors.void;
  ctx.fillRect(tileSize * 9, 0, tileSize, tileSize);
  ctx.fillStyle = '#4a3020';
  ctx.fillRect(tileSize * 9, 0, 3, tileSize);
  
  scene.textures.addCanvas('tiles', canvas);
}

/**
 * Get theme-specific colors
 */
function getThemeColors(theme: string): Record<string, string> {
  const themes: Record<string, Record<string, string>> = {
    cave: {
      void: '#0a0a0a',
      floor: '#4a4a4a',
      floorDetail: '#3a3a3a',
      wallTop: '#2a2a2a',
      wallMid: '#333333',
      wallBottom: '#2a2a2a',
      wallAccent: '#1a1a1a',
      wallDetail: '#252525'
    },
    temple: {
      void: '#1a1408',
      floor: '#8b7355',
      floorDetail: '#7a6244',
      wallTop: '#6b5335',
      wallMid: '#7a6244',
      wallBottom: '#5b4325',
      wallAccent: '#4a3215',
      wallDetail: '#6a5234'
    },
    fortress: {
      void: '#0a0a0a',
      floor: '#606060',
      floorDetail: '#505050',
      wallTop: '#404040',
      wallMid: '#484848',
      wallBottom: '#353535',
      wallAccent: '#252525',
      wallDetail: '#3a3a3a'
    }
  };
  
  return themes[theme] || themes.cave;
}

/**
 * Add noise texture to a tile
 */
function addTexture(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  color: string,
  density: number
): void {
  ctx.fillStyle = color;
  
  for (let i = 0; i < width * height * density; i++) {
    const px = x + Math.floor(Math.random() * width);
    const py = y + Math.floor(Math.random() * height);
    ctx.fillRect(px, py, 1, 1);
  }
}

/**
 * Generate item sprites
 */
export function generateItemSprites(scene: Phaser.Scene): void {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  
  canvas.width = 16 * 5;
  canvas.height = 16;
  
  // Health potion (red)
  ctx.fillStyle = '#ff0000';
  ctx.fillRect(2, 4, 12, 10);
  ctx.fillStyle = '#ff6666';
  ctx.fillRect(4, 6, 3, 3);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(6, 2, 4, 2);
  
  // Power up (yellow star)
  ctx.fillStyle = '#ffd700';
  ctx.beginPath();
  ctx.moveTo(24, 2);
  ctx.lineTo(26, 8);
  ctx.lineTo(32, 8);
  ctx.lineTo(27, 12);
  ctx.lineTo(29, 18);
  ctx.lineTo(24, 14);
  ctx.lineTo(19, 18);
  ctx.lineTo(21, 12);
  ctx.lineTo(16, 8);
  ctx.lineTo(22, 8);
  ctx.closePath();
  ctx.fill();
  
  // Key (gold)
  ctx.fillStyle = '#ffd700';
  ctx.fillRect(36, 4, 4, 8);
  ctx.fillRect(38, 4, 6, 4);
  ctx.fillRect(42, 4, 2, 2);
  ctx.fillRect(42, 6, 4, 2);
  
  // Speed boost (blue lightning)
  ctx.fillStyle = '#00bfff';
  ctx.beginPath();
  ctx.moveTo(56, 2);
  ctx.lineTo(52, 8);
  ctx.lineTo(58, 8);
  ctx.lineTo(54, 14);
  ctx.lineTo(62, 6);
  ctx.lineTo(56, 6);
  ctx.lineTo(60, 2);
  ctx.closePath();
  ctx.fill();
  
  // Extra life (heart)
  ctx.fillStyle = '#ff1493';
  ctx.fillRect(68, 4, 4, 4);
  ctx.fillRect(76, 4, 4, 4);
  ctx.fillRect(68, 6, 12, 4);
  ctx.fillRect(70, 10, 8, 2);
  ctx.fillRect(72, 12, 4, 2);
  
  scene.textures.addCanvas('items', canvas);
}

/**
 * Generate UI elements
 */
export function generateUIElements(scene: Phaser.Scene): void {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  
  canvas.width = 256;
  canvas.height = 64;
  
  // Health bar empty
  ctx.fillStyle = '#16213e';
  ctx.fillRect(0, 0, 120, 12);
  ctx.strokeStyle = '#0f3460';
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, 120, 12);
  
  // Health bar full
  ctx.fillStyle = '#e94560';
  ctx.fillRect(2, 2, 116, 8);
  
  // Mana bar empty
  ctx.fillStyle = '#16213e';
  ctx.fillRect(0, 16, 100, 10);
  ctx.strokeStyle = '#0f3460';
  ctx.strokeRect(0, 16, 100, 10);
  
  // Mana bar full
  ctx.fillStyle = '#00aaff';
  ctx.fillRect(2, 18, 96, 6);
  
  // Button states
  ctx.fillStyle = '#e94560';
  ctx.fillRect(0, 32, 32, 32);
  ctx.fillStyle = '#16213e';
  ctx.fillRect(2, 34, 28, 28);
  
  ctx.fillStyle = '#c0c0c0';
  ctx.fillRect(32, 32, 32, 32);
  ctx.fillStyle = '#16213e';
  ctx.fillRect(34, 34, 28, 28);
  
  scene.textures.addCanvas('ui', canvas);
}

/**
 * Generate all game sprites
 */
export function generateAllSprites(scene: Phaser.Scene, theme: string = 'cave'): void {
  generatePlayerSprites(scene);
  generateEnemySprites(scene);
  generateTileset(scene, theme);
  generateItemSprites(scene);
  generateUIElements(scene);
}
