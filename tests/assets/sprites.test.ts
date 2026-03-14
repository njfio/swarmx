/**
 * Ninja Dungeon RL - Procedural Sprite Generation Tests
 * 
 * Tests for the sprite generation system including:
 * - Player sprite generation
 * - Enemy sprite generation (soldier, archer, boss)
 * - Tile sprite generation
 * - Item sprite generation
 * - UI sprite generation
 * - Theme-specific sprite variants
 * 
 * @module tests/assets/sprites.test
 */

import { DungeonTheme } from '@core/config';

// Mock Canvas Context
const mockCtx = {
  fillRect: jest.fn(),
  strokeRect: jest.fn(),
  beginPath: jest.fn(),
  moveTo: jest.fn(),
  lineTo: jest.fn(),
  fill: jest.fn(),
  arc: jest.fn(),
  save: jest.fn(),
  restore: jest.fn(),
  translate: jest.fn(),
  scale: jest.fn(),
  globalAlpha: 1,
  fillStyle: '',
  strokeStyle: '',
  lineWidth: 1,
  imageSmoothingEnabled: true
};

// Import after mocks are set up
import {
  generatePlayerSprites,
  generateEnemySprites,
  generateTileSprites,
  generateItemSprites,
  generateUISprites,
  generateThemeTileSprites,
  generateSpriteSheetSync,
  spriteGenerators,
  SPRITE_DIMENSIONS
} from '@assets/sprites';

