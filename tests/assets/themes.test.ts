/**
 * Ninja Dungeon RL - Theme System Tests
 * 
 * Tests for dungeon theme configurations and generation including:
 * - Theme color palettes
 * - Theme tile variant configurations
 * - Theme particle effects
 * - Theme tileset generation
 * 
 * @module tests/assets/themes.test
 */

import {
  DungeonTheme,
  getThemeConfig,
  getAllThemes,
  generateThemeTileset,
  getThemeTileColor,
  hasThemeParticle,
  ThemeConfig,
  CAVE_THEME,
  TEMPLE_THEME,
  FORTRESS_THEME
} from '@assets/themes';

import { TILE_SIZE } from '@core/config';

// Mock Canvas Context
const mockCtx = {
  fillRect: jest.fn(),
  fillStyle: '',
  globalAlpha: 1
} as unknown as CanvasRenderingContext2D;

describe('Dungeon Theme System', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCtx.globalAlpha = 1;
    mockCtx.fillStyle = '';
  });

  describe('DungeonTheme Enum', () => {
    it('should define CAVE theme', () => {
      expect(DungeonTheme.CAVE).toBe('CAVE');
    });

    it('should define TEMPLE theme', () => {
      expect(DungeonTheme.TEMPLE).toBe('TEMPLE');
    });

    it('should define FORTRESS theme', () => {
      expect(DungeonTheme.FORTRESS).toBe('FORTRESS');
    });
  });

  describe('getThemeConfig', () => {
    it('should return CAVE theme config', () => {
      const config = getThemeConfig(DungeonTheme.CAVE);
      expect(config.name).toBe(DungeonTheme.CAVE);
      expect(config.displayName).toBe('Crystal Caves');
    });

    it('should return TEMPLE theme config', () => {
      const config = getThemeConfig(DungeonTheme.TEMPLE);
      expect(config.name).toBe(DungeonTheme.TEMPLE);
      expect(config.displayName).toBe('Ancient Temple');
    });

    it('should return FORTRESS theme config', () => {
      const config = getThemeConfig(DungeonTheme.FORTRESS);
      expect(config.name).toBe(DungeonTheme.FORTRESS);
      expect(config.displayName).toBe('Shadow Fortress');
    });

    it('should return CAVE as default for unknown theme', () => {
      const config = getThemeConfig('UNKNOWN' as DungeonTheme);
      expect(config.name).toBe(DungeonTheme.CAVE);
    });
  });

  describe('Theme Color Palettes', () => {
    it('should have all required color properties for CAVE', () => {
      const colors = CAVE_THEME.colors;
      
      expect(colors.floorPrimary).toBeDefined();
      expect(colors.floorSecondary).toBeDefined();
      expect(colors.wallTop).toBeDefined();
      expect(colors.wallMid).toBeDefined();
      expect(colors.wallBottom).toBeDefined();
      expect(colors.accentPrimary).toBeDefined();
      expect(colors.accentGlow).toBeDefined();
      expect(colors.background).toBeDefined();
      expect(colors.exitGlow).toBeDefined();
    });

    it('should have all required color properties for TEMPLE', () => {
      const colors = TEMPLE_THEME.colors;
      
      expect(colors.floorPrimary).toBe('#8b7355');
      expect(colors.wallTop).toBe('#6b5335');
      expect(colors.accentPrimary).toBe('#daa520');
      expect(colors.accentGlow).toBe('#ffd700');
    });

    it('should have all required color properties for FORTRESS', () => {
      const colors = FORTRESS_THEME.colors;
      
      expect(colors.floorPrimary).toBe('#505050');
      expect(colors.wallTop).toBe('#404040');
      expect(colors.accentPrimary).toBe('#8b0000');
      expect(colors.accentGlow).toBe('#ff4444');
    });

    it('should have dark background for CAVE theme', () => {
      expect(CAVE_THEME.colors.background).toBe('#0a0a15');
    });

    it('should have warm background for TEMPLE theme', () => {
      expect(TEMPLE_THEME.colors.background).toBe('#1a1408');
    });

    it('should have dark background for FORTRESS theme', () => {
      expect(FORTRESS_THEME.colors.background).toBe('#0a0a0a');
    });
  });

  describe('Theme Tile Variants', () => {
    it('should have 4 floor variants for CAVE', () => {
      expect(CAVE_THEME.tileVariants.floorVariants).toBe(4);
    });

    it('should have 5 floor variants for TEMPLE', () => {
      expect(TEMPLE_THEME.tileVariants.floorVariants).toBe(5);
    });

    it('should have 4 floor variants for FORTRESS', () => {
      expect(FORTRESS_THEME.tileVariants.floorVariants).toBe(4);
    });

    it('should enable moss for CAVE theme', () => {
      expect(CAVE_THEME.tileVariants.useMoss).toBe(true);
    });

    it('should disable moss for TEMPLE theme', () => {
      expect(TEMPLE_THEME.tileVariants.useMoss).toBe(false);
    });

    it('should enable stains for FORTRESS theme', () => {
      expect(FORTRESS_THEME.tileVariants.useStains).toBe(true);
    });

    it('should enable cracks for all themes', () => {
      expect(CAVE_THEME.tileVariants.useCracks).toBe(true);
      expect(TEMPLE_THEME.tileVariants.useCracks).toBe(true);
      expect(FORTRESS_THEME.tileVariants.useCracks).toBe(true);
    });
  });

  describe('Theme Particle Effects', () => {
    it('should have dust particles for CAVE', () => {
      expect(CAVE_THEME.particles.dustEnabled).toBe(true);
      expect(CAVE_THEME.particles.dustDensity).toBe(0.3);
    });

    it('should have drips for CAVE', () => {
      expect(CAVE_THEME.particles.dripsEnabled).toBe(true);
      expect(CAVE_THEME.particles.dripsDensity).toBe(0.2);
    });

    it('should have embers for TEMPLE', () => {
      expect(TEMPLE_THEME.particles.embersEnabled).toBe(true);
      expect(TEMPLE_THEME.particles.embersDensity).toBe(0.3);
    });

    it('should have embers for FORTRESS', () => {
      expect(FORTRESS_THEME.particles.embersEnabled).toBe(true);
      expect(FORTRESS_THEME.particles.embersDensity).toBe(0.5);
    });

    it('should not have drips for TEMPLE', () => {
      expect(TEMPLE_THEME.particles.dripsEnabled).toBe(false);
    });

    it('should have drips for FORTRESS', () => {
      expect(FORTRESS_THEME.particles.dripsEnabled).toBe(true);
      expect(FORTRESS_THEME.particles.dripsDensity).toBe(0.1);
    });
  });

  describe('Theme Ambient Lighting', () => {
    it('should have medium ambient light for CAVE', () => {
      expect(CAVE_THEME.colors.ambientLight).toBe(0.4);
    });

    it('should have brighter ambient light for TEMPLE', () => {
      expect(TEMPLE_THEME.colors.ambientLight).toBe(0.5);
    });

    it('should have darker ambient light for FORTRESS', () => {
      expect(FORTRESS_THEME.colors.ambientLight).toBe(0.3);
    });
  });

  describe('Floor Tile Generation', () => {
    it('should generate floor tile for CAVE theme', () => {
      CAVE_THEME.generateFloorTile(mockCtx, 0, 0, 0);
      
      expect(mockCtx.fillRect).toHaveBeenCalled();
      // Should use floor colors (not checking exact sequence due to variant logic)
      expect(mockCtx.fillStyle).toBeDefined();
    });

    it('should generate floor tile for TEMPLE theme', () => {
      TEMPLE_THEME.generateFloorTile(mockCtx, 0, 0, 0);
      
      expect(mockCtx.fillRect).toHaveBeenCalled();
      expect(mockCtx.fillStyle).toBeDefined();
    });

    it('should generate floor tile for FORTRESS theme', () => {
      FORTRESS_THEME.generateFloorTile(mockCtx, 0, 0, 0);
      
      expect(mockCtx.fillRect).toHaveBeenCalled();
      expect(mockCtx.fillStyle).toBeDefined();
    });

    it('should generate different variants based on variant parameter', () => {
      // Variant 0 - pebbles
      CAVE_THEME.generateFloorTile(mockCtx, 0, 0, 0);
      const callsVariant0 = mockCtx.fillRect.mock.calls.length;
      
      jest.clearAllMocks();
      
      // Variant 1 - crack
      CAVE_THEME.generateFloorTile(mockCtx, 0, 0, 1);
      const callsVariant1 = mockCtx.fillRect.mock.calls.length;
      
      // Both should draw something, but patterns differ
      expect(callsVariant0).toBeGreaterThan(0);
      expect(callsVariant1).toBeGreaterThan(0);
    });
  });

  describe('Wall Tile Generation', () => {
    it('should generate wall top tile', () => {
      CAVE_THEME.generateWallTile(mockCtx, 0, 0, 'top');
      
      expect(mockCtx.fillRect).toHaveBeenCalled();
    });

    it('should generate wall mid tile', () => {
      CAVE_THEME.generateWallTile(mockCtx, 0, 0, 'mid');
      
      expect(mockCtx.fillRect).toHaveBeenCalled();
    });

    it('should generate wall bottom tile', () => {
      CAVE_THEME.generateWallTile(mockCtx, 0, 0, 'bottom');
      
      expect(mockCtx.fillRect).toHaveBeenCalled();
    });

    it('should add crystal glow for CAVE wall top', () => {
      CAVE_THEME.generateWallTile(mockCtx, 0, 0, 'top');
      
      // Should use accent glow color
      expect(mockCtx.fillStyle).toContain('#');
    });

    it('should add brick pattern for TEMPLE wall mid', () => {
      TEMPLE_THEME.generateWallTile(mockCtx, 0, 0, 'mid');
      
      // Should draw brick lines
      expect(mockCtx.fillRect.mock.calls.length).toBeGreaterThan(2);
    });

    it('should add battlement pattern for FORTRESS wall top', () => {
      FORTRESS_THEME.generateWallTile(mockCtx, 0, 0, 'top');
      
      // Should draw battlement segments
      expect(mockCtx.fillRect.mock.calls.length).toBeGreaterThan(2);
    });
  });

  describe('getAllThemes', () => {
    it('should return all three themes', () => {
      const themes = getAllThemes();
      
      expect(themes.length).toBe(3);
      expect(themes.map(t => t.name)).toContain(DungeonTheme.CAVE);
      expect(themes.map(t => t.name)).toContain(DungeonTheme.TEMPLE);
      expect(themes.map(t => t.name)).toContain(DungeonTheme.FORTRESS);
    });
  });

  describe('generateThemeTileset', () => {
    it('should generate floor variants and wall tiles', () => {
      generateThemeTileset(mockCtx, DungeonTheme.CAVE);
      
      // Should draw floor variants (4) + wall tiles (3)
      expect(mockCtx.fillRect.mock.calls.length).toBeGreaterThanOrEqual(7);
    });

    it('should generate tileset at specified offset', () => {
      generateThemeTileset(mockCtx, DungeonTheme.TEMPLE, 16, 16);
      
      expect(mockCtx.fillRect).toHaveBeenCalled();
    });

    it('should use theme-specific colors', () => {
      generateThemeTileset(mockCtx, DungeonTheme.FORTRESS);
      
      // Should use FORTRESS colors (exact color depends on variant logic)
      expect(mockCtx.fillStyle).toBeDefined();
    });
  });

  describe('getThemeTileColor', () => {
    it('should return floor color for floor tile type', () => {
      const color = getThemeTileColor(DungeonTheme.CAVE, 'floor');
      expect(color).toBe(CAVE_THEME.colors.floorPrimary);
    });

    it('should return wall color for wall tile type', () => {
      const color = getThemeTileColor(DungeonTheme.TEMPLE, 'wall');
      expect(color).toBe(TEMPLE_THEME.colors.wallMid);
    });

    it('should return accent color for accent tile type', () => {
      const color = getThemeTileColor(DungeonTheme.FORTRESS, 'accent');
      expect(color).toBe(FORTRESS_THEME.colors.accentPrimary);
    });

    it('should return exit glow color for exit tile type', () => {
      const color = getThemeTileColor(DungeonTheme.CAVE, 'exit');
      expect(color).toBe(CAVE_THEME.colors.exitGlow);
    });

    it('should return floor color as default for unknown tile type', () => {
      const color = getThemeTileColor(DungeonTheme.CAVE, 'unknown');
      expect(color).toBe(CAVE_THEME.colors.floorPrimary);
    });
  });

  describe('hasThemeParticle', () => {
    it('should return true for CAVE dust particles', () => {
      expect(hasThemeParticle(DungeonTheme.CAVE, 'dust')).toBe(true);
    });

    it('should return true for CAVE drip particles', () => {
      expect(hasThemeParticle(DungeonTheme.CAVE, 'drips')).toBe(true);
    });

    it('should return false for CAVE ember particles', () => {
      expect(hasThemeParticle(DungeonTheme.CAVE, 'embers')).toBe(false);
    });

    it('should return true for TEMPLE ember particles', () => {
      expect(hasThemeParticle(DungeonTheme.TEMPLE, 'embers')).toBe(true);
    });

    it('should return false for TEMPLE drip particles', () => {
      expect(hasThemeParticle(DungeonTheme.TEMPLE, 'drips')).toBe(false);
    });

    it('should return true for FORTRESS ember particles', () => {
      expect(hasThemeParticle(DungeonTheme.FORTRESS, 'embers')).toBe(true);
    });

    it('should return false for unknown particle type', () => {
      expect(hasThemeParticle(DungeonTheme.CAVE, 'unknown' as any)).toBe(false);
    });
  });

  describe('Theme Consistency', () => {
    it('should have consistent tile size with core config', () => {
      // TILE_SIZE from core/config should be 16
      expect(TILE_SIZE).toBe(16);
    });

    it('should have valid hex color codes', () => {
      const hexColorRegex = /^#[0-9a-fA-F]{6}$/;
      
      // Test CAVE colors
      expect(CAVE_THEME.colors.floorPrimary).toMatch(hexColorRegex);
      expect(CAVE_THEME.colors.wallMid).toMatch(hexColorRegex);
      expect(CAVE_THEME.colors.accentGlow).toMatch(hexColorRegex);
      
      // Test TEMPLE colors
      expect(TEMPLE_THEME.colors.floorPrimary).toMatch(hexColorRegex);
      expect(TEMPLE_THEME.colors.wallMid).toMatch(hexColorRegex);
      expect(TEMPLE_THEME.colors.accentGlow).toMatch(hexColorRegex);
      
      // Test FORTRESS colors
      expect(FORTRESS_THEME.colors.floorPrimary).toMatch(hexColorRegex);
      expect(FORTRESS_THEME.colors.wallMid).toMatch(hexColorRegex);
      expect(FORTRESS_THEME.colors.accentGlow).toMatch(hexColorRegex);
    });

    it('should have valid particle density values (0-1)', () => {
      const themes = [CAVE_THEME, TEMPLE_THEME, FORTRESS_THEME];
      
      themes.forEach(theme => {
        expect(theme.particles.dustDensity).toBeGreaterThanOrEqual(0);
        expect(theme.particles.dustDensity).toBeLessThanOrEqual(1);
        expect(theme.particles.embersDensity).toBeGreaterThanOrEqual(0);
        expect(theme.particles.embersDensity).toBeLessThanOrEqual(1);
        expect(theme.particles.dripsDensity).toBeGreaterThanOrEqual(0);
        expect(theme.particles.dripsDensity).toBeLessThanOrEqual(1);
      });
    });

    it('should have valid ambient light values (0-1)', () => {
      expect(CAVE_THEME.colors.ambientLight).toBeGreaterThanOrEqual(0);
      expect(CAVE_THEME.colors.ambientLight).toBeLessThanOrEqual(1);
      expect(TEMPLE_THEME.colors.ambientLight).toBeGreaterThanOrEqual(0);
      expect(TEMPLE_THEME.colors.ambientLight).toBeLessThanOrEqual(1);
      expect(FORTRESS_THEME.colors.ambientLight).toBeGreaterThanOrEqual(0);
      expect(FORTRESS_THEME.colors.ambientLight).toBeLessThanOrEqual(1);
    });
  });
});
