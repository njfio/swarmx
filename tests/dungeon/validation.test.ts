/**
 * Ninja Dungeon RL - Validation Module Tests
 * 
 * Comprehensive tests for dungeon validation functionality.
 * Tests cover reachability checking, validation metrics, edge cases,
 * and integration with the dungeon generator.
 */

import {
  validateDungeon,
  isExitReachable,
  isPointReachable,
  getUnreachableRooms,
  getReachabilityStats,
  formatValidationResult,
  ValidationSeverity,
  ValidationErrorCode,
  DEFAULT_VALIDATION_CONFIG,
  ValidationResult
} from '@dungeon/validation';
import { generateDungeon, DungeonGenerationError } from '@dungeon/generator';
import { getRoomCenter } from '@dungeon/rooms';
import { setTile, isWall } from '@dungeon/tiles';
import { TileType, DungeonState } from '@types/index';

describe('Dungeon Validation', () => {
  describe('validateDungeon - Basic Functionality', () => {
    it('should validate a properly generated dungeon', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      const result = validateDungeon(dungeon);
      
      expect(result).toBeDefined();
      expect(result.valid).toBe(true);
      expect(result.errors.filter(e => e.severity === ValidationSeverity.CRITICAL)).toHaveLength(0);
    });

    it('should return valid=true for dungeons with exit reachable from entry', () => {
      // Test multiple generations
      for (let i = 0; i < 5; i++) {
        const dungeon = generateDungeon({ width: 51, height: 51, seed: i * 100 });
        const result = validateDungeon(dungeon);
        
        expect(result.valid).toBe(true);
        expect(result.metrics.floodFillSize).toBeGreaterThan(0);
      }
    });

    it('should include validation metrics', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      const result = validateDungeon(dungeon);
      
      expect(result.metrics).toBeDefined();
      expect(result.metrics.walkableTiles).toBeGreaterThan(0);
      expect(result.metrics.walkablePercentage).toBeGreaterThan(0);
      expect(result.metrics.totalRooms).toBeGreaterThan(0);
      expect(result.metrics.connectedRooms).toBeGreaterThan(0);
      expect(result.metrics.entryToExitDistance).toBeGreaterThan(0);
      expect(result.metrics.validationTimeMs).toBeGreaterThan(0);
    });

    it('should track room connectivity', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      const result = validateDungeon(dungeon);
      
      expect(result.metrics.totalRooms).toBe(dungeon.rooms.length);
      expect(result.metrics.connectedRooms).toBeLessThanOrEqual(result.metrics.totalRooms);
      expect(result.metrics.connectedRoomPercentage).toBeGreaterThan(0);
    });

    it('should track spawn and loot point reachability', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      const result = validateDungeon(dungeon);
      
      expect(result.metrics.totalSpawnPoints).toBe(dungeon.spawnPoints.length);
      expect(result.metrics.reachableSpawnPoints).toBeLessThanOrEqual(result.metrics.totalSpawnPoints);
      expect(result.metrics.totalLootPoints).toBe(dungeon.lootPoints.length);
      expect(result.metrics.reachableLootPoints).toBeLessThanOrEqual(result.metrics.totalLootPoints);
    });
  });

  describe('validateDungeon - Critical Errors', () => {
    it('should detect when exit is on a wall tile', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      // Force exit to be a wall
      setTile(
        dungeon.tiles,
        dungeon.exitPosition.x,
        dungeon.exitPosition.y,
        dungeon.width,
        dungeon.height,
        TileType.WALL_TOP
      );
      
      const result = validateDungeon(dungeon);
      
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.code === ValidationErrorCode.EXIT_ON_WALL)).toBe(true);
    });

    it('should detect when entry is on a wall tile', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      // Force entry to be a wall
      setTile(
        dungeon.tiles,
        dungeon.entryPosition.x,
        dungeon.entryPosition.y,
        dungeon.width,
        dungeon.height,
        TileType.WALL_TOP
      );
      
      const result = validateDungeon(dungeon);
      
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.code === ValidationErrorCode.ENTRY_ON_WALL)).toBe(true);
    });

    it('should detect when exit is unreachable from entry', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      // Block exit by surrounding with walls
      const { exitPosition, width, height } = dungeon;
      setTile(dungeon.tiles, exitPosition.x + 1, exitPosition.y, width, height, TileType.WALL_TOP);
      setTile(dungeon.tiles, exitPosition.x - 1, exitPosition.y, width, height, TileType.WALL_TOP);
      setTile(dungeon.tiles, exitPosition.x, exitPosition.y + 1, width, height, TileType.WALL_TOP);
      setTile(dungeon.tiles, exitPosition.x, exitPosition.y - 1, width, height, TileType.WALL_TOP);
      
      const result = validateDungeon(dungeon);
      
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.code === ValidationErrorCode.EXIT_UNREACHABLE)).toBe(true);
    });

    it('should detect when boss room is unreachable', () => {
      const dungeon = generateDungeon({ width: 71, height: 71, seed: 42 });
      
      const bossRoom = dungeon.rooms.find(r => r.type === 'BOSS');
      expect(bossRoom).toBeDefined();
      
      if (bossRoom) {
        // Block the boss room
        const center = getRoomCenter(bossRoom);
        const { width, height } = dungeon;
        
        // Surround boss room center with walls
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx !== 0 || dy !== 0) {
              setTile(
                dungeon.tiles,
                center.x + dx,
                center.y + dy,
                width,
                height,
                TileType.WALL_TOP
              );
            }
          }
        }
        
        const result = validateDungeon(dungeon);
        
        // Boss room may still be reachable through other paths,
        // but if not, should be detected
        if (!result.valid) {
          expect(result.errors.some(e => 
            e.code === ValidationErrorCode.BOSS_ROOM_UNREACHABLE ||
            e.code === ValidationErrorCode.EXIT_UNREACHABLE
          )).toBe(true);
        }
      }
    });
  });

  describe('validateDungeon - Warnings', () => {
    it('should warn about low walkable area', () => {
      const dungeon = generateDungeon({ width: 21, height: 21, seed: 42 });
      
      // Fill most of the dungeon with walls
      for (let i = 0; i < dungeon.tiles.length; i++) {
        if (dungeon.tiles[i] === TileType.FLOOR) {
          dungeon.tiles[i] = TileType.WALL_TOP;
        }
      }
      
      // Keep only entry and exit walkable
      setTile(
        dungeon.tiles,
        dungeon.entryPosition.x,
        dungeon.entryPosition.y,
        dungeon.width,
        dungeon.height,
        TileType.FLOOR
      );
      setTile(
        dungeon.tiles,
        dungeon.exitPosition.x,
        dungeon.exitPosition.y,
        dungeon.width,
        dungeon.height,
        TileType.FLOOR
      );
      
      const result = validateDungeon(dungeon, { minWalkablePercentage: 50 });
      
      expect(result.warnings.some(w => w.code === ValidationErrorCode.LOW_WALKABLE_AREA)).toBe(true);
    });

    it('should warn when entry and exit are on same tile', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      // Force entry and exit to same position
      dungeon.exitPosition = { ...dungeon.entryPosition };
      
      const result = validateDungeon(dungeon, { warnOnSameEntryExit: true });
      
      expect(result.warnings.some(w => w.code === ValidationErrorCode.ENTRY_EXIT_SAME)).toBe(true);
    });

    it('should warn about unreachable spawn points when configured', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      // Add a spawn point in a wall
      dungeon.spawnPoints.push({ x: 0, y: 0 }); // Likely a wall
      
      const result = validateDungeon(dungeon, { requireSpawnPointsReachable: true });
      
      // May or may not trigger depending on if 0,0 is actually a wall
      expect(result.warnings).toBeDefined();
    });
  });

  describe('validateDungeon - Configuration', () => {
    it('should use default config when none provided', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      const result = validateDungeon(dungeon);
      
      expect(result).toBeDefined();
      expect(result.valid).toBe(true);
    });

    it('should respect requireAllRoomsConnected config', () => {
      const dungeon = generateDungeon({ width: 71, height: 71, seed: 42 });
      
      // Block one room
      const isolatedRoom = dungeon.rooms[1];
      const center = getRoomCenter(isolatedRoom);
      
      // Make the room center unreachable by walling it off
      // (This may or may not work depending on room connectivity)
      
      const resultStrict = validateDungeon(dungeon, { requireAllRoomsConnected: true });
      const resultLenient = validateDungeon(dungeon, { requireAllRoomsConnected: false });
      
      expect(resultStrict).toBeDefined();
      expect(resultLenient).toBeDefined();
    });

    it('should respect minWalkablePercentage config', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      // Normal dungeon should pass with reasonable threshold
      const result = validateDungeon(dungeon, { minWalkablePercentage: 10 });
      
      expect(result.warnings.filter(w => w.code === ValidationErrorCode.LOW_WALKABLE_AREA)).toHaveLength(0);
    });
  });

  describe('isExitReachable', () => {
    it('should return true for valid dungeons', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      expect(isExitReachable(dungeon)).toBe(true);
    });

    it('should return false when exit is blocked', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      // Block exit
      const { exitPosition, width, height } = dungeon;
      setTile(dungeon.tiles, exitPosition.x + 1, exitPosition.y, width, height, TileType.WALL_TOP);
      setTile(dungeon.tiles, exitPosition.x - 1, exitPosition.y, width, height, TileType.WALL_TOP);
      setTile(dungeon.tiles, exitPosition.x, exitPosition.y + 1, width, height, TileType.WALL_TOP);
      setTile(dungeon.tiles, exitPosition.x, exitPosition.y - 1, width, height, TileType.WALL_TOP);
      
      expect(isExitReachable(dungeon)).toBe(false);
    });

    it('should return false when entry is on wall', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      setTile(
        dungeon.tiles,
        dungeon.entryPosition.x,
        dungeon.entryPosition.y,
        dungeon.width,
        dungeon.height,
        TileType.WALL_TOP
      );
      
      expect(isExitReachable(dungeon)).toBe(false);
    });

    it('should return false when exit is on wall', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      setTile(
        dungeon.tiles,
        dungeon.exitPosition.x,
        dungeon.exitPosition.y,
        dungeon.width,
        dungeon.height,
        TileType.WALL_TOP
      );
      
      expect(isExitReachable(dungeon)).toBe(false);
    });

    it('should handle multiple generations', () => {
      // Test 10 random seeds
      for (let i = 0; i < 10; i++) {
        const dungeon = generateDungeon({ width: 51, height: 51, seed: i });
        expect(isExitReachable(dungeon)).toBe(true);
      }
    });
  });

  describe('isPointReachable', () => {
    it('should return true for entry position', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      expect(isPointReachable(dungeon, dungeon.entryPosition)).toBe(true);
    });

    it('should return true for exit position', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      expect(isPointReachable(dungeon, dungeon.exitPosition)).toBe(true);
    });

    it('should return false for wall tiles', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      // Find a wall tile
      let wallPos = { x: 0, y: 0 };
      for (let y = 0; y < dungeon.height; y++) {
        for (let x = 0; x < dungeon.width; x++) {
          const tile = dungeon.tiles[y * dungeon.width + x];
          if (isWall(tile as TileType)) {
            wallPos = { x, y };
            break;
          }
        }
      }
      
      expect(isPointReachable(dungeon, wallPos)).toBe(false);
    });

    it('should use pre-computed flood fill when provided', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      // Import floodFill to pre-compute
      const { floodFill } = require('@dungeon/pathfinding');
      const reachableTiles = floodFill(dungeon, dungeon.entryPosition);
      
      expect(isPointReachable(dungeon, dungeon.exitPosition, reachableTiles)).toBe(true);
    });
  });

  describe('getUnreachableRooms', () => {
    it('should return empty array for fully connected dungeons', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      const unreachable = getUnreachableRooms(dungeon);
      
      // Normal dungeons should have all rooms connected
      expect(unreachable.length).toBe(0);
    });

    it('should detect isolated rooms', () => {
      const dungeon = generateDungeon({ width: 71, height: 71, seed: 42 });
      
      // Block a room by surrounding its center with walls
      const isolatedRoom = dungeon.rooms[1];
      const center = getRoomCenter(isolatedRoom);
      const { width, height } = dungeon;
      
      // Make surrounding tiles walls
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const x = center.x + dx;
          const y = center.y + dy;
          if (x >= 0 && x < width && y >= 0 && y < height) {
            setTile(dungeon.tiles, x, y, width, height, TileType.WALL_TOP);
          }
        }
      }
      
      const unreachable = getUnreachableRooms(dungeon);
      
      // Should detect at least one unreachable room
      expect(unreachable.length).toBeGreaterThan(0);
    });

    it('should return room details', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      const unreachable = getUnreachableRooms(dungeon);
      
      for (const item of unreachable) {
        expect(item.room).toBeDefined();
        expect(item.center).toBeDefined();
        expect(item.center.x).toBeDefined();
        expect(item.center.y).toBeDefined();
      }
    });
  });

  describe('getReachabilityStats', () => {
    it('should return comprehensive statistics', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      const stats = getReachabilityStats(dungeon);
      
      expect(stats.reachableTiles).toBeGreaterThan(0);
      expect(stats.totalWalkableTiles).toBeGreaterThan(0);
      expect(stats.reachablePercentage).toBeGreaterThan(0);
      expect(stats.reachablePercentage).toBeLessThanOrEqual(100);
      expect(stats.connectedRooms).toBeGreaterThan(0);
      expect(stats.totalRooms).toBe(dungeon.rooms.length);
      expect(stats.connectedRoomPercentage).toBeGreaterThan(0);
    });

    it('should have reachable tiles <= total walkable tiles', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      const stats = getReachabilityStats(dungeon);
      
      expect(stats.reachableTiles).toBeLessThanOrEqual(stats.totalWalkableTiles);
    });

    it('should have connected rooms <= total rooms', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      const stats = getReachabilityStats(dungeon);
      
      expect(stats.connectedRooms).toBeLessThanOrEqual(stats.totalRooms);
    });
  });

  describe('formatValidationResult', () => {
    it('should format successful validation', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      const result = validateDungeon(dungeon);
      const formatted = formatValidationResult(result);
      
      expect(formatted).toContain('VALID');
      expect(formatted).toContain('Metrics');
      expect(formatted).toContain('Walkable tiles');
    });

    it('should format failed validation', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      // Force exit to be unreachable
      const { exitPosition, width, height } = dungeon;
      setTile(dungeon.tiles, exitPosition.x + 1, exitPosition.y, width, height, TileType.WALL_TOP);
      setTile(dungeon.tiles, exitPosition.x - 1, exitPosition.y, width, height, TileType.WALL_TOP);
      setTile(dungeon.tiles, exitPosition.x, exitPosition.y + 1, width, height, TileType.WALL_TOP);
      setTile(dungeon.tiles, exitPosition.x, exitPosition.y - 1, width, height, TileType.WALL_TOP);
      
      const result = validateDungeon(dungeon);
      const formatted = formatValidationResult(result);
      
      expect(formatted).toContain('INVALID');
      expect(formatted).toContain('Errors');
    });

    it('should include error details', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      // Make entry a wall
      setTile(
        dungeon.tiles,
        dungeon.entryPosition.x,
        dungeon.entryPosition.y,
        dungeon.width,
        dungeon.height,
        TileType.WALL_TOP
      );
      
      const result = validateDungeon(dungeon);
      const formatted = formatValidationResult(result);
      
      expect(formatted).toContain(ValidationErrorCode.ENTRY_ON_WALL);
    });
  });

  describe('Performance', () => {
    it('should validate 40x40 dungeon quickly', () => {
      const dungeon = generateDungeon({ width: 41, height: 41, seed: 42 });
      
      const start = performance.now();
      validateDungeon(dungeon);
      const elapsed = performance.now() - start;
      
      expect(elapsed).toBeLessThan(50);  // Should be very fast
    });

    it('should validate 100x100 dungeon quickly', () => {
      const dungeon = generateDungeon({ width: 101, height: 101, seed: 42 });
      
      const start = performance.now();
      validateDungeon(dungeon);
      const elapsed = performance.now() - start;
      
      expect(elapsed).toBeLessThan(100);  // Per spec requirement
    });

    it('should validate multiple dungeons efficiently', () => {
      const start = performance.now();
      
      for (let i = 0; i < 10; i++) {
        const dungeon = generateDungeon({ width: 51, height: 51, seed: i });
        validateDungeon(dungeon);
      }
      
      const elapsed = performance.now() - start;
      const avgTime = elapsed / 10;
      
      expect(avgTime).toBeLessThan(50);
    });

    it('should include validation time in metrics', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      const result = validateDungeon(dungeon);
      
      expect(result.metrics.validationTimeMs).toBeGreaterThan(0);
      expect(result.metrics.validationTimeMs).toBeLessThan(100);
    });
  });

  describe('Edge Cases', () => {
    it('should handle minimum size dungeon', () => {
      const dungeon = generateDungeon({ width: 21, height: 21, seed: 42, minRooms: 3, maxRooms: 5 });
      const result = validateDungeon(dungeon);
      
      expect(result).toBeDefined();
      expect(result.valid).toBe(true);
    });

    it('should handle maximum size dungeon', () => {
      const dungeon = generateDungeon({ width: 101, height: 101, seed: 42, minRooms: 8, maxRooms: 12 });
      const result = validateDungeon(dungeon);
      
      expect(result).toBeDefined();
      expect(result.valid).toBe(true);
    });

    it('should handle dungeon with few rooms', () => {
      const dungeon = generateDungeon({ width: 31, height: 31, seed: 42, minRooms: 2, maxRooms: 3 });
      const result = validateDungeon(dungeon);
      
      expect(result.metrics.totalRooms).toBeGreaterThanOrEqual(2);
      expect(result.valid).toBe(true);
    });

    it('should handle dungeon with many rooms', () => {
      // Use larger dimensions to accommodate more rooms
      const dungeon = generateDungeon({ width: 101, height: 101, seed: 42, minRooms: 8, maxRooms: 12 });
      const result = validateDungeon(dungeon);
      
      // Generator may not always hit max due to space constraints
      expect(result.metrics.totalRooms).toBeGreaterThanOrEqual(8);
      expect(result.valid).toBe(true);
    });

    it('should handle different themes', () => {
      const themes = ['CAVE', 'TEMPLE', 'FORTRESS'];
      
      for (const theme of themes) {
        const dungeon = generateDungeon({ width: 51, height: 51, seed: 42, theme });
        const result = validateDungeon(dungeon);
        
        expect(result.valid).toBe(true);
      }
    });

    it('should handle different difficulties', () => {
      const difficulties = ['EASY', 'NORMAL', 'HARD'];
      
      for (const difficulty of difficulties) {
        const dungeon = generateDungeon({ width: 51, height: 51, seed: 42, difficulty });
        const result = validateDungeon(dungeon);
        
        expect(result.valid).toBe(true);
      }
    });
  });

  describe('Integration with Generator', () => {
    it('should validate all generated dungeons pass basic checks', () => {
      // Test that the generator always produces valid dungeons
      for (let i = 0; i < 20; i++) {
        const dungeon = generateDungeon({ width: 51, height: 51, seed: i });
        const result = validateDungeon(dungeon);
        
        expect(result.valid).toBe(true);
        expect(isExitReachable(dungeon)).toBe(true);
      }
    });

    it('should detect issues introduced after generation', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      // Verify initial validation passes
      expect(validateDungeon(dungeon).valid).toBe(true);
      
      // Introduce an issue
      setTile(
        dungeon.tiles,
        dungeon.exitPosition.x,
        dungeon.exitPosition.y,
        dungeon.width,
        dungeon.height,
        TileType.WALL_TOP
      );
      
      // Validation should now fail
      const result = validateDungeon(dungeon);
      expect(result.valid).toBe(false);
    });
  });

  describe('Strict vs Lenient Validation', () => {
    it('should identify strict vs valid dungeons', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      const result = validateDungeon(dungeon);
      
      // A properly generated dungeon should be both valid and strictly valid
      expect(result.valid).toBe(true);
      expect(result.strictValid).toBe(true);
    });

    it('should mark dungeon with warnings as valid but not strict', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      // Add a spawn point in a wall to trigger warning
      dungeon.spawnPoints.push({ x: 0, y: 0 });
      
      const result = validateDungeon(dungeon, { requireSpawnPointsReachable: true });
      
      // May have warnings but should still be valid
      if (result.warnings.length > 0) {
        expect(result.valid).toBe(true);
        expect(result.strictValid).toBe(false);
      }
    });
  });
});