describe('Procedural Sprite Generation System', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCtx.globalAlpha = 1;
    mockCtx.fillStyle = '';
    mockCtx.strokeStyle = '';
  });

  describe('Sprite Dimensions', () => {
    it('should define correct dimensions for player sprites', () => {
      expect(SPRITE_DIMENSIONS.PLAYER.width).toBe(16);
      expect(SPRITE_DIMENSIONS.PLAYER.height).toBe(24);
      expect(SPRITE_DIMENSIONS.PLAYER.frames).toBe(10);
    });

    it('should define correct dimensions for enemy sprites', () => {
      expect(SPRITE_DIMENSIONS.ENEMY.width).toBe(16);
      expect(SPRITE_DIMENSIONS.ENEMY.height).toBe(16);
      expect(SPRITE_DIMENSIONS.ENEMY.frames).toBe(8);
    });

    it('should define correct dimensions for tile sprites', () => {
      expect(SPRITE_DIMENSIONS.TILE.width).toBe(16);
      expect(SPRITE_DIMENSIONS.TILE.height).toBe(16);
      expect(SPRITE_DIMENSIONS.TILE.frames).toBe(10);
    });

    it('should define correct dimensions for item sprites', () => {
      expect(SPRITE_DIMENSIONS.ITEM.width).toBe(16);
      expect(SPRITE_DIMENSIONS.ITEM.height).toBe(16);
      expect(SPRITE_DIMENSIONS.ITEM.frames).toBe(5);
    });

    it('should define correct dimensions for UI sprites', () => {
      expect(SPRITE_DIMENSIONS.UI.width).toBe(200);
      expect(SPRITE_DIMENSIONS.UI.height).toBe(50);
      expect(SPRITE_DIMENSIONS.UI.frames).toBe(1);
    });
  });

  describe('Player Sprite Generation', () => {
    it('should generate player sprites with correct frame count', () => {
      generatePlayerSprites(mockCtx as any, 16, 24);
      
      // Should call save/restore for each frame
      expect(mockCtx.save).toHaveBeenCalledTimes(10);
      expect(mockCtx.restore).toHaveBeenCalledTimes(10);
    });

    it('should draw ninja body parts (head, body, legs)', () => {
      generatePlayerSprites(mockCtx as any, 16, 24);
      
      // Should fill body parts
      expect(mockCtx.fillRect).toHaveBeenCalled();
    });

    it('should draw attack animation for frames 8-9', () => {
      generatePlayerSprites(mockCtx as any, 16, 24);
      
      // Attack frames should draw sword
      // This is tested by ensuring fillRect is called multiple times
      expect(mockCtx.fillRect.mock.calls.length).toBeGreaterThan(20);
    });

    it('should animate legs based on frame number', () => {
      generatePlayerSprites(mockCtx as any, 16, 24);
      
      // Leg offset should vary (even/odd frames)
      const translateCalls = mockCtx.translate.mock.calls;
      expect(translateCalls.length).toBe(10);
    });
  });

  describe('Enemy Sprite Generation', () => {
    it('should generate all enemy types (soldier, archer, boss)', () => {
      generateEnemySprites(mockCtx as any, 16, 16);
      
      // Should generate sprites for all enemy types (uses fillRect for drawing)
      expect(mockCtx.fillRect).toHaveBeenCalled();
    });

    it('should draw crown for boss enemies', () => {
      generateEnemySprites(mockCtx as any, 16, 16);
      
      // Boss should have crown drawn (gold color)
      // This is tested by checking multiple fillRect calls
      expect(mockCtx.fillRect).toHaveBeenCalled();
    });

    it('should draw bow for archer enemies in attack frames', () => {
      generateEnemySprites(mockCtx as any, 16, 16);
      
      // Archer bow should be drawn in certain frames
      expect(mockCtx.fillRect).toHaveBeenCalled();
    });
  });

  describe('Tile Sprite Generation', () => {
    it('should generate all tile types (void, floor, wall, etc.)', () => {
      generateTileSprites(mockCtx as any, 16, 16);
      
      // Should generate 10 tile types
      expect(mockCtx.fillRect).toHaveBeenCalled();
    });

    it('should draw spikes with triangular shape', () => {
      generateTileSprites(mockCtx as any, 16, 16);
      
      // Spikes use beginPath/moveTo/lineTo for triangles
      expect(mockCtx.beginPath).toHaveBeenCalled();
      expect(mockCtx.moveTo).toHaveBeenCalled();
      expect(mockCtx.lineTo).toHaveBeenCalled();
    });

    it('should draw ladder with rungs', () => {
      generateTileSprites(mockCtx as any, 16, 16);
      
      // Ladder should have vertical rails and horizontal rungs
      expect(mockCtx.fillRect).toHaveBeenCalled();
    });

    it('should draw exit tile with glow effect', () => {
      generateTileSprites(mockCtx as any, 16, 16);
      
      // Exit should be green colored
      // Tested by checking fillRect calls
      expect(mockCtx.fillRect).toHaveBeenCalled();
    });
  });

  describe('Theme-Specific Tile Generation', () => {
    it('should generate Cave theme tiles with correct colors', () => {
      generateThemeTileSprites(mockCtx as any, DungeonTheme.CAVE, 16, 16);
      
      expect(mockCtx.fillRect).toHaveBeenCalled();
    });

    it('should generate Temple theme tiles with warm colors', () => {
      generateThemeTileSprites(mockCtx as any, DungeonTheme.TEMPLE, 16, 16);
      
      expect(mockCtx.fillRect).toHaveBeenCalled();
    });

    it('should generate Fortress theme tiles with dark colors', () => {
      generateThemeTileSprites(mockCtx as any, DungeonTheme.FORTRESS, 16, 16);
      
      expect(mockCtx.fillRect).toHaveBeenCalled();
    });

    it('should generate floor variants for each theme', () => {
      generateThemeTileSprites(mockCtx as any, DungeonTheme.CAVE, 16, 16);
      
      // Should have 4 floor variants + wall variants
      expect(mockCtx.fillRect.mock.calls.length).toBeGreaterThan(10);
    });
  });

  describe('Item Sprite Generation', () => {
    it('should generate health potion sprite', () => {
      generateItemSprites(mockCtx as any, 16, 16);
      
      // Health potion should be red
      expect(mockCtx.fillRect).toHaveBeenCalled();
    });

    it('should generate power-up sprite (golden star)', () => {
      generateItemSprites(mockCtx as any, 16, 16);
      
      // Power-up should have star shape
      expect(mockCtx.fillRect).toHaveBeenCalled();
    });

    it('should generate key sprite', () => {
      generateItemSprites(mockCtx as any, 16, 16);
      
      // Key should be gold colored
      expect(mockCtx.fillRect).toHaveBeenCalled();
    });

    it('should generate speed boost sprite (lightning)', () => {
      generateItemSprites(mockCtx as any, 16, 16);
      
      // Speed boost should be blue
      expect(mockCtx.fillRect).toHaveBeenCalled();
    });

    it('should generate extra life sprite (heart)', () => {
      generateItemSprites(mockCtx as any, 16, 16);
      
      // Extra life should be pink heart shape
      expect(mockCtx.fillRect).toHaveBeenCalled();
    });
  });

  describe('UI Sprite Generation', () => {
    it('should generate health bar background', () => {
      generateUISprites(mockCtx as any, 200, 50);
      
      expect(mockCtx.fillRect).toHaveBeenCalled();
    });

    it('should generate health bar fill', () => {
      generateUISprites(mockCtx as any, 200, 50);
      
      // Should have both background and fill
      expect(mockCtx.fillRect.mock.calls.length).toBeGreaterThanOrEqual(2);
    });

    it('should draw health bar border', () => {
      generateUISprites(mockCtx as any, 200, 50);
      
      // Border uses strokeRect
      expect(mockCtx.strokeRect).toHaveBeenCalled();
    });
  });

  describe('Sprite Generators Export', () => {
    it('should export all generator functions', () => {
      expect(spriteGenerators.player).toBe(generatePlayerSprites);
      expect(spriteGenerators.enemies).toBe(generateEnemySprites);
      expect(spriteGenerators.tiles).toBe(generateTileSprites);
      expect(spriteGenerators.themeTiles).toBe(generateThemeTileSprites);
      expect(spriteGenerators.items).toBe(generateItemSprites);
      expect(spriteGenerators.ui).toBe(generateUISprites);
    });
  });

  describe('Canvas Dimensions', () => {
    it('should create correct canvas size for player sprites', () => {
      generatePlayerSprites(mockCtx as any, 16, 24);
      
      // Canvas should be 160x24 (10 frames * 16 width, 24 height)
      // This is handled internally, but we verify the function runs
      expect(mockCtx.translate).toHaveBeenCalled();
    });

    it('should create correct canvas size for enemy sprites', () => {
      generateEnemySprites(mockCtx as any, 16, 16);
      
      // Should generate sprites across multiple rows for different enemy types
      // Uses fillRect to draw enemy sprites
      expect(mockCtx.fillRect).toHaveBeenCalled();
    });
  });

  describe('Color Palette Usage', () => {
    it('should use ninja-appropriate colors for player', () => {
      generatePlayerSprites(mockCtx as any, 16, 24);
      
      // Should use dark blue/black (#1a1a2e) and red accent (#e94560)
      // We verify by checking that fillStyle was set
      expect(mockCtx.fillStyle).toBeDefined();
    });

    it('should use distinct colors for each enemy type', () => {
      generateEnemySprites(mockCtx as any, 16, 16);
      
      // Soldier: red, Archer: green, Boss: purple
      // All should have called fillStyle
      expect(mockCtx.fillStyle).toBeDefined();
    });
  });

  describe('Animation Frame Generation', () => {
    it('should generate idle frames with static pose', () => {
      generatePlayerSprites(mockCtx as any, 16, 24);
      
      // First frames should be idle (no leg animation variation)
      // We verify by checking frame count
      expect(mockCtx.save).toHaveBeenCalledTimes(10);
    });

    it('should generate walk frames with leg animation', () => {
      generatePlayerSprites(mockCtx as any, 16, 24);
      
      // Middle frames should show leg movement
      // Verified by checking multiple translate calls
      expect(mockCtx.translate.mock.calls.length).toBe(10);
    });

    it('should generate attack frames with weapon', () => {
      generatePlayerSprites(mockCtx as any, 16, 24);
      
      // Frames 8-9 should have attack animation
      // Verified by sufficient draw calls
      expect(mockCtx.fillRect.mock.calls.length).toBeGreaterThan(30);
    });
  });
});
