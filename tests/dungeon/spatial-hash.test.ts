/**
 * Ninja Dungeon RL - Spatial Hash Grid Tests
 * 
 * Tests for the spatial partitioning system using hash grids.
 */

import {
  SpatialHashGrid,
  TileSpatialGrid,
  getSpatialGrid,
  resetSpatialGrid,
  SpatialEntity
} from '@dungeon/spatial-hash';

describe('Spatial Hash Grid', () => {
  let grid: SpatialHashGrid;
  
  beforeEach(() => {
    grid = new SpatialHashGrid({ cellSize: 64, enableStats: true });
  });
  
  afterEach(() => {
    grid.clear();
    resetSpatialGrid();
  });
  
  describe('Basic Operations', () => {
    it('should start empty', () => {
      expect(grid.size).toBe(0);
      expect(grid.isEmpty).toBe(true);
    });
    
    it('should insert entities', () => {
      const entity: SpatialEntity = {
        id: 'test-1',
        x: 100,
        y: 100,
        width: 16,
        height: 16
      };
      
      grid.insert(entity);
      
      expect(grid.size).toBe(1);
      expect(grid.isEmpty).toBe(false);
    });
    
    it('should remove entities', () => {
      const entity: SpatialEntity = {
        id: 'test-1',
        x: 100,
        y: 100,
        width: 16,
        height: 16
      };
      
      grid.insert(entity);
      expect(grid.size).toBe(1);
      
      grid.remove(entity);
      expect(grid.size).toBe(0);
    });
    
    it('should update entity positions', () => {
      const entity: SpatialEntity = {
        id: 'test-1',
        x: 100,
        y: 100,
        width: 16,
        height: 16
      };
      
      grid.insert(entity);
      
      grid.update(entity, 200, 200);
      
      expect(entity.x).toBe(200);
      expect(entity.y).toBe(200);
      expect(grid.size).toBe(1);
    });
  });
  
  describe('Spatial Queries', () => {
    it('should find entities in a query area', () => {
      const entities: SpatialEntity[] = [
        { id: '1', x: 50, y: 50, width: 16, height: 16 },
        { id: '2', x: 150, y: 150, width: 16, height: 16 },
        { id: '3', x: 250, y: 250, width: 16, height: 16 }
      ];
      
      for (const entity of entities) {
        grid.insert(entity);
      }
      
      // Query around entity 1
      const result = grid.query(0, 0, 100, 100);
      
      expect(result.length).toBe(1);
      expect(result[0].id).toBe('1');
    });
    
    it('should find entities within radius', () => {
      const entities: SpatialEntity[] = [
        { id: '1', x: 100, y: 100, width: 16, height: 16 },
        { id: '2', x: 120, y: 100, width: 16, height: 16 },
        { id: '3', x: 200, y: 200, width: 16, height: 16 }
      ];
      
      for (const entity of entities) {
        grid.insert(entity);
      }
      
      const result = grid.queryRadius(108, 108, 50);
      
      expect(result.length).toBe(2);
      expect(result.some(e => e.id === '1')).toBe(true);
      expect(result.some(e => e.id === '2')).toBe(true);
    });
    
    it('should handle entities spanning multiple cells', () => {
      const entity: SpatialEntity = {
        id: 'large',
        x: 50,
        y: 50,
        width: 200,  // Spans multiple 64px cells
        height: 200
      };
      
      grid.insert(entity);
      
      // Query any overlapping area
      const result1 = grid.query(0, 0, 100, 100);
      const result2 = grid.query(100, 100, 100, 100);
      
      expect(result1.length).toBe(1);
      expect(result2.length).toBe(1);
      expect(result1[0].id).toBe('large');
    });
  });
  
  describe('Collision Detection', () => {
    it('should correctly detect AABB overlaps', () => {
      const entities: SpatialEntity[] = [
        { id: 'a', x: 0, y: 0, width: 50, height: 50 },
        { id: 'b', x: 40, y: 40, width: 50, height: 50 },  // Overlaps with 'a'
        { id: 'c', x: 200, y: 200, width: 50, height: 50 } // Doesn't overlap
      ];
      
      for (const entity of entities) {
        grid.insert(entity);
      }
      
      // Query overlapping entity 'a'
      const result = grid.query(0, 0, 50, 50);
      
      expect(result.length).toBe(2);
      expect(result.some(e => e.id === 'a')).toBe(true);
      expect(result.some(e => e.id === 'b')).toBe(true);
      expect(result.some(e => e.id === 'c')).toBe(false);
    });
  });
  
  describe('Statistics', () => {
    it('should track query statistics', () => {
      const entity: SpatialEntity = {
        id: 'test',
        x: 100,
        y: 100,
        width: 16,
        height: 16
      };
      
      grid.insert(entity);
      
      // Perform some queries
      grid.query(0, 0, 200, 200);
      grid.query(50, 50, 100, 100);
      
      const stats = grid.getStats();
      
      expect(stats.queriesProcessed).toBe(2);
      expect(stats.entitiesChecked).toBeGreaterThan(0);
    });
    
    it('should track bucket statistics', () => {
      const entities: SpatialEntity[] = [];
      for (let i = 0; i < 10; i++) {
        entities.push({
          id: `entity-${i}`,
          x: i * 70,  // Spread across cells
          y: 100,
          width: 16,
          height: 16
        });
      }
      
      for (const entity of entities) {
        grid.insert(entity);
      }
      
      const stats = grid.getStats();
      
      expect(stats.totalEntities).toBe(10);
      expect(stats.totalBuckets).toBeGreaterThan(0);
    });
  });
  
  describe('Edge Cases', () => {
    it('should handle entities at origin', () => {
      const entity: SpatialEntity = {
        id: 'origin',
        x: 0,
        y: 0,
        width: 16,
        height: 16
      };
      
      grid.insert(entity);
      
      const result = grid.query(0, 0, 50, 50);
      
      expect(result.length).toBe(1);
    });
    
    it('should handle entities with zero size', () => {
      const entity: SpatialEntity = {
        id: 'point',
        x: 100,
        y: 100,
        width: 0,
        height: 0
      };
      
      grid.insert(entity);
      
      expect(grid.size).toBe(1);
    });
    
    it('should handle clearing and reinserting', () => {
      for (let i = 0; i < 5; i++) {
        grid.insert({
          id: `entity-${i}`,
          x: i * 50,
          y: 100,
          width: 16,
          height: 16
        });
      }
      
      expect(grid.size).toBe(5);
      
      grid.clear();
      
      expect(grid.size).toBe(0);
      expect(grid.isEmpty).toBe(true);
      
      grid.insert({
        id: 'new-entity',
        x: 100,
        y: 100,
        width: 16,
        height: 16
      });
      
      expect(grid.size).toBe(1);
    });
  });
});

