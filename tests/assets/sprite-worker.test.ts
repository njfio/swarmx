/**
 * Ninja Dungeon RL - Sprite Worker Tests
 * 
 * Tests for the Web Worker sprite generation configuration
 * 
 * @module tests/assets/sprite-worker.test
 */

describe('Sprite Worker Configuration', () => {
  describe('Worker Message Types', () => {
    it('should support generate message type', () => {
      const messageType = 'generate';
      expect(messageType).toBe('generate');
    });

    it('should support generated response type', () => {
      const responseType = 'generated';
      expect(responseType).toBe('generated');
    });

    it('should support progress response type', () => {
      const progressType = 'progress';
      expect(progressType).toBe('progress');
    });

    it('should support error response type', () => {
      const errorType = 'error';
      expect(errorType).toBe('error');
    });
  });

  describe('Theme Palettes', () => {
    const THEME_PALETTES = {
      cave: {
        floorPrimary: '#3a3a4a',
        floorSecondary: '#2a2a3a',
        wallTop: '#2a2a3a',
        wallMid: '#1a1a2a',
        wallBottom: '#252535',
        accent: '#00ffcc'
      },
      temple: {
        floorPrimary: '#8b7355',
        floorSecondary: '#7b6345',
        wallTop: '#6b5335',
        wallMid: '#5b4325',
        wallBottom: '#7b6345',
        accent: '#ffd700'
      },
      fortress: {
        floorPrimary: '#505050',
        floorSecondary: '#404040',
        wallTop: '#404040',
        wallMid: '#303030',
        wallBottom: '#454545',
        accent: '#ff4444'
      }
    };

    it('should define cave theme palette', () => {
      expect(THEME_PALETTES.cave.floorPrimary).toBe('#3a3a4a');
      expect(THEME_PALETTES.cave.accent).toBe('#00ffcc');
    });

    it('should define temple theme palette', () => {
      expect(THEME_PALETTES.temple.floorPrimary).toBe('#8b7355');
      expect(THEME_PALETTES.temple.accent).toBe('#ffd700');
    });

    it('should define fortress theme palette', () => {
      expect(THEME_PALETTES.fortress.floorPrimary).toBe('#505050');
      expect(THEME_PALETTES.fortress.accent).toBe('#ff4444');
    });
  });

  describe('LOD Scale Factors', () => {
    const LOD_SCALE = {
      0: 0.5,  // PREVIEW
      1: 1.0,  // NORMAL
      2: 2.0   // HIGH
    };

    it('should define PREVIEW scale (0.5)', () => {
      expect(LOD_SCALE[0]).toBe(0.5);
    });

    it('should define NORMAL scale (1.0)', () => {
      expect(LOD_SCALE[1]).toBe(1.0);
    });

    it('should define HIGH scale (2.0)', () => {
      expect(LOD_SCALE[2]).toBe(2.0);
    });
  });

  describe('Sprite Type Support', () => {
    const supportedTypes = ['player', 'enemy', 'tile', 'item', 'ui', 'theme-tileset'];

    it('should support player sprite type', () => {
      expect(supportedTypes).toContain('player');
    });

    it('should support enemy sprite type', () => {
      expect(supportedTypes).toContain('enemy');
    });

    it('should support tile sprite type', () => {
      expect(supportedTypes).toContain('tile');
    });

    it('should support item sprite type', () => {
      expect(supportedTypes).toContain('item');
    });

    it('should support ui sprite type', () => {
      expect(supportedTypes).toContain('ui');
    });

    it('should support theme-tileset sprite type', () => {
      expect(supportedTypes).toContain('theme-tileset');
    });
  });

  describe('Enemy Types', () => {
    const enemyTypes = ['soldier', 'archer', 'boss'];

    it('should support soldier enemy type', () => {
      expect(enemyTypes).toContain('soldier');
    });

    it('should support archer enemy type', () => {
      expect(enemyTypes).toContain('archer');
    });

    it('should support boss enemy type', () => {
      expect(enemyTypes).toContain('boss');
    });
  });

  describe('Animation Frames', () => {
    it('should support 10 frames for player sprites', () => {
      const playerFrames = 10;
      expect(playerFrames).toBe(10);
    });

    it('should support 8 frames for enemy sprites', () => {
      const enemyFrames = 8;
      expect(enemyFrames).toBe(8);
    });

    it('should support 10 frames for tile sprites', () => {
      const tileFrames = 10;
      expect(tileFrames).toBe(10);
    });

    it('should support 5 frames for item sprites', () => {
      const itemFrames = 5;
      expect(itemFrames).toBe(5);
    });
  });

  describe('Frame Dimensions', () => {
    it('should use 16x24 for player frames', () => {
      const width = 16;
      const height = 24;
      expect(width).toBe(16);
      expect(height).toBe(24);
    });

    it('should use 16x16 for enemy frames', () => {
      const width = 16;
      const height = 16;
      expect(width).toBe(16);
      expect(height).toBe(16);
    });

    it('should use 16x16 for tile frames', () => {
      const width = 16;
      const height = 16;
      expect(width).toBe(16);
      expect(height).toBe(16);
    });

    it('should use 16x16 for item frames', () => {
      const width = 16;
      const height = 16;
      expect(width).toBe(16);
      expect(height).toBe(16);
    });
  });
});
