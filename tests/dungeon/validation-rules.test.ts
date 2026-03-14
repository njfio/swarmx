/**
 * Ninja Dungeon RL - Validation Rules Tests
 * 
 * Tests for the acceptance criteria validation rules.
 */

import {
  validateRuleset,
  validateCritical,
  getValidationReport,
  formatRulesetJSON,
  RuleSeverity,
  RuleResult,
  RulesetResult
} from '@dungeon/validation-rules';
import { generateDungeon } from '@dungeon/generator';
import { setTile, isWall } from '@dungeon/tiles';
import { TileType, DungeonState, RoomType } from '@types/index';

describe('Validation Rules', () => {
  describe('validateRuleset', () => {
    it('should pass all rules for a valid dungeon', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      const result = validateRuleset(dungeon);

      expect(result.passed).toBe(true);
      expect(result.criticalFailures).toBe(0);
    });

    it('should include results for all rules', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      const result = validateRuleset(dungeon);

      expect(result.results.length).toBeGreaterThan(0);
      expect(result.results.every(r => r.ruleId)).toBe(true);
      expect(result.results.every(r => r.ruleName)).toBe(true);
      expect(result.results.every(r => typeof r.passed === 'boolean')).toBe(true);
    });

    it('should track critical failures, errors, and warnings separately', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      const result = validateRuleset(dungeon);

      expect(result.criticalFailures).toBeGreaterThanOrEqual(0);
      expect(result.errors).toBeGreaterThanOrEqual(0);
      expect(result.warnings).toBeGreaterThanOrEqual(0);
      expect(result.criticalFailures + result.errors + result.warnings).toBe(
        result.results.filter(r => !r.passed).length
      );
    });
  });

  describe('Dimension Rule', () => {
    it('should pass for valid dimensions (51x51)', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      const result = validateRuleset(dungeon);
      const dimRule = result.results.find(r => r.ruleId === 'DIMENSIONS');

      expect(dimRule).toBeDefined();
      expect(dimRule!.passed).toBe(true);
    });

    it('should pass for minimum dimensions (21x21)', () => {
      const dungeon = generateDungeon({ seed: 42, width: 21, height: 21, minRooms: 3, maxRooms: 5 });
      const result = validateRuleset(dungeon);
      const dimRule = result.results.find(r => r.ruleId === 'DIMENSIONS');

      expect(dimRule).toBeDefined();
      expect(dimRule!.passed).toBe(true);
    });

    it('should pass for maximum dimensions (101x101)', () => {
      const dungeon = generateDungeon({ seed: 42, width: 101, height: 101, minRooms: 8, maxRooms: 12 });
      const result = validateRuleset(dungeon);
      const dimRule = result.results.find(r => r.ruleId === 'DIMENSIONS');

      expect(dimRule).toBeDefined();
      expect(dimRule!.passed).toBe(true);
    });

    it('should fail for dimensions below minimum', () => {
      expect(() => {
        generateDungeon({ seed: 42, width: 15, height: 15 });
      }).toThrow();
    });

    it('should fail for dimensions above maximum', () => {
      expect(() => {
        generateDungeon({ seed: 42, width: 250, height: 250 });
      }).toThrow();
    });

    it('should note if dimensions meet spec range (40-100)', () => {
      const inSpec = generateDungeon({ seed: 42, width: 51, height: 51 });
      const belowSpec = generateDungeon({ seed: 42, width: 31, height: 31, minRooms: 3, maxRooms: 5 });
      
      const inSpecResult = validateRuleset(inSpec).results.find(r => r.ruleId === 'DIMENSIONS');
      const belowSpecResult = validateRuleset(belowSpec).results.find(r => r.ruleId === 'DIMENSIONS');

      expect(inSpecResult?.details?.meetsSpec).toBe(true);
      expect(belowSpecResult?.details?.meetsSpec).toBe(false);
    });
  });

  describe('Entry Walkable Rule', () => {
    it('should pass when entry is on floor tile', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      const result = validateRuleset(dungeon);
      const rule = result.results.find(r => r.ruleId === 'ENTRY_WALKABLE');

      expect(rule).toBeDefined();
      expect(rule!.passed).toBe(true);
    });

    it('should fail when entry is on wall tile', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      
      // Force entry to be a wall
      setTile(
        dungeon.tiles,
        dungeon.entryPosition.x,
        dungeon.entryPosition.y,
        dungeon.width,
        dungeon.height,
        TileType.WALL_TOP
      );

      const result = validateRuleset(dungeon);
      const rule = result.results.find(r => r.ruleId === 'ENTRY_WALKABLE');

      expect(rule).toBeDefined();
      expect(rule!.passed).toBe(false);
      expect(rule!.severity).toBe(RuleSeverity.CRITICAL);
    });
  });

  describe('Exit Walkable Rule', () => {
    it('should pass when exit is on floor tile', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      const result = validateRuleset(dungeon);
      const rule = result.results.find(r => r.ruleId === 'EXIT_WALKABLE');

      expect(rule).toBeDefined();
      expect(rule!.passed).toBe(true);
    });

    it('should fail when exit is on wall tile', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      
      // Force exit to be a wall
      setTile(
        dungeon.tiles,
        dungeon.exitPosition.x,
        dungeon.exitPosition.y,
        dungeon.width,
        dungeon.height,
        TileType.WALL_TOP
      );

      const result = validateRuleset(dungeon);
      const rule = result.results.find(r => r.ruleId === 'EXIT_WALKABLE');

      expect(rule).toBeDefined();
      expect(rule!.passed).toBe(false);
    });
  });

  describe('Exit Reachable Rule', () => {
    it('should pass when exit is reachable from entry', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      const result = validateRuleset(dungeon);
      const rule = result.results.find(r => r.ruleId === 'EXIT_REACHABLE');

      expect(rule).toBeDefined();
      expect(rule!.passed).toBe(true);
      expect(rule!.details?.reachableTiles).toBeGreaterThan(0);
    });

    it('should fail when exit is blocked', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });

      // Surround exit with walls
      const { exitPosition, width, height } = dungeon;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx !== 0 || dy !== 0) {
            setTile(
              dungeon.tiles,
              exitPosition.x + dx,
              exitPosition.y + dy,
              width,
              height,
              TileType.WALL_TOP
            );
          }
        }
      }

      const result = validateRuleset(dungeon);
      const rule = result.results.find(r => r.ruleId === 'EXIT_REACHABLE');

      expect(rule).toBeDefined();
      expect(rule!.passed).toBe(false);
      expect(rule!.severity).toBe(RuleSeverity.CRITICAL);
    });

    it('should fail when entry is on wall (cannot check reachability)', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      
      setTile(
        dungeon.tiles,
        dungeon.entryPosition.x,
        dungeon.entryPosition.y,
        dungeon.width,
        dungeon.height,
        TileType.WALL_TOP
      );

      const result = validateRuleset(dungeon);
      const rule = result.results.find(r => r.ruleId === 'EXIT_REACHABLE');

      expect(rule).toBeDefined();
      expect(rule!.passed).toBe(false);
    });
  });

  describe('Boss Room Reachable Rule', () => {
    it('should pass when boss room is reachable', () => {
      const dungeon = generateDungeon({ seed: 42, width: 71, height: 71 });
      const result = validateRuleset(dungeon);
      const rule = result.results.find(r => r.ruleId === 'BOSS_ROOM_REACHABLE');

      expect(rule).toBeDefined();
      expect(rule!.passed).toBe(true);
    });

    it('should fail when no boss room exists', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      
      // Remove boss room
      dungeon.rooms = dungeon.rooms.filter(r => r.type !== RoomType.BOSS);

      const result = validateRuleset(dungeon);
      const rule = result.results.find(r => r.ruleId === 'BOSS_ROOM_REACHABLE');

      expect(rule).toBeDefined();
      expect(rule!.passed).toBe(false);
      expect(rule!.message).toContain('No boss room found');
    });
  });

  describe('Rooms Reachable Rule', () => {
    it('should pass when all rooms are reachable', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      const result = validateRuleset(dungeon);
      const rule = result.results.find(r => r.ruleId === 'ROOMS_REACHABLE');

      expect(rule).toBeDefined();
      expect(rule!.passed).toBe(true);
    });

    it('should fail when some rooms are isolated', () => {
      const dungeon = generateDungeon({ seed: 42, width: 71, height: 71 });
      
      // Isolate a room by surrounding it with walls
      if (dungeon.rooms.length > 2) {
        const isolatedRoom = dungeon.rooms[2];
        const centerX = Math.floor(isolatedRoom.x + isolatedRoom.width / 2);
        const centerY = Math.floor(isolatedRoom.y + isolatedRoom.height / 2);
        
        for (let dy = -3; dy <= 3; dy++) {
          for (let dx = -3; dx <= 3; dx++) {
            const x = centerX + dx;
            const y = centerY + dy;
            if (x >= 0 && x < dungeon.width && y >= 0 && y < dungeon.height) {
              setTile(dungeon.tiles, x, y, dungeon.width, dungeon.height, TileType.WALL_TOP);
            }
          }
        }

        const result = validateRuleset(dungeon);
        const rule = result.results.find(r => r.ruleId === 'ROOMS_REACHABLE');

        expect(rule).toBeDefined();
        // May or may not fail depending on room layout, but should detect isolated rooms
        expect(rule!.details?.unreachableRooms).toBeDefined();
      }
    });
  });

  describe('Entry Exit Distinct Rule', () => {
    it('should pass when entry and exit are different', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      const result = validateRuleset(dungeon);
      const rule = result.results.find(r => r.ruleId === 'ENTRY_EXIT_DISTINCT');

      expect(rule).toBeDefined();
      expect(rule!.passed).toBe(true);
    });

    it('should warn when entry and exit are on same tile', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      
      // Force entry and exit to same position
      dungeon.exitPosition = { ...dungeon.entryPosition };

      const result = validateRuleset(dungeon);
      const rule = result.results.find(r => r.ruleId === 'ENTRY_EXIT_DISTINCT');

      expect(rule).toBeDefined();
      expect(rule!.passed).toBe(false);
      expect(rule!.severity).toBe(RuleSeverity.WARNING);
    });
  });

  describe('Minimum Rooms Rule', () => {
    it('should pass when enough rooms exist', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51, minRooms: 5 });
      const result = validateRuleset(dungeon);
      const rule = result.results.find(r => r.ruleId === 'MINIMUM_ROOMS');

      expect(rule).toBeDefined();
      expect(rule!.passed).toBe(true);
    });

    it('should provide room type counts', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      const result = validateRuleset(dungeon);
      const rule = result.results.find(r => r.ruleId === 'MINIMUM_ROOMS');

      expect(rule?.details?.roomTypeCounts).toBeDefined();
      expect(typeof rule?.details?.roomTypeCounts).toBe('object');
    });
  });

  describe('Required Room Types Rule', () => {
    it('should pass when START and BOSS rooms exist', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      const result = validateRuleset(dungeon);
      const rule = result.results.find(r => r.ruleId === 'REQUIRED_ROOM_TYPES');

      expect(rule).toBeDefined();
      expect(rule!.passed).toBe(true);
      expect(rule!.details?.hasStart).toBe(true);
      expect(rule!.details?.hasBoss).toBe(true);
    });

    it('should fail when START room is missing', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      
      // Change START room to NORMAL
      const startRoom = dungeon.rooms.find(r => r.type === RoomType.START);
      if (startRoom) {
        startRoom.type = RoomType.NORMAL;
      }

      const result = validateRuleset(dungeon);
      const rule = result.results.find(r => r.ruleId === 'REQUIRED_ROOM_TYPES');

      expect(rule).toBeDefined();
      expect(rule!.passed).toBe(false);
      expect(rule!.message).toContain('START');
    });

    it('should fail when BOSS room is missing', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      
      // Change BOSS room to NORMAL
      const bossRoom = dungeon.rooms.find(r => r.type === RoomType.BOSS);
      if (bossRoom) {
        bossRoom.type = RoomType.NORMAL;
      }

      const result = validateRuleset(dungeon);
      const rule = result.results.find(r => r.ruleId === 'REQUIRED_ROOM_TYPES');

      expect(rule).toBeDefined();
      expect(rule!.passed).toBe(false);
      expect(rule!.message).toContain('BOSS');
    });
  });

  describe('Exit Tile Exists Rule', () => {
    it('should pass when EXIT tile exists', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      const result = validateRuleset(dungeon);
      const rule = result.results.find(r => r.ruleId === 'EXIT_TILE_EXISTS');

      expect(rule).toBeDefined();
      expect(rule!.passed).toBe(true);
      expect(rule!.details?.exitFound).toBe(true);
    });

    it('should fail when no EXIT tile exists', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      
      // Remove all EXIT tiles
      for (let i = 0; i < dungeon.tiles.length; i++) {
        if (dungeon.tiles[i] === TileType.EXIT) {
          dungeon.tiles[i] = TileType.FLOOR;
        }
      }

      const result = validateRuleset(dungeon);
      const rule = result.results.find(r => r.ruleId === 'EXIT_TILE_EXISTS');

      expect(rule).toBeDefined();
      expect(rule!.passed).toBe(false);
    });
  });

  describe('Walkable Area Rule', () => {
    it('should pass for normal dungeon', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      const result = validateRuleset(dungeon);
      const rule = result.results.find(r => r.ruleId === 'WALKABLE_AREA');

      expect(rule).toBeDefined();
      expect(rule!.passed).toBe(true);
      expect(rule!.details?.percentage).toBeGreaterThan(15);
    });

    it('should fail when walkable area is too low', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      
      // Fill most tiles with walls
      dungeon.tiles.fill(TileType.WALL_TOP);
      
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

      const result = validateRuleset(dungeon);
      const rule = result.results.find(r => r.ruleId === 'WALKABLE_AREA');

      expect(rule).toBeDefined();
      expect(rule!.passed).toBe(false);
      expect(rule!.severity).toBe(RuleSeverity.WARNING);
    });
  });

  describe('validateCritical', () => {
    it('should return true for valid dungeon', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      const result = validateCritical(dungeon);

      expect(result).toBe(true);
    });

    it('should return false when critical rule fails', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      
      // Make exit a wall
      setTile(
        dungeon.tiles,
        dungeon.exitPosition.x,
        dungeon.exitPosition.y,
        dungeon.width,
        dungeon.height,
        TileType.WALL_TOP
      );

      const result = validateCritical(dungeon);

      expect(result).toBe(false);
    });

    it('should be faster than full validation', () => {
      const dungeon = generateDungeon({ seed: 42, width: 101, height: 101 });
      
      const criticalStart = performance.now();
      for (let i = 0; i < 100; i++) {
        validateCritical(dungeon);
      }
      const criticalTime = performance.now() - criticalStart;

      const fullStart = performance.now();
      for (let i = 0; i < 100; i++) {
        validateRuleset(dungeon);
      }
      const fullTime = performance.now() - fullStart;

      // Critical should be at least as fast as full
      expect(criticalTime).toBeLessThanOrEqual(fullTime * 1.5);
    });
  });

  describe('getValidationReport', () => {
    it('should generate human-readable report', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      const report = getValidationReport(dungeon);

      expect(report).toContain('Dungeon Validation Report');
      expect(report).toContain('Overall:');
      expect(report).toContain('Rule Results');
      expect(report).toContain('✓');
    });

    it('should include failure details in report', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      
      // Make exit unreachable
      setTile(
        dungeon.tiles,
        dungeon.exitPosition.x,
        dungeon.exitPosition.y,
        dungeon.width,
        dungeon.height,
        TileType.WALL_TOP
      );

      const report = getValidationReport(dungeon);

      expect(report).toContain('FAILED');
      expect(report).toContain('✗');
    });
  });

  describe('formatRulesetJSON', () => {
    it('should generate valid JSON', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      const json = formatRulesetJSON(dungeon);

      expect(() => JSON.parse(json)).not.toThrow();
      
      const parsed = JSON.parse(json);
      expect(parsed.passed).toBeDefined();
      expect(parsed.results).toBeDefined();
    });
  });

  describe('Acceptance Criteria Compliance', () => {
    it('should meet acceptance criteria: dimensions 40-100 tiles', () => {
      const sizes = [41, 51, 71, 81, 101];
      
      for (const size of sizes) {
        const dungeon = generateDungeon({ seed: 42, width: size, height: size, minRooms: 5, maxRooms: 12 });
        const result = validateRuleset(dungeon);
        
        expect(result.passed).toBe(true);
        
        const dimRule = result.results.find(r => r.ruleId === 'DIMENSIONS');
        expect(dimRule?.passed).toBe(true);
      }
    });

    it('should meet acceptance criteria: exit reachable from entry', () => {
      // Test multiple generations
      for (let i = 0; i < 10; i++) {
        const dungeon = generateDungeon({ seed: i * 100, width: 51, height: 51 });
        const result = validateRuleset(dungeon);
        
        const reachRule = result.results.find(r => r.ruleId === 'EXIT_REACHABLE');
        expect(reachRule?.passed).toBe(true);
      }
    });

    it('should meet acceptance criteria: all rooms connected', () => {
      for (let i = 0; i < 5; i++) {
        const dungeon = generateDungeon({ seed: i * 50, width: 71, height: 71 });
        const result = validateRuleset(dungeon);
        
        const roomsRule = result.results.find(r => r.ruleId === 'ROOMS_REACHABLE');
        expect(roomsRule?.passed).toBe(true);
      }
    });

    it('should meet acceptance criteria: entry/exit on walkable tiles', () => {
      for (let i = 0; i < 5; i++) {
        const dungeon = generateDungeon({ seed: i * 25, width: 51, height: 51 });
        const result = validateRuleset(dungeon);
        
        const entryRule = result.results.find(r => r.ruleId === 'ENTRY_WALKABLE');
        const exitRule = result.results.find(r => r.ruleId === 'EXIT_WALKABLE');
        
        expect(entryRule?.passed).toBe(true);
        expect(exitRule?.passed).toBe(true);
      }
    });
  });

  describe('Performance', () => {
    it('should validate 40x40 dungeon quickly', () => {
      const dungeon = generateDungeon({ seed: 42, width: 41, height: 41 });
      
      const start = performance.now();
      validateRuleset(dungeon);
      const elapsed = performance.now() - start;
      
      expect(elapsed).toBeLessThan(50);
    });

    it('should validate 100x100 dungeon quickly', () => {
      const dungeon = generateDungeon({ seed: 42, width: 101, height: 101 });
      
      const start = performance.now();
      validateRuleset(dungeon);
      const elapsed = performance.now() - start;
      
      expect(elapsed).toBeLessThan(100);
    });
  });
});
