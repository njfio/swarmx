/**
 * Ninja Dungeon RL - Pathfinding Module
 * 
 * A* pathfinding implementation for AI entities.
 */

import { Point, DungeonState } from '@types/index';
import { getTile, isWall } from './tiles';

/**
 * A* pathfinding node
 */
interface PathNode {
  x: number;
  y: number;
  g: number;  // Cost from start
  h: number;  // Heuristic to end
  f: number;  // g + h
  parent: PathNode | null;
}

/**
 * Pathfinding result
 */
export interface PathfindingResult {
  path: Point[];
  cost: number;
  nodesExplored: number;
  success: boolean;
}

/**
 * Pathfinding configuration
 */
export interface PathfindingConfig {
  allowDiagonal: boolean;
  cutCorners: boolean;
  maxIterations: number;
  weight: number;  // Heuristic weight (1 = A*, >1 = greedy)
}

/**
 * Default pathfinding configuration
 */
export const DEFAULT_PATHFINDING_CONFIG: PathfindingConfig = {
  allowDiagonal: false,
  cutCorners: false,
  maxIterations: 2000,
  weight: 1.0
};

/**
 * Manhattan distance heuristic
 */
function manhattan(a: Point, b: Point): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

/**
 * Euclidean distance heuristic
 */
function euclidean(a: Point, b: Point): number {
  return Math.sqrt(Math.pow(b.x - a.x, 2) + Math.pow(b.y - a.y, 2));
}

/**
 * Chebyshev distance heuristic (for diagonal movement)
 */
function chebyshev(a: Point, b: Point): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

/**
 * Get neighbors for a position
 */
function getNeighbors(
  x: number,
  y: number,
  dungeon: DungeonState,
  config: PathfindingConfig
): Point[] {
  const neighbors: Point[] = [];
  const { tiles, width, height } = dungeon;
  
  // 4-directional neighbors (always included)
  const cardinal = [
    { x: x + 1, y: y },
    { x: x - 1, y: y },
    { x: x, y: y + 1 },
    { x: x, y: y - 1 }
  ];
  
  for (const n of cardinal) {
    if (n.x >= 0 && n.x < width && n.y >= 0 && n.y < height) {
      const tile = getTile(tiles, n.x, n.y, width, height);
      if (!isWall(tile)) {
        neighbors.push(n);
      }
    }
  }
  
  // Diagonal neighbors
  if (config.allowDiagonal) {
    const diagonal = [
      { x: x + 1, y: y + 1 },
      { x: x + 1, y: y - 1 },
      { x: x - 1, y: y + 1 },
      { x: x - 1, y: y - 1 }
    ];
    
    for (const n of diagonal) {
      if (n.x >= 0 && n.x < width && n.y >= 0 && n.y < height) {
        const tile = getTile(tiles, n.x, n.y, width, height);
        if (!isWall(tile)) {
          // Check corner cutting
          if (config.cutCorners) {
            neighbors.push(n);
          } else {
            // Only allow if both adjacent cardinal cells are walkable
            const adjX = getTile(tiles, n.x, y, width, height);
            const adjY = getTile(tiles, x, n.y, width, height);
            if (!isWall(adjX) && !isWall(adjY)) {
              neighbors.push(n);
            }
          }
        }
      }
    }
  }
  
  return neighbors;
}

/**
 * Calculate movement cost between two points
 */
function movementCost(a: Point, b: Point): number {
  const dx = Math.abs(b.x - a.x);
  const dy = Math.abs(b.y - a.y);
  
  // Diagonal movement costs sqrt(2) ≈ 1.414
  if (dx === 1 && dy === 1) {
    return 1.414;
  }
  
  return 1;
}

/**
 * Find path using A* algorithm
 * 
 * Includes comprehensive bounds checking for all coordinate access.
 * 
 * @param dungeon - The dungeon state
 * @param start - Starting position
 * @param end - Ending position
 * @param config - Pathfinding configuration
 * @returns Pathfinding result with path and metadata
 */
