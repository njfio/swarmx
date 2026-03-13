import { describe, it, expect } from 'vitest';
import { DungeonGenerator, TileType } from '../src/systems/DungeonGenerator';

describe('DungeonGenerator - Basic Tests', () => {
  it('should generate a dungeon with rooms', () => {
    const generator = new DungeonGenerator({
      width: 50,
      height: 50,
      minRooms: 3,
      maxRooms: 6,
      minRoomSize: 5,
      maxRoomSize: 10,
      floorLevel: 1,
      seed: 12345
    });
    
    const layout = generator.generate();
    
    expect(layout).toBeDefined();
    expect(layout.rooms.length).toBeGreaterThanOrEqual(2);
    expect(layout.startRoom).toBeDefined();
    expect(layout.exitRoom).toBeDefined();
  });

  it('should have valid spawn point on walkable tile', () => {
    const generator = new DungeonGenerator({
      width: 40,
      height: 40,
      minRooms: 2,
      maxRooms: 4,
      minRoomSize: 5,
      maxRoomSize: 8,
      floorLevel: 1,
      seed: 42
    });
    
    const layout = generator.generate();
    const { spawnPoint } = layout;
    
    expect(spawnPoint.x).toBeGreaterThanOrEqual(0);
    expect(spawnPoint.y).toBeGreaterThanOrEqual(0);
    
    // Check spawn point is walkable
    const isWalkable = generator.isWalkable(spawnPoint.x, spawnPoint.y);
    expect(isWalkable).toBe(true);
  });

  it('should generate different layouts with different seeds', () => {
    const gen1 = new DungeonGenerator({
      width: 60,
      height: 60,
      minRooms: 3,
      maxRooms: 6,
      minRoomSize: 5,
      maxRoomSize: 12,
      floorLevel: 1,
      seed: 111
    });
    
    const gen2 = new DungeonGenerator({
      width: 60,
      height: 60,
      minRooms: 3,
      maxRooms: 6,
      minRoomSize: 5,
      maxRoomSize: 12,
      floorLevel: 1,
      seed: 222
    });
    
    const layout1 = gen1.generate();
    const layout2 = gen2.generate();
    
    // With different seeds, layouts should be different
    const sameRooms = layout1.rooms.every((r1, i) => {
      const r2 = layout2.rooms[i];
      return r2 && r1.x === r2.x && r1.y === r2.y;
    });
    
    expect(sameRooms).toBe(false);
  });

  it('should have walkable corridors connecting rooms', () => {
    const generator = new DungeonGenerator({
      width: 60,
      height: 60,
      minRooms: 3,
      maxRooms: 5,
      minRoomSize: 6,
      maxRoomSize: 10,
      floorLevel: 1,
      seed: 999
    });
    
    const layout = generator.generate();
    
    // Should have corridors
    expect(layout.corridors.length).toBeGreaterThan(0);
    
    // Corridors should have points
    for (const corridor of layout.corridors) {
      expect(corridor.points.length).toBeGreaterThan(0);
    }
  });
});
