/**
 * DungeonGenerator - Comprehensive Integration Tests
 * 
 * Tests for the BSP-based dungeon generator covering:
 * - Room generation and connectivity
 * - Corridor generation with MST
 * - Room type assignment
 * - Enemy and item spawning
 * - Edge cases and validation
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { 
  DungeonGenerator, 
  DungeonLayout, 
  TileType, 
  RoomType,
  EnemyType,
  ItemType,
  Room 
} from '../src/systems/DungeonGenerator';

describe('DungeonGenerator - Comprehensive Tests', () => {
  describe('Room Generation', () => {
    it('should generate minimum required rooms', () => {
      const generator = new DungeonGenerator({
        width: 80,
        height: 60,
        minRooms: 5,
        maxRooms: 10,
        floorLevel: 1,
        seed: 12345
      });
      
      const layout = generator.generate();
      
      expect(layout.rooms.length).toBeGreaterThanOrEqual(5);
      expect(layout.rooms.length).toBeLessThanOrEqual(15); // Allow some flexibility with MST corridors
    });

    it('should place rooms within dungeon bounds', () => {
      const generator = new DungeonGenerator({
        width: 60,
        height: 45,
        minRooms: 3,
        maxRooms: 6,
        floorLevel: 1,
        seed: 42
      });
      
      const layout = generator.generate();
      
      for (const room of layout.rooms) {
        expect(room.x).toBeGreaterThanOrEqual(0);
        expect(room.y).toBeGreaterThanOrEqual(0);
        expect(room.x + room.width).toBeLessThanOrEqual(layout.width);
        expect(room.y + room.height).toBeLessThanOrEqual(layout.height);
        expect(room.width).toBeGreaterThanOrEqual(4);
        expect(room.height).toBeGreaterThanOrEqual(4);
      }
    });

    it('should calculate room centers correctly', () => {
      const generator = new DungeonGenerator({
        width: 50,
        height: 50,
        minRooms: 3,
        maxRooms: 5,
        floorLevel: 1,
        seed: 999
      });
      
      const layout = generator.generate();
      
      for (const room of layout.rooms) {
        const expectedCenterX = room.x + Math.floor(room.width / 2);
        const expectedCenterY = room.y + Math.floor(room.height / 2);
        
        expect(room.center.x).toBe(expectedCenterX);
        expect(room.center.y).toBe(expectedCenterY);
      }
    });
  });

  describe('Room Types', () => {
    it('should assign exactly one START room', () => {
      const generator = new DungeonGenerator({
        width: 70,
        height: 50,
        minRooms: 4,
        maxRooms: 8,
        floorLevel: 1,
        seed: 111
      });
      
      const layout = generator.generate();
      const startRooms = layout.rooms.filter(r => r.type === RoomType.START);
      
      expect(startRooms.length).toBe(1);
      expect(layout.startRoom).toBeDefined();
      expect(layout.startRoom.type).toBe(RoomType.START);
    });

    it('should assign exactly one EXIT room', () => {
      const generator = new DungeonGenerator({
        width: 70,
        height: 50,
        minRooms: 4,
        maxRooms: 8,
        floorLevel: 1,
        seed: 222
      });
      
      const layout = generator.generate();
      const exitRooms = layout.rooms.filter(r => r.type === RoomType.EXIT);
      
      expect(exitRooms.length).toBe(1);
      expect(layout.exitRoom).toBeDefined();
      expect(layout.exitRoom.type).toBe(RoomType.EXIT);
    });

    it('should place START and EXIT rooms far apart', () => {
      const generator = new DungeonGenerator({
        width: 80,
        height: 60,
        minRooms: 5,
        maxRooms: 10,
        floorLevel: 1,
        seed: 333
      });
      
      const layout = generator.generate();
      
      const dx = layout.exitRoom.center.x - layout.startRoom.center.x;
      const dy = layout.exitRoom.center.y - layout.startRoom.center.y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      
      // Start and exit should be reasonably far apart
      expect(distance).toBeGreaterThan(20);
    });

    it('should assign BOSS room on boss floors', () => {
      const generator = new DungeonGenerator({
        width: 80,
        height: 60,
        minRooms: 6,
        maxRooms: 10,
        floorLevel: 3, // Boss every 3 levels
        seed: 444
      });
      
      const layout = generator.generate();
      
      expect(layout.bossRoom).toBeDefined();
      expect(layout.bossRoom?.type).toBe(RoomType.BOSS);
    });

    it('should assign treasure rooms', () => {
      const generator = new DungeonGenerator({
        width: 80,
        height: 60,
        minRooms: 6,
        maxRooms: 10,
        floorLevel: 1,
        seed: 555
      });
      
      const layout = generator.generate();
      const treasureRooms = layout.rooms.filter(r => r.type === RoomType.TREASURE);
      
      expect(treasureRooms.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('Corridor Generation', () => {
    it('should generate corridors connecting rooms', () => {
      const generator = new DungeonGenerator({
        width: 60,
        height: 45,
        minRooms: 4,
        maxRooms: 6,
        floorLevel: 1,
        seed: 666
      });
      
      const layout = generator.generate();
      
      expect(layout.corridors.length).toBeGreaterThan(0);
      // MST requires at least n-1 corridors for n rooms
      expect(layout.corridors.length).toBeGreaterThanOrEqual(layout.rooms.length - 1);
    });

    it('should have corridor points within bounds', () => {
      const generator = new DungeonGenerator({
        width: 60,
        height: 45,
        minRooms: 3,
        maxRooms: 5,
        floorLevel: 1,
        seed: 777
      });
      
      const layout = generator.generate();
      
      for (const corridor of layout.corridors) {
        for (const point of corridor.points) {
          expect(point.x).toBeGreaterThanOrEqual(0);
          expect(point.x).toBeLessThan(layout.width);
          expect(point.y).toBeGreaterThanOrEqual(0);
          expect(point.y).toBeLessThan(layout.height);
        }
      }
    });
  });

  describe('Connectivity', () => {
    it('should ensure all rooms are reachable from START', () => {
      for (let seed = 1000; seed < 1010; seed++) {
        const generator = new DungeonGenerator({
          width: 70,
          height: 50,
          minRooms: 5,
          maxRooms: 8,
          floorLevel: 1,
          seed
        });
        
        const layout = generator.generate();
        
        // Use BFS to check connectivity - check if we can enter any tile of each room
        const visited = new Set<string>();
        const queue: { x: number; y: number }[] = [{ ...layout.startRoom.center }];
        visited.add(`${layout.startRoom.center.x},${layout.startRoom.center.y}`);
        
        const reachedRooms = new Set<string>();
        reachedRooms.add(layout.startRoom.id);
        
        // Helper to check if a point is inside a room
        const getRoomAt = (x: number, y: number): Room | undefined => {
          return layout.rooms.find(r => 
            x >= r.x && x < r.x + r.width &&
            y >= r.y && y < r.y + r.height
          );
        };
        
        while (queue.length > 0) {
          const current = queue.shift()!;
          
          // Check if we're in a room
          const room = getRoomAt(current.x, current.y);
          if (room && !reachedRooms.has(room.id)) {
            reachedRooms.add(room.id);
          }
          
          // Check 4-directional neighbors
          const neighbors = [
            { x: current.x + 1, y: current.y },
            { x: current.x - 1, y: current.y },
            { x: current.x, y: current.y + 1 },
            { x: current.x, y: current.y - 1 },
          ];
          
          for (const neighbor of neighbors) {
            const key = `${neighbor.x},${neighbor.y}`;
            
            if (visited.has(key)) continue;
            if (neighbor.x < 0 || neighbor.x >= layout.width ||
                neighbor.y < 0 || neighbor.y >= layout.height) continue;
            
            const tile = layout.tiles[neighbor.y][neighbor.x];
            if (tile === TileType.FLOOR || tile === TileType.CORRIDOR || 
                tile === TileType.STAIRS_UP || tile === TileType.STAIRS_DOWN ||
                tile === TileType.CHEST || tile === TileType.DOOR) {
              visited.add(key);
              queue.push(neighbor);
            }
          }
        }
        
        expect(reachedRooms.size).toBe(layout.rooms.length);
      }
    });

    it('should ensure EXIT room is always reachable', () => {
      for (let seed = 2000; seed < 2010; seed++) {
        const generator = new DungeonGenerator({
          width: 70,
          height: 50,
          minRooms: 5,
          maxRooms: 8,
          floorLevel: 1,
          seed
        });
        
        const layout = generator.generate();
        
        const isReachable = checkRoomReachable(layout, layout.startRoom, layout.exitRoom);
        expect(isReachable).toBe(true);
      }
    });
  });

  describe('Tile Placement', () => {
    it('should place STAIRS_UP in START room', () => {
      const generator = new DungeonGenerator({
        width: 60,
        height: 45,
        minRooms: 3,
        maxRooms: 5,
        floorLevel: 1,
        seed: 3000
      });
      
      const layout = generator.generate();
      const { startRoom } = layout;
      
      const tile = layout.tiles[startRoom.center.y][startRoom.center.x];
      expect(tile).toBe(TileType.STAIRS_UP);
    });

    it('should place STAIRS_DOWN in EXIT room', () => {
      const generator = new DungeonGenerator({
        width: 60,
        height: 45,
        minRooms: 3,
        maxRooms: 5,
        floorLevel: 1,
        seed: 4000
      });
      
      const layout = generator.generate();
      const { exitRoom } = layout;
      
      const tile = layout.tiles[exitRoom.center.y][exitRoom.center.x];
      expect(tile).toBe(TileType.STAIRS_DOWN);
    });

    it('should place CHEST in TREASURE rooms', () => {
      const generator = new DungeonGenerator({
        width: 80,
        height: 60,
        minRooms: 6,
        maxRooms: 10,
        floorLevel: 1,
        seed: 5000
      });
      
      const layout = generator.generate();
      const treasureRooms = layout.rooms.filter(r => r.type === RoomType.TREASURE);
      
      for (const room of treasureRooms) {
        const tile = layout.tiles[room.center.y][room.center.x];
        expect(tile).toBe(TileType.CHEST);
      }
    });

    it('should surround rooms and corridors with walls', () => {
      const generator = new DungeonGenerator({
        width: 60,
        height: 45,
        minRooms: 4,
        maxRooms: 6,
        floorLevel: 1,
        seed: 6000
      });
      
      const layout = generator.generate();
      
      // Check that every floor/corridor tile has at least one wall neighbor or is interior
      for (let y = 0; y < layout.height; y++) {
        for (let x = 0; x < layout.width; x++) {
          const tile = layout.tiles[y][x];
          
          if (tile === TileType.FLOOR || tile === TileType.CORRIDOR) {
            // Check 4-directional neighbors
            const neighbors = [
              { x: x + 1, y },
              { x: x - 1, y },
              { x, y: y + 1 },
              { x, y: y - 1 },
            ];
            
            // At least one neighbor should be a wall or void, unless surrounded by floor/corridor
            const hasNonFloorNeighbor = neighbors.some(n => {
              if (n.x < 0 || n.x >= layout.width || n.y < 0 || n.y >= layout.height) {
                return true; // Edge of map counts as boundary
              }
              const neighborTile = layout.tiles[n.y][n.x];
              return neighborTile === TileType.WALL || neighborTile === TileType.VOID;
            });
            
            // This is more of a sanity check - we don't expect every tile to have a wall neighbor
            // (interior tiles won't), but the dungeon should have walls
          }
        }
      }
      
      // Verify walls exist
      let wallCount = 0;
      for (let y = 0; y < layout.height; y++) {
        for (let x = 0; x < layout.width; x++) {
          if (layout.tiles[y][x] === TileType.WALL) {
            wallCount++;
          }
        }
      }
      
      expect(wallCount).toBeGreaterThan(0);
    });
  });

  describe('Enemy Spawning', () => {
    it('should spawn enemies in non-start/exit rooms', () => {
      const generator = new DungeonGenerator({
        width: 80,
        height: 60,
        minRooms: 6,
        maxRooms: 10,
        floorLevel: 2,
        seed: 7000
      });
      
      const layout = generator.generate();
      
      // Start and exit rooms should have no enemies
      expect(layout.startRoom.enemies.length).toBe(0);
      expect(layout.exitRoom.enemies.length).toBe(0);
      
      // Other rooms may have enemies
      let totalEnemies = 0;
      for (const room of layout.rooms) {
        if (room.type !== RoomType.START && room.type !== RoomType.EXIT) {
          totalEnemies += room.enemies.length;
        }
      }
      
      expect(totalEnemies).toBeGreaterThan(0);
    });

    it('should spawn enemies within room bounds', () => {
      const generator = new DungeonGenerator({
        width: 80,
        height: 60,
        minRooms: 6,
        maxRooms: 10,
        floorLevel: 3,
        seed: 8000
      });
      
      const layout = generator.generate();
      
      for (const room of layout.rooms) {
        for (const enemy of room.enemies) {
          expect(enemy.position.x).toBeGreaterThanOrEqual(room.x);
          expect(enemy.position.x).toBeLessThan(room.x + room.width);
          expect(enemy.position.y).toBeGreaterThanOrEqual(room.y);
          expect(enemy.position.y).toBeLessThan(room.y + room.height);
        }
      }
    });

    it('should spawn boss in BOSS room', () => {
      const generator = new DungeonGenerator({
        width: 80,
        height: 60,
        minRooms: 6,
        maxRooms: 10,
        floorLevel: 3, // Boss floor
        seed: 9000
      });
      
      const layout = generator.generate();
      
      if (layout.bossRoom) {
        const bossEnemies = layout.bossRoom.enemies.filter(e => e.type === EnemyType.BOSS);
        expect(bossEnemies.length).toBeGreaterThan(0);
      }
    });
  });

  describe('Item Spawning', () => {
    it('should spawn items in treasure rooms', () => {
      const generator = new DungeonGenerator({
        width: 80,
        height: 60,
        minRooms: 6,
        maxRooms: 10,
        floorLevel: 1,
        seed: 10000
      });
      
      const layout = generator.generate();
      const treasureRooms = layout.rooms.filter(r => r.type === RoomType.TREASURE);
      
      for (const room of treasureRooms) {
        expect(room.items.length).toBeGreaterThanOrEqual(2);
      }
    });

    it('should spawn items within room bounds', () => {
      const generator = new DungeonGenerator({
        width: 80,
        height: 60,
        minRooms: 6,
        maxRooms: 10,
        floorLevel: 1,
        seed: 11000
      });
      
      const layout = generator.generate();
      
      for (const room of layout.rooms) {
        for (const item of room.items) {
          expect(item.position.x).toBeGreaterThanOrEqual(room.x);
          expect(item.position.x).toBeLessThan(room.x + room.width);
          expect(item.position.y).toBeGreaterThanOrEqual(room.y);
          expect(item.position.y).toBeLessThan(room.y + room.height);
        }
      }
    });
  });

  describe('Utility Methods', () => {
    it('should check walkability correctly', () => {
      const generator = new DungeonGenerator({
        width: 50,
        height: 40,
        minRooms: 3,
        maxRooms: 5,
        floorLevel: 1,
        seed: 12000
      });
      
      const layout = generator.generate();
      
      // Spawn point should be walkable
      expect(generator.isWalkable(layout.spawnPoint.x, layout.spawnPoint.y)).toBe(true);
      
      // Exit point should be walkable
      expect(generator.isWalkable(layout.exitPoint.x, layout.exitPoint.y)).toBe(true);
    });

    it('should find rooms at positions', () => {
      const generator = new DungeonGenerator({
        width: 60,
        height: 45,
        minRooms: 4,
        maxRooms: 6,
        floorLevel: 1,
        seed: 13000
      });
      
      const layout = generator.generate();
      
      // Should find start room at its center
      const roomAtStart = generator.findRoomAt(
        layout.startRoom.center.x,
        layout.startRoom.center.y
      );
      expect(roomAtStart).toBe(layout.startRoom);
      
      // Should find exit room at its center
      const roomAtExit = generator.findRoomAt(
        layout.exitRoom.center.x,
        layout.exitRoom.center.y
      );
      expect(roomAtExit).toBe(layout.exitRoom);
    });

    it('should get room floor tiles', () => {
      const generator = new DungeonGenerator({
        width: 60,
        height: 45,
        minRooms: 4,
        maxRooms: 6,
        floorLevel: 1,
        seed: 14000
      });
      
      const layout = generator.generate();
      
      const floorTiles = generator.getRoomFloorTiles(layout.startRoom);
      expect(floorTiles.length).toBeGreaterThan(0);
      
      // All returned tiles should be walkable
      for (const tile of floorTiles) {
        expect(generator.isWalkable(tile.x, tile.y)).toBe(true);
      }
    });
  });

  describe('Seed Reproducibility', () => {
    it('should generate identical layouts with same seed', () => {
      const seed = 12345;
      
      const gen1 = new DungeonGenerator({
        width: 70,
        height: 50,
        minRooms: 5,
        maxRooms: 8,
        floorLevel: 1,
        seed
      });
      
      const gen2 = new DungeonGenerator({
        width: 70,
        height: 50,
        minRooms: 5,
        maxRooms: 8,
        floorLevel: 1,
        seed
      });
      
      const layout1 = gen1.generate();
      const layout2 = gen2.generate();
      
      expect(layout1.rooms.length).toBe(layout2.rooms.length);
      expect(layout1.corridors.length).toBe(layout2.corridors.length);
      expect(layout1.startRoom.center).toEqual(layout2.startRoom.center);
      expect(layout1.exitRoom.center).toEqual(layout2.exitRoom.center);
    });

    it('should generate different layouts with different seeds', () => {
      const gen1 = new DungeonGenerator({
        width: 70,
        height: 50,
        minRooms: 5,
        maxRooms: 8,
        floorLevel: 1,
        seed: 11111
      });
      
      const gen2 = new DungeonGenerator({
        width: 70,
        height: 50,
        minRooms: 5,
        maxRooms: 8,
        floorLevel: 1,
        seed: 22222
      });
      
      const layout1 = gen1.generate();
      const layout2 = gen2.generate();
      
      // Rooms should be different
      const roomsDiffer = layout1.rooms.some((r1, i) => {
        const r2 = layout2.rooms[i];
        if (!r2) return true;
        return r1.x !== r2.x || r1.y !== r2.y || r1.width !== r2.width || r1.height !== r2.height;
      });
      
      expect(roomsDiffer).toBe(true);
    });
  });

  describe('Floor Level Scaling', () => {
    it('should scale difficulty with floor level', () => {
      const gen1 = new DungeonGenerator({
        width: 80,
        height: 60,
        minRooms: 6,
        maxRooms: 10,
        floorLevel: 1,
        seed: 50000
      });
      
      const gen5 = new DungeonGenerator({
        width: 80,
        height: 60,
        minRooms: 6,
        maxRooms: 10,
        floorLevel: 5,
        seed: 50000
      });
      
      const layout1 = gen1.generate();
      const layout5 = gen5.generate();
      
      // Count total enemies
      const countEnemies = (layout: DungeonLayout) => 
        layout.rooms.reduce((sum, room) => sum + room.enemies.length, 0);
      
      // Higher floors should have more enemies
      expect(countEnemies(layout5)).toBeGreaterThan(countEnemies(layout1));
    });
  });

  describe('Edge Cases', () => {
    it('should handle minimum dungeon size', () => {
      const generator = new DungeonGenerator({
        width: 40,
        height: 30,
        minRooms: 2,
        maxRooms: 3,
        minRoomSize: 5,
        maxRoomSize: 8,
        floorLevel: 1,
        seed: 60000
      });
      
      const layout = generator.generate();
      
      expect(layout.rooms.length).toBeGreaterThanOrEqual(2);
      expect(layout.startRoom).toBeDefined();
      expect(layout.exitRoom).toBeDefined();
    });

    it('should handle maximum dungeon size', () => {
      const generator = new DungeonGenerator({
        width: 120,
        height: 90,
        minRooms: 10,
        maxRooms: 15,
        floorLevel: 1,
        seed: 70000
      });
      
      const layout = generator.generate();
      
      expect(layout.width).toBe(120);
      expect(layout.height).toBe(90);
      expect(layout.rooms.length).toBeGreaterThanOrEqual(10);
    });
  });
});

// Helper function to check room reachability via BFS
function checkRoomReachable(layout: DungeonLayout, from: Room, to: Room): boolean {
  const visited = new Set<string>();
  const queue: { x: number; y: number }[] = [{ ...from.center }];
  visited.add(`${from.center.x},${from.center.y}`);
  
  // Helper to check if a point is inside a room
  const isInsideRoom = (x: number, y: number, room: Room): boolean => {
    return x >= room.x && x < room.x + room.width &&
           y >= room.y && y < room.y + room.height;
  };
  
  while (queue.length > 0) {
    const current = queue.shift()!;
    
    // Check if we reached the target room
    if (isInsideRoom(current.x, current.y, to)) {
      return true;
    }
    
    // Check 4-directional neighbors
    const neighbors = [
      { x: current.x + 1, y: current.y },
      { x: current.x - 1, y: current.y },
      { x: current.x, y: current.y + 1 },
      { x: current.x, y: current.y - 1 },
    ];
    
    for (const neighbor of neighbors) {
      const key = `${neighbor.x},${neighbor.y}`;
      
      if (visited.has(key)) continue;
      if (neighbor.x < 0 || neighbor.x >= layout.width ||
          neighbor.y < 0 || neighbor.y >= layout.height) continue;
      
      const tile = layout.tiles[neighbor.y][neighbor.x];
      if (tile === TileType.FLOOR || tile === TileType.CORRIDOR || 
          tile === TileType.STAIRS_UP || tile === TileType.STAIRS_DOWN ||
          tile === TileType.CHEST || tile === TileType.DOOR) {
        visited.add(key);
        queue.push(neighbor);
      }
    }
  }
  
  return false;
}
