/**
 * Ninja Dungeon RL - Security Validator Tests
 * 
 * Comprehensive tests for dungeon security validation.
 * Tests cover schema validation, bounds checking, data sanitization,
 * and protection against common attack vectors.
 */

import {
  validateDungeonSecurity,
  computeChecksum,
  addChecksum,
  verifyChecksum,
  isValidCoordinate,
  getTileSafe,
  sanitizeTileArray,
  createSafeDefaultDungeon,
  safeLocalStorageGet,
  safeLocalStorageSet,
  loadDungeonSecurely,
  SecurityErrorCode,
  SecurityValidationResult,
  DIMENSION_CONSTRAINTS,
  MAX_CONSTRAINTS,
  VALID_TILE_TYPES,
  VALID_ROOM_TYPES
} from '@dungeon/security-validator';

import { TileType, RoomType, DungeonState } from '@types/index';

describe('Security Validator', () => {
  // Helper to create a minimal valid dungeon
  function createValidDungeon(overrides: Partial<any> = {}): any {
    const width = overrides.width || 51;
    const height = overrides.height || 51;
    const tileCount = width * height;
    
    return {
      seed: 42,
      width,
      height,
      theme: 'CAVE',
      tiles: new Array(tileCount).fill(TileType.FLOOR),
      explored: new Array(tileCount).fill(0),  // Must match tile count
      rooms: [{
        id: 0,
        x: 10,
        y: 10,
        width: 9,
        height: 9,
        type: RoomType.START,
        connected: true
      }],
      corridors: [],
      entryPosition: { x: 11, y: 11 },
      exitPosition: { x: 40, y: 40 },
      spawnPoints: [{ x: 20, y: 20 }],
      lootPoints: [{ x: 30, y: 30 }],
      ...overrides
    };
  }

  describe('validateDungeonSecurity', () => {
    describe('Valid Data', () => {
      it('should accept a properly formed dungeon', () => {
        const dungeon = createValidDungeon();
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(true);
        expect(result.errors).toHaveLength(0);
        expect(result.sanitized).toBeDefined();
      });

      it('should accept Uint8Array for tiles', () => {
        const dungeon = createValidDungeon({
          tiles: new Uint8Array(51 * 51).fill(TileType.FLOOR),
          explored: new Uint8Array(51 * 51).fill(0)
        });
        
        const result = validateDungeonSecurity(dungeon);
        expect(result.valid).toBe(true);
      });

      it('should handle minimal valid dungeon', () => {
        const dungeon = {
          seed: 1,
          width: 21,
          height: 21,
          theme: 'CAVE',
          tiles: new Array(441).fill(TileType.FLOOR),
          entryPosition: { x: 1, y: 1 },
          exitPosition: { x: 19, y: 19 },
          rooms: [{ id: 0, x: 0, y: 0, width: 5, height: 5, type: 'START' }],
          spawnPoints: [],
          lootPoints: []
        };
        
        const result = validateDungeonSecurity(dungeon);
        expect(result.valid).toBe(true);
      });
    });

    describe('Type Validation', () => {
      it('should reject null input', () => {
        const result = validateDungeonSecurity(null);
        expect(result.valid).toBe(false);
        expect(result.errors[0].code).toBe(SecurityErrorCode.INVALID_TYPE);
      });

      it('should reject array input', () => {
        const result = validateDungeonSecurity([]);
        expect(result.valid).toBe(false);
      });

      it('should reject primitive input', () => {
        const result = validateDungeonSecurity('not an object');
        expect(result.valid).toBe(false);
      });

      it('should reject non-number width', () => {
        // Create a valid dungeon first, then set width to a string
        const dungeon = createValidDungeon({ width: 51, height: 51 });
        dungeon.width = 'fifty-one';
        
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(false);
        expect(result.errors.some(e => e.field === 'width')).toBe(true);
      });

      it('should reject NaN width', () => {
        // Create a valid dungeon first, then set width to NaN
        const dungeon = createValidDungeon({ width: 51, height: 51 });
        dungeon.width = NaN;
        
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(false);
      });

      it('should reject Infinity width', () => {
        // Create a valid dungeon first, then set width to Infinity
        const dungeon = createValidDungeon({ width: 51, height: 51 });
        dungeon.width = Infinity;
        
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(false);
      });
    });

    describe('Dimension Validation', () => {
      it('should reject width below minimum', () => {
        const dungeon = createValidDungeon({ width: 19, height: 19 });
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(false);
        expect(result.errors.some(e => 
          e.code === SecurityErrorCode.INVALID_DIMENSION && e.field === 'width'
        )).toBe(true);
      });

      it('should reject width above maximum', () => {
        const dungeon = createValidDungeon({ width: 251, height: 251 });
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(false);
        expect(result.errors.some(e => 
          e.code === SecurityErrorCode.INVALID_DIMENSION && e.field === 'width'
        )).toBe(true);
      });

      it('should reject even width', () => {
        const dungeon = createValidDungeon({ width: 50, height: 50 });
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(false);
        expect(result.errors.some(e => e.code === SecurityErrorCode.EVEN_DIMENSION)).toBe(true);
      });

      it('should reject even height', () => {
        const dungeon = createValidDungeon({ width: 51, height: 50 });
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(false);
        expect(result.errors.some(e => 
          e.code === SecurityErrorCode.EVEN_DIMENSION && e.field === 'height'
        )).toBe(true);
      });

      it('should accept odd dimensions within range', () => {
        const dungeon = createValidDungeon({ width: 51, height: 51 });
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(true);
      });

      it('should accept minimum odd dimensions', () => {
        const width = 21;
        const height = 21;
        const tileCount = width * height;
        const dungeon = createValidDungeon({ 
          width, 
          height,
          tiles: new Array(tileCount).fill(TileType.FLOOR),
          explored: new Array(tileCount).fill(0),
          entryPosition: { x: 1, y: 1 },
          exitPosition: { x: 19, y: 19 },
          rooms: [{ id: 0, x: 2, y: 2, width: 5, height: 5, type: 'START' }],
          spawnPoints: [],  // Empty for small dungeon
          lootPoints: []    // Empty for small dungeon
        });
        
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(true);
      });

      it('should accept maximum odd dimensions', () => {
        const width = 201;
        const height = 201;
        const tileCount = width * height;
        const dungeon = createValidDungeon({ 
          width, 
          height,
          tiles: new Array(tileCount).fill(TileType.FLOOR),
          explored: new Array(tileCount).fill(0),
          entryPosition: { x: 1, y: 1 },
          exitPosition: { x: 199, y: 199 },
          rooms: [{ id: 0, x: 10, y: 10, width: 9, height: 9, type: 'START' }],
          spawnPoints: [{ x: 50, y: 50 }],  // Within bounds for 201x201
          lootPoints: [{ x: 100, y: 100 }]  // Within bounds for 201x201
        });
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(true);
      });
    });

    describe('Coordinate Validation', () => {
      it('should reject negative entry x', () => {
        const dungeon = createValidDungeon({ 
          entryPosition: { x: -1, y: 25 } 
        });
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(false);
      });

      it('should reject entry x >= width', () => {
        const dungeon = createValidDungeon({ 
          entryPosition: { x: 51, y: 25 } 
        });
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(false);
      });

      it('should reject negative exit y', () => {
        const dungeon = createValidDungeon({ 
          exitPosition: { x: 25, y: -1 } 
        });
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(false);
      });

      it('should reject exit y >= height', () => {
        const dungeon = createValidDungeon({ 
          exitPosition: { x: 25, y: 51 } 
        });
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(false);
      });

      it('should reject non-object entryPosition', () => {
        const dungeon = createValidDungeon({ 
          entryPosition: 'not an object' 
        });
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(false);
      });
    });

    describe('Tile Array Validation', () => {
      it('should reject tiles array with wrong length', () => {
        const dungeon = createValidDungeon({ 
          tiles: new Array(100).fill(TileType.FLOOR) 
        });
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(false);
        expect(result.errors.some(e => 
          e.code === SecurityErrorCode.ARRAY_SIZE_MISMATCH
        )).toBe(true);
      });

      it('should reject tiles with invalid tile types', () => {
        const tiles = new Array(51 * 51).fill(TileType.FLOOR);
        tiles[100] = 99; // Invalid tile type
        
        const dungeon = createValidDungeon({ tiles });
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(false);
        expect(result.errors.some(e => 
          e.code === SecurityErrorCode.INVALID_TILE_TYPE
        )).toBe(true);
      });

      it('should accept all valid tile types', () => {
        const tiles = new Array(51 * 51).fill(TileType.FLOOR);
        // Set some tiles to various valid types
        tiles[0] = TileType.VOID;
        tiles[1] = TileType.WALL_TOP;
        tiles[2] = TileType.WALL_MID;
        tiles[3] = TileType.WALL_BOTTOM;
        tiles[4] = TileType.SPIKES;
        tiles[5] = TileType.LADDER;
        tiles[6] = TileType.EXIT;
        tiles[7] = TileType.DOOR_LOCKED;
        tiles[8] = TileType.DOOR_OPEN;
        
        const dungeon = createValidDungeon({ tiles });
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(true);
      });

      it('should reject non-array tiles', () => {
        const dungeon = createValidDungeon({ tiles: 'not an array' });
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(false);
      });
    });

    describe('Room Validation', () => {
      it('should reject non-array rooms', () => {
        const dungeon = createValidDungeon({ rooms: 'not an array' });
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(false);
      });

      it('should reject too many rooms', () => {
        const rooms = [];
        for (let i = 0; i <= MAX_CONSTRAINTS.MAX_ROOMS; i++) {
          rooms.push({ id: i, x: 0, y: 0, width: 5, height: 5, type: 'NORMAL' });
        }
        
        const dungeon = createValidDungeon({ rooms });
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(false);
        expect(result.errors.some(e => 
          e.message.includes('Too many rooms')
        )).toBe(true);
      });

      it('should reject room with invalid type', () => {
        const rooms = [{ id: 0, x: 0, y: 0, width: 5, height: 5, type: 'INVALID_TYPE' }];
        
        const dungeon = createValidDungeon({ rooms });
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(false);
        expect(result.errors.some(e => 
          e.code === SecurityErrorCode.INVALID_ROOM_TYPE
        )).toBe(true);
      });

      it('should reject room with out-of-bounds position', () => {
        const rooms = [{ id: 0, x: 60, y: 60, width: 5, height: 5, type: 'NORMAL' }];
        
        const dungeon = createValidDungeon({ rooms });
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(false);
      });

      it('should reject room with too small dimensions', () => {
        const rooms = [{ id: 0, x: 0, y: 0, width: 2, height: 5, type: 'NORMAL' }];
        
        const dungeon = createValidDungeon({ rooms });
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(false);
      });
    });

    describe('Spawn/Loot Points Validation', () => {
      it('should reject non-array spawnPoints', () => {
        const dungeon = createValidDungeon({ spawnPoints: 'not an array' });
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(false);
      });

      it('should reject too many spawn points', () => {
        const spawnPoints = [];
        for (let i = 0; i <= MAX_CONSTRAINTS.MAX_SPAWN_POINTS; i++) {
          spawnPoints.push({ x: i % 50, y: Math.floor(i / 50) });
        }
        
        const dungeon = createValidDungeon({ spawnPoints });
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(false);
      });

      it('should reject spawn point with invalid coordinates', () => {
        const spawnPoints = [{ x: 100, y: 100 }]; // Out of bounds for 51x51
        
        const dungeon = createValidDungeon({ spawnPoints });
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(false);
      });

      it('should accept empty spawn/loot arrays', () => {
        const dungeon = createValidDungeon({ 
          spawnPoints: [],
          lootPoints: []
        });
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(true);
      });
    });

    describe('Seed Validation', () => {
      it('should reject negative seed', () => {
        const dungeon = createValidDungeon({ seed: -1 });
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(false);
      });

      it('should reject seed above max', () => {
        const dungeon = createValidDungeon({ seed: MAX_CONSTRAINTS.MAX_SEED + 1 });
        const result = validateDungeonSecurity(dungeon);
        
        expect(result.valid).toBe(false);
      });

      it('should accept valid seed range', () => {
        const dungeon = createValidDungeon({ seed: 0 });
        const result = validateDungeonSecurity(dungeon);
        expect(result.valid).toBe(true);

        const dungeon2 = createValidDungeon({ seed: MAX_CONSTRAINTS.MAX_SEED });
        const result2 = validateDungeonSecurity(dungeon2);
        expect(result2.valid).toBe(true);
      });
    });
  });

  describe('isValidCoordinate', () => {
    it('should return true for valid coordinates', () => {
      expect(isValidCoordinate(0, 0, 51, 51)).toBe(true);
      expect(isValidCoordinate(25, 25, 51, 51)).toBe(true);
      expect(isValidCoordinate(50, 50, 51, 51)).toBe(true);
    });

    it('should return false for negative coordinates', () => {
      expect(isValidCoordinate(-1, 0, 51, 51)).toBe(false);
      expect(isValidCoordinate(0, -1, 51, 51)).toBe(false);
    });

    it('should return false for coordinates >= dimension', () => {
      expect(isValidCoordinate(51, 0, 51, 51)).toBe(false);
      expect(isValidCoordinate(0, 51, 51, 51)).toBe(false);
    });

    it('should return false for non-integer coordinates', () => {
      expect(isValidCoordinate(1.5, 0, 51, 51)).toBe(false);
      expect(isValidCoordinate(0, 1.5, 51, 51)).toBe(false);
    });

    it('should return false for NaN coordinates', () => {
      expect(isValidCoordinate(NaN, 0, 51, 51)).toBe(false);
      expect(isValidCoordinate(0, NaN, 51, 51)).toBe(false);
    });
  });

  describe('getTileSafe', () => {
    const tiles = new Uint8Array(51 * 51);
    tiles[0] = TileType.FLOOR;
    tiles[1] = TileType.WALL_TOP;
    tiles[51] = TileType.EXIT;

    it('should return correct tile for valid coordinates', () => {
      expect(getTileSafe(tiles, 0, 0, 51, 51)).toBe(TileType.FLOOR);
      expect(getTileSafe(tiles, 1, 0, 51, 51)).toBe(TileType.WALL_TOP);
      expect(getTileSafe(tiles, 0, 1, 51, 51)).toBe(TileType.EXIT);
    });

    it('should return VOID for out-of-bounds coordinates', () => {
      expect(getTileSafe(tiles, -1, 0, 51, 51)).toBe(TileType.VOID);
      expect(getTileSafe(tiles, 0, -1, 51, 51)).toBe(TileType.VOID);
      expect(getTileSafe(tiles, 51, 0, 51, 51)).toBe(TileType.VOID);
      expect(getTileSafe(tiles, 0, 51, 51, 51)).toBe(TileType.VOID);
    });

    it('should handle array input', () => {
      const arrayTiles = Array.from(tiles);
      expect(getTileSafe(arrayTiles, 0, 0, 51, 51)).toBe(TileType.FLOOR);
      expect(getTileSafe(arrayTiles, -1, 0, 51, 51)).toBe(TileType.VOID);
    });
  });

  describe('sanitizeTileArray', () => {
    it('should create Uint8Array of correct length', () => {
      const result = sanitizeTileArray([], 100);
      expect(result).toBeInstanceOf(Uint8Array);
      expect(result.length).toBe(100);
    });

    it('should sanitize invalid values to VOID', () => {
      const input = [TileType.FLOOR, 99, -1, TileType.WALL_TOP];
      const result = sanitizeTileArray(input, 4);
      
      expect(result[0]).toBe(TileType.FLOOR);
      expect(result[1]).toBe(TileType.VOID); // 99 is invalid
      expect(result[2]).toBe(TileType.VOID); // -1 is invalid
      expect(result[3]).toBe(TileType.WALL_TOP);
    });

    it('should handle Uint8Array input', () => {
      const input = new Uint8Array([TileType.FLOOR, TileType.WALL_TOP]);
      const result = sanitizeTileArray(input, 2);
      
      expect(result[0]).toBe(TileType.FLOOR);
      expect(result[1]).toBe(TileType.WALL_TOP);
    });

    it('should truncate if input longer than expected', () => {
      const input = [1, 2, 3, 4, 5];
      const result = sanitizeTileArray(input, 3);
      
      expect(result.length).toBe(3);
      expect(result[0]).toBe(1);
      expect(result[1]).toBe(2);
      expect(result[2]).toBe(3);
    });

    it('should pad with VOID if input shorter than expected', () => {
      const input = [TileType.FLOOR];
      const result = sanitizeTileArray(input, 5);
      
      expect(result.length).toBe(5);
      expect(result[0]).toBe(TileType.FLOOR);
      expect(result[1]).toBe(TileType.VOID);
    });

    it('should handle null/undefined input', () => {
      const result = sanitizeTileArray(null, 10);
      expect(result.length).toBe(10);
      expect(result.every(t => t === TileType.VOID)).toBe(true);
    });
  });

  describe('createSafeDefaultDungeon', () => {
    it('should create a valid dungeon with default dimensions', () => {
      const dungeon = createSafeDefaultDungeon();
      
      expect(dungeon.width).toBe(51);
      expect(dungeon.height).toBe(51);
      expect(dungeon.width % 2).toBe(1);
      expect(dungeon.height % 2).toBe(1);
      expect(dungeon.rooms.length).toBeGreaterThan(0);
      expect(dungeon.entryPosition).toBeDefined();
      expect(dungeon.exitPosition).toBeDefined();
    });

    it('should adjust even dimensions to odd', () => {
      const dungeon = createSafeDefaultDungeon(50, 52);
      
      expect(dungeon.width).toBe(51);
      expect(dungeon.height).toBe(53);
    });

    it('should clamp dimensions to valid range', () => {
      const dungeon = createSafeDefaultDungeon(10, 300);
      
      expect(dungeon.width).toBeGreaterThanOrEqual(DIMENSION_CONSTRAINTS.MIN_WIDTH);
      expect(dungeon.height).toBeLessThanOrEqual(DIMENSION_CONSTRAINTS.MAX_WIDTH);
    });

    it('should have walkable entry and exit tiles', () => {
      const dungeon = createSafeDefaultDungeon();
      
      const entryTile = dungeon.tiles[
        dungeon.entryPosition.y * dungeon.width + dungeon.entryPosition.x
      ];
      const exitTile = dungeon.tiles[
        dungeon.exitPosition.y * dungeon.width + dungeon.exitPosition.x
      ];
      
      expect(entryTile).toBe(TileType.FLOOR);
      expect(exitTile).toBe(TileType.EXIT);
    });

    it('should have at least one room', () => {
      const dungeon = createSafeDefaultDungeon();
      
      expect(dungeon.rooms.length).toBeGreaterThanOrEqual(1);
      expect(dungeon.rooms[0].type).toBe(RoomType.START);
    });
  });

  describe('Checksum Functions', () => {
    it('should generate consistent checksums', () => {
      const data = { x: 10, y: 20, name: 'test' };
      const checksum1 = computeChecksum(JSON.stringify(data));
      const checksum2 = computeChecksum(JSON.stringify(data));
      
      expect(checksum1).toBe(checksum2);
    });

    it('should generate different checksums for different data', () => {
      const data1 = { x: 10, y: 20 };
      const data2 = { x: 10, y: 21 };
      
      const checksum1 = computeChecksum(JSON.stringify(data1));
      const checksum2 = computeChecksum(JSON.stringify(data2));
      
      expect(checksum1).not.toBe(checksum2);
    });

    it('should verify checksum correctly', () => {
      const dungeon = createValidDungeon();
      const checksum = addChecksum(dungeon);
      
      expect(verifyChecksum(dungeon, checksum)).toBe(true);
    });

    it('should detect tampered data', () => {
      const dungeon = createValidDungeon();
      const checksum = addChecksum(dungeon);
      
      // Tamper with the data
      dungeon.seed = 999;
      
      expect(verifyChecksum(dungeon, checksum)).toBe(false);
    });
  });

  describe('loadDungeonSecurely', () => {
    it('should return valid dungeon for valid input', () => {
      const input = createValidDungeon();
      const result = loadDungeonSecurely(input);
      
      expect(result).toBeDefined();
      expect(result.width).toBe(51);
      expect(result.height).toBe(51);
    });

    it('should return safe default for invalid input', () => {
      const result = loadDungeonSecurely(null);
      
      expect(result).toBeDefined();
      expect(result.width).toBe(51);
      expect(result.height).toBe(51);
      expect(result.rooms.length).toBeGreaterThan(0);
    });

    it('should return safe default for corrupted data', () => {
      const corrupted = {
        seed: 'not a number',
        width: -1,
        height: 1000000,
        tiles: 'not an array'
      };
      
      const result = loadDungeonSecurely(corrupted);
      
      expect(result).toBeDefined();
      expect(result.width % 2).toBe(1); // Should be odd
      expect(result.height % 2).toBe(1);
    });

    it('should sanitize tile data', () => {
      const input = createValidDungeon({
        tiles: new Array(51 * 51).fill(99) // Invalid tile types
      });
      
      const result = loadDungeonSecurely(input);
      
      // All tiles should be valid after sanitization
      for (let i = 0; i < result.tiles.length; i++) {
        expect(VALID_TILE_TYPES.has(result.tiles[i])).toBe(true);
      }
    });
  });

  describe('Edge Cases and Attack Vectors', () => {
    it('should handle extremely large tile arrays gracefully', () => {
      // Attempt buffer overflow with huge array
      const hugeArray = new Array(10000000).fill(TileType.FLOOR);
      const dungeon = createValidDungeon({ tiles: hugeArray });
      
      const result = validateDungeonSecurity(dungeon);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.code === SecurityErrorCode.ARRAY_SIZE_MISMATCH)).toBe(true);
    });

    it('should handle circular references in rooms', () => {
      const rooms: any[] = [{ id: 0, x: 0, y: 0, width: 5, height: 5, type: 'NORMAL' }];
      rooms[0].self = rooms[0]; // Circular reference
      
      const dungeon = createValidDungeon({ rooms });
      const result = validateDungeonSecurity(dungeon);
      
      // Should still validate (circular refs don't affect the validation logic)
      expect(result).toBeDefined();
    });

    it('should handle prototype pollution attempts', () => {
      const malicious = JSON.parse('{"__proto__": {"admin": true}, "width": 51, "height": 51}');
      Object.assign(malicious, createValidDungeon());
      
      const result = validateDungeonSecurity(malicious);
      
      // Should validate based on own properties only
      expect(result).toBeDefined();
    });

    it('should handle string numbers in dimensions', () => {
      const dungeon = createValidDungeon({ width: '51', height: '51' });
      const result = validateDungeonSecurity(dungeon);
      
      expect(result.valid).toBe(false); // Should reject string numbers
    });

    it('should handle floating point dimensions', () => {
      // Create a valid dungeon first
      const width = 51;
      const height = 51;
      const tileCount = width * height;
      
      const dungeon = createValidDungeon({ 
        width,
        height,
        tiles: new Array(tileCount).fill(TileType.FLOOR),
        explored: new Array(tileCount).fill(0)
      });
      
      // Manually set the dimensions to floats after creation
      dungeon.width = 51.5;
      dungeon.height = 51.7;
      
      const result = validateDungeonSecurity(dungeon);
      
      expect(result.valid).toBe(false); // Must be integers and odd
    });
  });

  describe('Performance', () => {
    it('should validate large dungeon quickly', () => {
      const width = 101;
      const height = 101;
      const dungeon = createValidDungeon({
        width,
        height,
        tiles: new Array(width * height).fill(TileType.FLOOR),
        entryPosition: { x: 1, y: 1 },
        exitPosition: { x: 99, y: 99 }
      });
      
      const start = performance.now();
      validateDungeonSecurity(dungeon);
      const elapsed = performance.now() - start;
      
      expect(elapsed).toBeLessThan(50); // Should be fast
    });

    it('should sample large tile arrays for validation', () => {
      const width = 101;
      const height = 101;
      const tiles = new Array(width * height).fill(TileType.FLOOR);
      
      // Put an invalid tile at the very end
      tiles[tiles.length - 1] = 99;
      
      const dungeon = createValidDungeon({ width, height, tiles });
      const result = validateDungeonSecurity(dungeon);
      
      // Should detect invalid tile even with sampling
      expect(result.valid).toBe(false);
    });
  });
});

