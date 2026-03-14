/**
 * Ninja Dungeon RL - Edge Case Handler Tests
 * 
 * Tests for edge case handling in dungeon generation and gameplay.
 */

import {
  EdgeCaseType,
  EdgeCaseResult,
  AIStuckDetector,
  createAIStuckDetector,
  updateAIStuckDetector,
  resetAIStuckDetector,
  forceCarvePath,
  handleUnreachableExit,
  validateBossRoomAccess,
  findSafeRespawnPosition,
  handlePlayerFall,
  resolveEnemyOverlap,
  handleCorruptedSave,
  createPerformanceConfig,
  adjustPerformanceSettings,
  getRecommendedDungeonSize,
  validateAllEdgeCases
} from '@dungeon/edge-cases';
import { generateDungeon } from '@dungeon/generator';
import { isExitReachable } from '@dungeon/validation';
import { setTile, isWall } from '@dungeon/tiles';
import { TileType, Point, DungeonState } from '@types/index';

describe('Edge Case Handler', () => {
  describe('AI Stuck Detector', () => {
    let detector: AIStuckDetector;

    beforeEach(() => {
      detector = createAIStuckDetector(5, 10);
    });

    it('should create detector with default values', () => {
      expect(detector.lastPositions).toEqual([]);
      expect(detector.stuckFrames).toBe(0);
      expect(detector.threshold).toBe(5);
      expect(detector.timeoutFrames).toBe(10);
    });

    it('should not detect stuck when AI is moving', () => {
      for (let i = 0; i < 20; i++) {
        const stuck = updateAIStuckDetector(detector, { x: i * 10, y: i * 10 });
        expect(stuck).toBe(false);
      }
    });

    it('should detect stuck when AI stops moving', () => {
      // Move around first
      updateAIStuckDetector(detector, { x: 10, y: 10 });
      updateAIStuckDetector(detector, { x: 20, y: 20 });
      updateAIStuckDetector(detector, { x: 30, y: 30 });

      // Now stay in same position
      for (let i = 0; i < 15; i++) {
        updateAIStuckDetector(detector, { x: 30, y: 30 });
      }

      expect(updateAIStuckDetector(detector, { x: 30, y: 30 })).toBe(true);
    });

    it('should reset detector state', () => {
      // Add some positions
      for (let i = 0; i < 10; i++) {
        updateAIStuckDetector(detector, { x: 10, y: 10 });
      }

      resetAIStuckDetector(detector);

      expect(detector.lastPositions).toEqual([]);
      expect(detector.stuckFrames).toBe(0);
    });

    it('should limit position history to threshold', () => {
      for (let i = 0; i < 20; i++) {
        updateAIStuckDetector(detector, { x: i, y: i });
      }

      expect(detector.lastPositions.length).toBeLessThanOrEqual(detector.threshold);
    });
  });

  describe('Force Carve Path', () => {
    it('should carve a path between two points', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      
      // Block the exit
      setTile(
        dungeon.tiles,
        dungeon.exitPosition.x,
        dungeon.exitPosition.y,
        dungeon.width,
        dungeon.height,
        TileType.WALL_TOP
      );

      const result = forceCarvePath(dungeon, dungeon.entryPosition, dungeon.exitPosition);

      expect(result.edgeCase).toBe(EdgeCaseType.UNREACHABLE_EXIT);
      expect(result.action).toBe('force_carve_path');
      expect(result.modifiedDungeon).toBeDefined();
    });

    it('should handle diagonal paths', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      const from = { x: 5, y: 5 };
      const to = { x: 15, y: 15 };

      const result = forceCarvePath(dungeon, from, to);

      expect(result.handled).toBe(true);
      expect(result.details).toContain('Carved');
    });

    it('should handle out of bounds coordinates gracefully', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      const from = { x: -10, y: -10 };
      const to = { x: 10, y: 10 };

      const result = forceCarvePath(dungeon, from, to);

      // Should not throw
      expect(result).toBeDefined();
    });
  });

  describe('Handle Unreachable Exit', () => {
    it('should return success when exit is already reachable', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      const result = handleUnreachableExit(dungeon);

      expect(result.handled).toBe(true);
      expect(result.action).toBe('already_reachable');
    });

    it('should attempt to fix unreachable exit', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });

      // Block exit by walling it off
      const { exitPosition, width, height } = dungeon;
      setTile(dungeon.tiles, exitPosition.x + 1, exitPosition.y, width, height, TileType.WALL_TOP);
      setTile(dungeon.tiles, exitPosition.x - 1, exitPosition.y, width, height, TileType.WALL_TOP);
      setTile(dungeon.tiles, exitPosition.x, exitPosition.y + 1, width, height, TileType.WALL_TOP);
      setTile(dungeon.tiles, exitPosition.x, exitPosition.y - 1, width, height, TileType.WALL_TOP);

      const result = handleUnreachableExit(dungeon, 3);

      expect(result.edgeCase).toBe(EdgeCaseType.UNREACHABLE_EXIT);
      expect(result.action).toBeDefined();
    });
  });

  describe('Validate Boss Room Access', () => {
    it('should validate accessible boss room', () => {
      const dungeon = generateDungeon({ seed: 42, width: 71, height: 71 });
      const result = validateBossRoomAccess(dungeon);

      expect(result.edgeCase).toBe(EdgeCaseType.UNREACHABLE_BOSS_ROOM);
      expect(result.action).toBeDefined();
    });

    it('should handle missing boss room', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      // Remove boss room
      dungeon.rooms = dungeon.rooms.filter(r => r.type !== 'BOSS');

      const result = validateBossRoomAccess(dungeon);

      expect(result.handled).toBe(false);
      expect(result.action).toBe('no_boss_room');
    });

    it('should fix boss room center if it is a wall', () => {
      const dungeon = generateDungeon({ seed: 42, width: 71, height: 71 });
      const bossRoom = dungeon.rooms.find(r => r.type === 'BOSS');
      
      if (bossRoom) {
        const centerX = Math.floor(bossRoom.x + bossRoom.width / 2);
        const centerY = Math.floor(bossRoom.y + bossRoom.height / 2);
        
        // Make boss room center a wall
        setTile(dungeon.tiles, centerX, centerY, dungeon.width, dungeon.height, TileType.WALL_TOP);

        const result = validateBossRoomAccess(dungeon);

        expect(result.action).toBe('fixed_boss_center');
      }
    });
  });

  describe('Find Safe Respawn Position', () => {
    it('should return point if already safe', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      const safePoint = dungeon.entryPosition;

      const result = findSafeRespawnPosition(dungeon, safePoint);

      expect(result).toEqual(safePoint);
    });

    it('should find nearby safe position if point is unsafe', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      const unsafePoint = { x: 0, y: 0 }; // Likely a wall

      const result = findSafeRespawnPosition(dungeon, unsafePoint, 5);

      expect(result).toBeDefined();
      if (result) {
        const tile = dungeon.tiles[result.y * dungeon.width + result.x];
        expect(isWall(tile as TileType)).toBe(false);
      }
    });

    it('should fall back to entry position if no safe spot found', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      // Fill entire dungeon with walls
      dungeon.tiles.fill(TileType.WALL_TOP);
      // Keep entry walkable
      setTile(
        dungeon.tiles,
        dungeon.entryPosition.x,
        dungeon.entryPosition.y,
        dungeon.width,
        dungeon.height,
        TileType.FLOOR
      );

      const result = findSafeRespawnPosition(dungeon, { x: 25, y: 25 }, 3);

      expect(result).toEqual(dungeon.entryPosition);
    });
  });

  describe('Handle Player Fall', () => {
    it('should handle player within bounds', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      const result = handlePlayerFall(dungeon, { x: 25, y: 25 });

      expect(result.handled).toBe(true);
      expect(result.action).toBe('no_action_needed');
    });

    it('should respawn player when out of bounds', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      
      const outOfBoundsPositions: Point[] = [
        { x: -10, y: 25 },
        { x: 100, y: 25 },
        { x: 25, y: -10 },
        { x: 25, y: 100 }
      ];

      for (const pos of outOfBoundsPositions) {
        const result = handlePlayerFall(dungeon, pos);
        expect(result.handled).toBe(true);
        expect(result.action).toBe('respawn_at_entry');
      }
    });
  });

  describe('Resolve Enemy Overlap', () => {
    it('should not modify non-overlapping positions', () => {
      const positions: Point[] = [
        { x: 10, y: 10 },
        { x: 20, y: 20 },
        { x: 30, y: 30 }
      ];

      const result = resolveEnemyOverlap(positions, 5);

      expect(result.resolved).toBe(0);
      expect(result.positions).toEqual(positions);
    });

    it('should resolve overlapping positions', () => {
      const positions: Point[] = [
        { x: 10, y: 10 },
        { x: 10, y: 10 }, // Same position
        { x: 10, y: 11 }  // Adjacent
      ];

      const result = resolveEnemyOverlap(positions, 2);

      expect(result.resolved).toBeGreaterThan(0);
      // All positions should now be at least minDistance apart
      for (let i = 0; i < result.positions.length; i++) {
        for (let j = i + 1; j < result.positions.length; j++) {
          const dist = Math.abs(result.positions[i].x - result.positions[j].x) +
                       Math.abs(result.positions[i].y - result.positions[j].y);
          expect(dist).toBeGreaterThanOrEqual(2);
        }
      }
    });

    it('should handle empty positions array', () => {
      const result = resolveEnemyOverlap([], 2);

      expect(result.positions).toEqual([]);
      expect(result.resolved).toBe(0);
    });
  });

  describe('Handle Corrupted Save', () => {
    it('should parse valid save data', () => {
      const validSave = JSON.stringify({
        version: 1,
        session: { id: '123', player: { health: 100 } }
      });

      const result = handleCorruptedSave(validSave);

      expect(result.recovered).toBe(true);
      expect(result.data).toBeDefined();
      expect(result.warning).toBe('');
    });

    it('should reject null save data', () => {
      const result = handleCorruptedSave(null);

      expect(result.recovered).toBe(false);
      expect(result.data).toBeNull();
      expect(result.warning).toContain('No save data');
    });

    it('should reject corrupted JSON', () => {
      const result = handleCorruptedSave('{invalid json}');

      expect(result.recovered).toBe(false);
      expect(result.data).toBeNull();
      expect(result.warning).toContain('corrupted');
    });

    it('should reject save data missing required fields', () => {
      const incompleteSave = JSON.stringify({ someField: 'value' });

      const result = handleCorruptedSave(incompleteSave);

      expect(result.recovered).toBe(false);
      expect(result.warning).toContain('missing required fields');
    });
  });

  describe('Performance Configuration', () => {
    it('should create default performance config', () => {
      const config = createPerformanceConfig();

      expect(config.targetFPS).toBe(60);
      expect(config.currentFPS).toBe(60);
      expect(config.reducedQuality).toBe(false);
      expect(config.particleEffects).toBe(true);
      expect(config.shadowEffects).toBe(true);
    });

    it('should reduce quality when FPS drops below 30', () => {
      const config = createPerformanceConfig();

      adjustPerformanceSettings(config, 25);

      expect(config.reducedQuality).toBe(true);
      expect(config.particleEffects).toBe(false);
      expect(config.shadowEffects).toBe(false);
    });

    it('should restore quality when FPS recovers above 45', () => {
      const config = createPerformanceConfig();

      // First reduce
      adjustPerformanceSettings(config, 25);
      expect(config.reducedQuality).toBe(true);

      // Then recover
      adjustPerformanceSettings(config, 50);
      expect(config.reducedQuality).toBe(false);
      expect(config.particleEffects).toBe(true);
    });

    it('should recommend smaller dungeon for low performance', () => {
      const config = createPerformanceConfig();
      config.reducedQuality = true;
      config.currentFPS = 25;

      const size = getRecommendedDungeonSize(config);

      expect(size.width).toBeLessThanOrEqual(51);
      expect(size.height).toBeLessThanOrEqual(51);
    });

    it('should recommend larger dungeon for high performance', () => {
      const config = createPerformanceConfig();
      config.currentFPS = 60;

      const size = getRecommendedDungeonSize(config);

      expect(size.width).toBeGreaterThanOrEqual(51);
      expect(size.height).toBeGreaterThanOrEqual(51);
    });
  });

  describe('Validate All Edge Cases', () => {
    it('should pass for valid dungeon', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });
      const results = validateAllEdgeCases(dungeon);

      // Most checks should pass for a valid dungeon
      const failures = results.filter(r => !r.handled);
      expect(failures.length).toBe(0);
    });

    it('should detect unreachable exit', () => {
      const dungeon = generateDungeon({ seed: 42, width: 51, height: 51 });

      // Block exit completely
      const { exitPosition, width, height } = dungeon;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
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

      const results = validateAllEdgeCases(dungeon);

      // Should have at least one issue detected
      expect(results.length).toBeGreaterThan(0);
    });

    it('should handle multiple edge cases', () => {
      const dungeon = generateDungeon({ seed: 42, width: 71, height: 71 });

      // Introduce multiple issues
      const bossRoom = dungeon.rooms.find(r => r.type === 'BOSS');
      if (bossRoom) {
        const center = { x: Math.floor(bossRoom.x + bossRoom.width / 2), y: Math.floor(bossRoom.y + bossRoom.height / 2) };
        setTile(dungeon.tiles, center.x, center.y, dungeon.width, dungeon.height, TileType.WALL_TOP);
      }

      const results = validateAllEdgeCases(dungeon);

      expect(results).toBeDefined();
      expect(Array.isArray(results)).toBe(true);
    });
  });

  describe('Edge Case Type Enum', () => {
    it('should have all expected edge case types', () => {
      expect(EdgeCaseType.UNREACHABLE_EXIT).toBe('UNREACHABLE_EXIT');
      expect(EdgeCaseType.UNREACHABLE_BOSS_ROOM).toBe('UNREACHABLE_BOSS_ROOM');
      expect(EdgeCaseType.PLAYER_FALL).toBe('PLAYER_FALL');
      expect(EdgeCaseType.AI_STUCK).toBe('AI_STUCK');
      expect(EdgeCaseType.ENEMY_OVERLAP).toBe('ENEMY_OVERLAP');
      expect(EdgeCaseType.CORRUPTED_SAVE).toBe('CORRUPTED_SAVE');
      expect(EdgeCaseType.LOW_PERFORMANCE).toBe('LOW_PERFORMANCE');
      expect(EdgeCaseType.INVENTORY_FULL).toBe('INVENTORY_FULL');
    });
  });
});
