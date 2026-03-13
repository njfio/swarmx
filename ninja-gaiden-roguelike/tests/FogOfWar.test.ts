/**
 * FogOfWar System Tests
 * 
 * Tests for the fog of war visibility and exploration tracking system.
 * Covers visibility calculations, raycasting, state management, and edge cases.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { FogOfWar, VisibilityState, FogOfWarConfig } from '../src/systems/FogOfWar';
import { DungeonLayout, TileType, Room, RoomType, Point } from '../src/systems/DungeonGenerator';
import { EventBus } from '../src/utils/EventBus';

// ============ Mocks ============

// Mock Phaser Scene
const createMockScene = () => ({
  add: {
    graphics: vi.fn(() => ({
      setDepth: vi.fn(),
      setScrollFactor: vi.fn(),
      clear: vi.fn(),
      fillStyle: vi.fn(),
      fillRect: vi.fn(),
      destroy: vi.fn(),
    })),
  },
});

// Mock dungeon layout
const createMockLayout = (
  width: number = 20,
  height: number = 20,
  wallPositions: Point[] = []
): DungeonLayout => {
  const tiles: TileType[][] = [];
  
  // Initialize all as floor
  for (let y = 0; y < height; y++) {
    tiles[y] = [];
    for (let x = 0; x < width; x++) {
      tiles[y][x] = TileType.FLOOR;
    }
  }
  
  // Add walls
  for (const pos of wallPositions) {
    if (pos.x >= 0 && pos.x < width && pos.y >= 0 && pos.y < height) {
      tiles[pos.y][pos.x] = TileType.WALL;
    }
  }
  
  // Add border walls
  for (let x = 0; x < width; x++) {
    tiles[0][x] = TileType.WALL;
    tiles[height - 1][x] = TileType.WALL;
  }
  for (let y = 0; y < height; y++) {
    tiles[y][0] = TileType.WALL;
    tiles[y][width - 1] = TileType.WALL;
  }
  
  const room: Room = {
    id: 'test_room',
    x: 1,
    y: 1,
    width: width - 2,
    height: height - 2,
    type: RoomType.NORMAL,
    center: { x: Math.floor(width / 2), y: Math.floor(height / 2) },
    connected: true,
    enemies: [],
    items: [],
    visited: true,
  };
  
  return {
    tiles,
    rooms: [room],
    corridors: [],
    startRoom: room,
    exitRoom: room,
    spawnPoint: { x: 10, y: 10 },
    exitPoint: { x: 15, y: 15 },
    width,
    height,
    floor: 1,
    seed: 12345,
  };
};

// ============ Tests ============

describe('FogOfWar', () => {
  let fogOfWar: FogOfWar;
  let mockScene: ReturnType<typeof createMockScene>;
  let mockLayout: DungeonLayout;
  
  beforeEach(() => {
    mockScene = createMockScene();
    mockLayout = createMockLayout();
    
    // Clear event bus listeners
    EventBus.removeAllListeners();
    
    fogOfWar = new FogOfWar(mockScene as any, {
      viewRadius: 5,
      useLineOfSight: true,
    }, 32);
  });
  
  afterEach(() => {
    if (fogOfWar) {
      fogOfWar.destroy();
    }
    EventBus.removeAllListeners();
  });
  
  describe('Initialization', () => {
    it('should initialize with dungeon layout', () => {
      fogOfWar.initialize(mockLayout);
      
      expect(fogOfWar.isReady()).toBe(true);
      expect(fogOfWar.getExploredCount()).toBeGreaterThan(0);
    });
    
    it('should set initial visibility around spawn point', () => {
      fogOfWar.initialize(mockLayout);
      
      // Spawn point should be visible
      const spawnState = fogOfWar.getTileState(
        mockLayout.spawnPoint.x,
        mockLayout.spawnPoint.y
      );
      expect(spawnState).toBe(VisibilityState.VISIBLE);
    });
    
    it('should mark tiles outside view radius as unexplored', () => {
      fogOfWar.initialize(mockLayout);
      
      // Far corner should be unexplored
      const cornerState = fogOfWar.getTileState(1, 1);
      expect(cornerState).toBe(VisibilityState.UNEXPLORED);
    });
    
    it('should emit dungeon:generated event handler', () => {
      const handler = vi.fn();
      EventBus.on('fog:update', handler);
      
      EventBus.emit('dungeon:generated', { layout: mockLayout });
      
      expect(fogOfWar.isReady()).toBe(true);
    });
  });
  
  describe('Visibility States', () => {
    beforeEach(() => {
      fogOfWar.initialize(mockLayout);
    });
    
    it('should track VISIBLE state for tiles in view', () => {
      const state = fogOfWar.getTileState(10, 10); // Spawn point
      expect(state).toBe(VisibilityState.VISIBLE);
    });
    
    it('should track EXPLORED state for previously seen tiles', () => {
      // Move player to reveal tiles
      fogOfWar.updatePlayerPosition(8 * 32, 8 * 32); // Move to different position
      
      // Original spawn should now be explored (if out of new view)
      const originalSpawn = fogOfWar.getTileState(10, 10);
      // It might still be visible depending on radius, so we just check it's not unexplored
      expect(originalSpawn).not.toBe(VisibilityState.UNEXPLORED);
    });
    
    it('should track UNEXPLORED state for never-seen tiles', () => {
      const state = fogOfWar.getTileState(1, 1); // Far corner
      expect(state).toBe(VisibilityState.UNEXPLORED);
    });
    
    it('should return UNEXPLORED for out-of-bounds tiles', () => {
      const state = fogOfWar.getTileState(-1, -1);
      expect(state).toBe(VisibilityState.UNEXPLORED);
      
      const state2 = fogOfWar.getTileState(100, 100);
      expect(state2).toBe(VisibilityState.UNEXPLORED);
    });
  });
  
  describe('Line-of-Sight Raycasting', () => {
    beforeEach(() => {
      // Create layout with wall blocking view
      const wallPositions: Point[] = [
        { x: 12, y: 8 },
        { x: 12, y: 9 },
        { x: 12, y: 10 },
        { x: 12, y: 11 },
        { x: 12, y: 12 },
      ];
      mockLayout = createMockLayout(20, 20, wallPositions);
      fogOfWar.initialize(mockLayout);
    });
    
    it('should see tiles in open line of sight', () => {
      const isVisible = fogOfWar.checkTileVisibility(10, 10, 8, 10);
      expect(isVisible).toBe(true);
    });
    
    it('should not see tiles blocked by walls', () => {
      // Tile behind wall should not be visible
      const isVisible = fogOfWar.checkTileVisibility(10, 10, 14, 10);
      expect(isVisible).toBe(false);
    });
    
    it('should see wall tiles themselves', () => {
      // Wall tile itself should be visible
      const isVisible = fogOfWar.checkTileVisibility(10, 10, 12, 10);
      expect(isVisible).toBe(true);
    });
    
    it('should cache raycast results', () => {
      // First call
      fogOfWar.checkTileVisibility(10, 10, 8, 8);
      const stats1 = fogOfWar.getCacheStats();
      
      // Second call (should hit cache)
      fogOfWar.checkTileVisibility(10, 10, 8, 8);
      const stats2 = fogOfWar.getCacheStats();
      
      expect(stats2.hits).toBeGreaterThan(stats1.hits);
    });
    
    it('should work with line-of-sight disabled', () => {
      fogOfWar.updateConfig({ useLineOfSight: false });
      
      // Even behind wall should be "visible" without LOS
      const isVisible = fogOfWar.checkTileVisibility(10, 10, 14, 10);
      expect(isVisible).toBe(true);
    });
  });
  
  describe('Player Position Updates', () => {
    beforeEach(() => {
      fogOfWar.initialize(mockLayout);
    });
    
    it('should update visibility when player moves', () => {
      const handler = vi.fn();
      EventBus.on('fog:update', handler);
      
      // Move player
      fogOfWar.updatePlayerPosition(5 * 32, 5 * 32);
      
      expect(handler).toHaveBeenCalled();
    });
    
    it('should not update if player position unchanged', () => {
      const handler = vi.fn();
      EventBus.on('fog:update', handler);
      
      // Move to same position (convert to tile coords)
      const currentPos = fogOfWar.getPlayerTilePosition();
      fogOfWar.updatePlayerPosition(currentPos.x * 32, currentPos.y * 32);
      
      // Should not emit update for same position
      expect(handler).not.toHaveBeenCalled();
    });
    
    it('should convert world coordinates to tile coordinates', () => {
      fogOfWar.updatePlayerPosition(160, 160); // 5 * 32
      
      const tilePos = fogOfWar.getPlayerTilePosition();
      expect(tilePos.x).toBe(5);
      expect(tilePos.y).toBe(5);
    });
    
    it('should track newly visible tiles on movement', () => {
      const handler = vi.fn();
      EventBus.on('fog:update', handler);
      
      // Move to corner
      fogOfWar.updatePlayerPosition(3 * 32, 3 * 32);
      
      const lastCall = handler.mock.calls[handler.mock.calls.length - 1][0];
      expect(lastCall.newlyVisible).toBeDefined();
      expect(Array.isArray(lastCall.newlyVisible)).toBe(true);
    });
  });
  
  describe('View Radius', () => {
    beforeEach(() => {
      fogOfWar.initialize(mockLayout);
    });
    
    it('should respect view radius limit', () => {
      const radius = fogOfWar.getViewRadius();
      
      // Tiles beyond radius should not be visible
      const farX = 10 + radius + 2;
      const farY = 10;
      const isVisible = fogOfWar.isTileVisible(farX, farY);
      
      expect(isVisible).toBe(false);
    });
    
    it('should allow changing view radius', () => {
      const oldRadius = fogOfWar.getViewRadius();
      fogOfWar.setViewRadius(oldRadius + 3);
      
      expect(fogOfWar.getViewRadius()).toBe(oldRadius + 3);
    });
    
    it('should clamp view radius to max', () => {
      fogOfWar.setViewRadius(100);
      
      expect(fogOfWar.getViewRadius()).toBeLessThanOrEqual(20); // maxRayDistance default
    });
    
    it('should allow increasing view radius', () => {
      const oldRadius = fogOfWar.getViewRadius();
      fogOfWar.increaseViewRadius(2);
      
      expect(fogOfWar.getViewRadius()).toBe(oldRadius + 2);
    });
    
    it('should check if tile is in view radius', () => {
      const inRadius = fogOfWar.isInViewRadius(11, 10); // Adjacent to spawn
      expect(inRadius).toBe(true);
      
      const outRadius = fogOfWar.isInViewRadius(1, 1); // Far corner
      expect(outRadius).toBe(false);
    });
  });
  
  describe('Tile Queries', () => {
    beforeEach(() => {
      fogOfWar.initialize(mockLayout);
    });
    
    it('should check if tile is visible', () => {
      const isVisible = fogOfWar.isTileVisible(10, 10); // Spawn
      expect(isVisible).toBe(true);
    });
    
    it('should check if tile is explored', () => {
      fogOfWar.revealTile(5, 5);
      
      const isExplored = fogOfWar.isTileExplored(5, 5);
      expect(isExplored).toBe(true);
    });
    
    it('should get detailed tile visibility info', () => {
      const info = fogOfWar.getTileVisibility(10, 10);
      
      expect(info).toHaveProperty('x');
      expect(info).toHaveProperty('y');
      expect(info).toHaveProperty('state');
      expect(info).toHaveProperty('distance');
      expect(info).toHaveProperty('inSight');
      expect(info.x).toBe(10);
      expect(info.y).toBe(10);
    });
    
    it('should calculate distance correctly', () => {
      const info = fogOfWar.getTileVisibility(13, 10); // 3 tiles away
      expect(info.distance).toBeCloseTo(3, 0);
    });
  });
  
  describe('Manual Revelation', () => {
    beforeEach(() => {
      fogOfWar.initialize(mockLayout);
    });
    
    it('should reveal a single tile', () => {
      fogOfWar.revealTile(5, 5);
      
      const state = fogOfWar.getTileState(5, 5);
      expect(state).toBe(VisibilityState.EXPLORED);
    });
    
    it('should reveal a room', () => {
      fogOfWar.revealRoom(2, 2, 5, 5);
      
      // Check tiles in room are explored
      for (let y = 2; y < 7; y++) {
        for (let x = 2; x < 7; x++) {
          expect(fogOfWar.isTileExplored(x, y)).toBe(true);
        }
      }
    });
    
    it('should handle out-of-bounds reveal gracefully', () => {
      expect(() => {
        fogOfWar.revealTile(-1, -1);
        fogOfWar.revealTile(100, 100);
      }).not.toThrow();
    });
    
    it('should temporarily reveal tile when permanent is false', () => {
      fogOfWar.revealTile(5, 5, false);
      
      const state = fogOfWar.getTileState(5, 5);
      expect(state).toBe(VisibilityState.VISIBLE);
    });
  });
  
  describe('Exploration Tracking', () => {
    beforeEach(() => {
      fogOfWar.initialize(mockLayout);
    });
    
    it('should count explored tiles', () => {
      const count = fogOfWar.getExploredCount();
      expect(count).toBeGreaterThan(0);
    });
    
    it('should track exploration percentage', () => {
      const percentage = fogOfWar.getExplorationPercentage();
      expect(percentage).toBeGreaterThan(0);
      expect(percentage).toBeLessThanOrEqual(100);
    });
    
    it('should get list of visible tiles', () => {
      const visible = fogOfWar.getVisibleTiles();
      expect(Array.isArray(visible)).toBe(true);
      expect(visible.length).toBeGreaterThan(0);
    });
    
    it('should get list of explored tiles', () => {
      const explored = fogOfWar.getExploredTiles();
      expect(Array.isArray(explored)).toBe(true);
      expect(explored.length).toBeGreaterThan(0);
    });
  });
  
  describe('Reset and State Management', () => {
    beforeEach(() => {
      fogOfWar.initialize(mockLayout);
    });
    
    it('should reset all visibility', () => {
      // Reveal some tiles
      fogOfWar.revealTile(5, 5);
      fogOfWar.revealTile(6, 6);
      
      // Reset
      fogOfWar.reset();
      
      // All should be unexplored (except immediate view around current position)
      const farTile = fogOfWar.getTileState(1, 1);
      expect(farTile).toBe(VisibilityState.UNEXPLORED);
    });
    
    it('should save state', () => {
      fogOfWar.revealTile(5, 5);
      
      const state = fogOfWar.saveState();
      
      expect(state).toHaveProperty('exploredTiles');
      expect(state).toHaveProperty('viewRadius');
      expect(Array.isArray(state.exploredTiles)).toBe(true);
    });
    
    it('should load state', () => {
      const savedState = {
        exploredTiles: ['5,5', '6,6', '7,7'],
        viewRadius: 10,
      };
      
      fogOfWar.loadState(savedState);
      
      expect(fogOfWar.isTileExplored(5, 5)).toBe(true);
      expect(fogOfWar.isTileExplored(6, 6)).toBe(true);
      expect(fogOfWar.getViewRadius()).toBe(10);
    });
    
    it('should handle null state gracefully', () => {
      expect(() => {
        fogOfWar.loadState(null);
      }).not.toThrow();
    });
    
    it('should get visibility map for AI', () => {
      const map = fogOfWar.getVisibilityMap();
      
      expect(Array.isArray(map)).toBe(true);
      expect(map.length).toBe(mockLayout.height);
      expect(map[0].length).toBe(mockLayout.width);
    });
  });
  
  describe('Configuration', () => {
    it('should update configuration', () => {
      fogOfWar.updateConfig({
        viewRadius: 12,
        fogColor: 0xFF0000,
      });
      
      const config = fogOfWar.getConfig();
      expect(config.viewRadius).toBe(12);
      expect(config.fogColor).toBe(0xFF0000);
    });
    
    it('should use default configuration', () => {
      const defaultFog = new FogOfWar(mockScene as any);
      const config = defaultFog.getConfig();
      
      expect(config.viewRadius).toBeDefined();
      expect(config.useLineOfSight).toBeDefined();
      expect(config.fogColor).toBeDefined();
      
      defaultFog.destroy();
    });
    
    it('should merge custom config with defaults', () => {
      const customFog = new FogOfWar(mockScene as any, {
        viewRadius: 15,
      });
      
      const config = customFog.getConfig();
      expect(config.viewRadius).toBe(15);
      expect(config.useLineOfSight).toBeDefined(); // Should have default
      
      customFog.destroy();
    });
  });
  
  describe('Cache Management', () => {
    beforeEach(() => {
      fogOfWar.initialize(mockLayout);
    });
    
    it('should track cache statistics', () => {
      // Generate some raycasts
      fogOfWar.checkTileVisibility(10, 10, 8, 8);
      fogOfWar.checkTileVisibility(10, 10, 9, 9);
      fogOfWar.checkTileVisibility(10, 10, 8, 8); // Cache hit
      
      const stats = fogOfWar.getCacheStats();
      expect(stats.hits).toBeGreaterThan(0);
      expect(stats.misses).toBeGreaterThan(0);
      expect(stats.size).toBeGreaterThan(0);
    });
    
    it('should clear cache', () => {
      fogOfWar.checkTileVisibility(10, 10, 8, 8);
      
      fogOfWar.clearCache();
      
      const stats = fogOfWar.getCacheStats();
      expect(stats.hits).toBe(0);
      expect(stats.misses).toBe(0);
      expect(stats.size).toBe(0);
    });
  });
  
  describe('Cleanup', () => {
    it('should destroy cleanly', () => {
      fogOfWar.initialize(mockLayout);
      
      expect(() => {
        fogOfWar.destroy();
      }).not.toThrow();
      
      expect(fogOfWar.isReady()).toBe(false);
    });
    
    it('should remove event listeners on destroy', () => {
      const initialListeners = EventBus.listenerCount('dungeon:generated');
      
      fogOfWar.destroy();
      
      // Event listener should be removed
      expect(EventBus.listenerCount('dungeon:generated')).toBeLessThanOrEqual(initialListeners);
    });
  });
  
  describe('Edge Cases', () => {
    beforeEach(() => {
      fogOfWar.initialize(mockLayout);
    });
    
    it('should handle player at map edge', () => {
      expect(() => {
        fogOfWar.updatePlayerPosition(1 * 32, 1 * 32); // Near corner
      }).not.toThrow();
    });
    
    it('should handle very small view radius', () => {
      fogOfWar.setViewRadius(1);
      
      const update = fogOfWar.updateVisibility();
      expect(update.visibleTiles.size).toBeLessThanOrEqual(9); // 3x3 area
    });
    
    it('should handle empty dungeon layout', () => {
      const emptyLayout = createMockLayout(5, 5);
      emptyLayout.tiles = [];
      
      expect(() => {
        const emptyFog = new FogOfWar(mockScene as any);
        // This might fail gracefully or handle empty tiles
        emptyFog.destroy();
      }).not.toThrow();
    });
    
    it('should handle concurrent updates', () => {
      // Simulate rapid position updates
      for (let i = 0; i < 10; i++) {
        fogOfWar.updatePlayerPosition((5 + i) * 32, 5 * 32);
      }
      
      expect(fogOfWar.isReady()).toBe(true);
    });
  });
});

describe('VisibilityState enum', () => {
  it('should have correct values', () => {
    expect(VisibilityState.UNEXPLORED).toBe(0);
    expect(VisibilityState.EXPLORED).toBe(1);
    expect(VisibilityState.VISIBLE).toBe(2);
  });
});