export function findPathAStar(
  dungeon: DungeonState,
  start: Point,
  end: Point,
  config: PathfindingConfig = DEFAULT_PATHFINDING_CONFIG
): PathfindingResult {
  const { width, height, tiles } = dungeon;
  
  // Validate start and end positions are within bounds
  if (start.x < 0 || start.x >= width || start.y < 0 || start.y >= height) {
    return { path: [], cost: 0, nodesExplored: 0, success: false };
  }
  
  if (end.x < 0 || end.x >= width || end.y < 0 || end.y >= height) {
    return { path: [], cost: 0, nodesExplored: 0, success: false };
  }
  
  // Check if end is walkable
  const endTile = getTile(tiles, end.x, end.y, width, height);
  if (isWall(endTile)) {
    return { path: [], cost: 0, nodesExplored: 0, success: false };
  }
  
  // Check if start is walkable
  const startTile = getTile(tiles, start.x, start.y, width, height);
  if (isWall(startTile)) {
    return { path: [], cost: 0, nodesExplored: 0, success: false };
  }
  
  // Choose heuristic based on diagonal movement
  const heuristic = config.allowDiagonal ? chebyshev : manhattan;
  
  // Open set as priority queue (using array for simplicity)
  const openSet: PathNode[] = [];
  const closedSet = new Set<string>();
  const openMap = new Map<string, PathNode>();
  
  const startNode: PathNode = {
    x: start.x,
    y: start.y,
    g: 0,
    h: heuristic(start, end) * config.weight,
    f: heuristic(start, end) * config.weight,
    parent: null
  };
  
  openSet.push(startNode);
  openMap.set(`${start.x},${start.y}`, startNode);
  
  let nodesExplored = 0;
  
  while (openSet.length > 0 && nodesExplored < config.maxIterations) {
    nodesExplored++;
    
    // Find node with lowest f score
    let currentIndex = 0;
    for (let i = 1; i < openSet.length; i++) {
      if (openSet[i].f < openSet[currentIndex].f) {
        currentIndex = i;
      }
    }
    
    const current = openSet[currentIndex];
    
    // Check if we reached the goal
    if (current.x === end.x && current.y === end.y) {
      // Reconstruct path
      const path: Point[] = [];
      let node: PathNode | null = current;
      while (node) {
        path.unshift({ x: node.x, y: node.y });
        node = node.parent;
      }
      
      return {
        path,
        cost: current.g,
        nodesExplored,
        success: true
      };
    }
    
    // Move current from open to closed
    openSet.splice(currentIndex, 1);
    openMap.delete(`${current.x},${current.y}`);
    closedSet.add(`${current.x},${current.y}`);
    
    // Check neighbors with bounds validation
    const neighbors = getNeighbors(current.x, current.y, dungeon, config);
    
    for (const neighbor of neighbors) {
      const key = `${neighbor.x},${neighbor.y}`;
      
      if (closedSet.has(key)) {
        continue;
      }
      
      const tentativeG = current.g + movementCost(current, neighbor);
      
      const existingNode = openMap.get(key);
      
      if (existingNode) {
        if (tentativeG < existingNode.g) {
          existingNode.g = tentativeG;
          existingNode.f = tentativeG + existingNode.h;
          existingNode.parent = current;
        }
      } else {
        const h = heuristic(neighbor, end) * config.weight;
        const newNode: PathNode = {
          x: neighbor.x,
          y: neighbor.y,
          g: tentativeG,
          h,
          f: tentativeG + h,
          parent: current
        };
        
        openSet.push(newNode);
        openMap.set(key, newNode);
      }
    }
  }
  
  // No path found
  return {
    path: [],
    cost: 0,
    nodesExplored,
    success: false
  };
}

/**
 * Simple pathfinding (4-directional, no diagonal)
 */
export function findPath(
  dungeon: DungeonState,
  start: Point,
  end: Point
): Point[] | null {
  const result = findPathAStar(dungeon, start, end, {
    ...DEFAULT_PATHFINDING_CONFIG,
    allowDiagonal: false
  });
  
  return result.success ? result.path : null;
}

/**
 * Check if two points have line of sight
 */
export function hasLineOfSight(
  dungeon: DungeonState,
  from: Point,
  to: Point
): boolean {
  const { tiles, width, height } = dungeon;
  
  // Bresenham's line algorithm
  let x0 = from.x;
  let y0 = from.y;
  const x1 = to.x;
  const y1 = to.y;
  
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  
  while (true) {
    // Check current position
    const tile = getTile(tiles, x0, y0, width, height);
    if (isWall(tile)) {
      return false;
    }
    
    // Reached destination
    if (x0 === x1 && y0 === y1) {
      return true;
    }
    
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      y0 += sy;
    }
  }
}

/**
 * Get random walkable position near a point
 */
export function getRandomNearbyWalkable(
  dungeon: DungeonState,
  point: Point,
  radius: number
): Point | null {
  const { tiles, width, height } = dungeon;
  const candidates: Point[] = [];
  
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const x = point.x + dx;
      const y = point.y + dy;
      
      if (x >= 0 && x < width && y >= 0 && y < height) {
        const tile = getTile(tiles, x, y, width, height);
        if (!isWall(tile)) {
          candidates.push({ x, y });
        }
      }
    }
  }
  
  if (candidates.length === 0) {
    return null;
  }
  
  return candidates[Math.floor(Math.random() * candidates.length)];
}

/**
 * Flood fill to find all connected walkable tiles
 * 
 * Uses coordinate bounds checking to prevent crashes from out-of-bounds access.
 * 
 * @param dungeon - The dungeon state
 * @param start - Starting position for flood fill
 * @returns Set of reachable tile coordinates as "x,y" strings
 */
export function floodFill(
  dungeon: DungeonState,
  start: Point
): Set<string> {
  const { tiles, width, height } = dungeon;
  const visited = new Set<string>();
  const queue: Point[] = [start];
  
  // Validate start position is within bounds
  if (start.x < 0 || start.x >= width || start.y < 0 || start.y >= height) {
    return visited;
  }
  
  // Check if start tile is walkable
  const startTile = getTile(tiles, start.x, start.y, width, height);
  if (isWall(startTile)) {
    return visited;
  }
  
  visited.add(`${start.x},${start.y}`);
  
  while (queue.length > 0) {
    const current = queue.shift()!;
    
    const neighbors = [
      { x: current.x + 1, y: current.y },
      { x: current.x - 1, y: current.y },
      { x: current.x, y: current.y + 1 },
      { x: current.x, y: current.y - 1 }
    ];
    
    for (const next of neighbors) {
      const key = `${next.x},${next.y}`;
      
      // Bounds checking to prevent crashes
      if (!visited.has(key) && 
          next.x >= 0 && next.x < width && 
          next.y >= 0 && next.y < height) {
        const tile = getTile(tiles, next.x, next.y, width, height);
        if (!isWall(tile)) {
          visited.add(key);
          queue.push(next);
        }
      }
    }
  }
  
  return visited;
}