describe('Security Constants', () => {
  it('should have valid dimension constraints', () => {
    expect(DIMENSION_CONSTRAINTS.MIN_WIDTH).toBeLessThan(DIMENSION_CONSTRAINTS.MAX_WIDTH);
    expect(DIMENSION_CONSTRAINTS.MIN_HEIGHT).toBeLessThan(DIMENSION_CONSTRAINTS.MAX_HEIGHT);
    expect(DIMENSION_CONSTRAINTS.MIN_WIDTH % 2).toBe(1); // Should be odd
    expect(DIMENSION_CONSTRAINTS.MIN_HEIGHT % 2).toBe(1);
  });

  it('should have all tile types defined', () => {
    expect(VALID_TILE_TYPES.size).toBe(10); // 0-9
    expect(VALID_TILE_TYPES.has(TileType.VOID)).toBe(true);
    expect(VALID_TILE_TYPES.has(TileType.FLOOR)).toBe(true);
    expect(VALID_TILE_TYPES.has(TileType.EXIT)).toBe(true);
  });

  it('should have all room types defined', () => {
    expect(VALID_ROOM_TYPES.has(RoomType.START)).toBe(true);
    expect(VALID_ROOM_TYPES.has(RoomType.NORMAL)).toBe(true);
    expect(VALID_ROOM_TYPES.has(RoomType.BOSS)).toBe(true);
    expect(VALID_ROOM_TYPES.has(RoomType.TREASURE)).toBe(true);
    expect(VALID_ROOM_TYPES.has(RoomType.SECRET)).toBe(true);
  });
});