describe('Tile Spatial Grid', () => {
  let tileGrid: TileSpatialGrid;
  
  beforeEach(() => {
    tileGrid = new TileSpatialGrid(51, 51, 16);
  });
  
  describe('Basic Operations', () => {
    it('should insert and retrieve entities by tile position', () => {
      tileGrid.insert('player', 10, 10);
      
      const entities = tileGrid.getAt(10, 10);
      
      expect(entities.length).toBe(1);
      expect(entities[0]).toBe('player');
    });
    
    it('should handle multiple entities at same tile', () => {
      tileGrid.insert('entity-1', 10, 10);
      tileGrid.insert('entity-2', 10, 10);
      
      const entities = tileGrid.getAt(10, 10);
      
      expect(entities.length).toBe(2);
    });
    
    it('should remove entities', () => {
      tileGrid.insert('player', 10, 10);
      tileGrid.remove('player');
      
      const entities = tileGrid.getAt(10, 10);
      
      expect(entities.length).toBe(0);
    });
    
    it('should update entity position', () => {
      tileGrid.insert('player', 10, 10);
      tileGrid.insert('player', 20, 20);  // Update position
      
      expect(tileGrid.getAt(10, 10).length).toBe(0);
      expect(tileGrid.getAt(20, 20).length).toBe(1);
    });
  });
  
  describe('Area Queries', () => {
    it('should find entities in rectangular area', () => {
      tileGrid.insert('1', 5, 5);
      tileGrid.insert('2', 10, 10);
      tileGrid.insert('3', 15, 15);
      tileGrid.insert('4', 40, 40);
      
      const entities = tileGrid.getInArea(0, 0, 20, 20);
      
      expect(entities.length).toBe(3);
      expect(entities).toContain('1');
      expect(entities).toContain('2');
      expect(entities).toContain('3');
      expect(entities).not.toContain('4');
    });
    
    it('should find entities within radius', () => {
      tileGrid.insert('1', 10, 10);
      tileGrid.insert('2', 12, 10);
      tileGrid.insert('3', 20, 20);
      
      const entities = tileGrid.getInRadius(10, 10, 5);
      
      expect(entities.length).toBe(2);
      expect(entities).toContain('1');
      expect(entities).toContain('2');
    });
  });
  
  describe('Performance', () => {
    it('should handle many entities efficiently', () => {
      const start = performance.now();
      
      // Insert 1000 entities
      for (let i = 0; i < 1000; i++) {
        tileGrid.insert(`entity-${i}`, i % 51, Math.floor(i / 51));
      }
      
      const insertTime = performance.now() - start;
      
      // Query should be fast
      const queryStart = performance.now();
      const entities = tileGrid.getInArea(0, 0, 10, 10);
      const queryTime = performance.now() - queryStart;
      
      expect(insertTime).toBeLessThan(100);  // Should insert in under 100ms
      expect(queryTime).toBeLessThan(5);     // Query should be very fast
    });
  });
});

describe('Global Spatial Grid', () => {
  afterEach(() => {
    resetSpatialGrid();
  });
  
  it('should provide a global singleton grid', () => {
    const grid1 = getSpatialGrid();
    const grid2 = getSpatialGrid();
    
    expect(grid1).toBe(grid2);
  });
  
  it('should reset global grid', () => {
    const grid1 = getSpatialGrid();
    resetSpatialGrid();
    const grid2 = getSpatialGrid();
    
    expect(grid1).not.toBe(grid2);
  });
});
