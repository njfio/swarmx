/**
 * Ninja Dungeon RL - Tile Utilities
 * 
 * Helper functions for tile type management and queries.
 */

import { TileType, TILE_PROPERTIES, TileProperties } from '@types/index';

/**
 * Get tile properties from tile type
 */
export function getTileProperties(type: TileType): TileProperties {
  return TILE_PROPERTIES[type];
}

/**
 * Check if a tile type is walkable
 */
export function isWalkable(type: TileType): boolean {
  return TILE_PROPERTIES[type].walkable;
}

/**
 * Check if a tile type blocks vision
 */
export function blocksVision(type: TileType): boolean {
  return TILE_PROPERTIES[type].blocksVision;
}

/**
 * Check if a tile type is deadly
 */
export function isDeadly(type: TileType): boolean {
  return TILE_PROPERTIES[type].deadly;
}

/**
 * Check if a tile type is climbable
 */
export function isClimbable(type: TileType): boolean {
  return TILE_PROPERTIES[type].climbable;
}

/**
 * Check if a tile type is a wall variant
 */
export function isWall(type: TileType): boolean {
  return type === TileType.WALL_TOP || 
         type === TileType.WALL_MID || 
         type === TileType.WALL_BOTTOM;
}

/**
 * Get sprite index for rendering
 */
export function getSpriteIndex(type: TileType): number {
  return TILE_PROPERTIES[type].spriteIndex;
}

/**
 * Get collision flags for physics
 */
export function getCollisionFlags(type: TileType): number {
  return TILE_PROPERTIES[type].collisionFlags;
}

/**
 * Convert 2D coordinates to 1D array index
 */
export function toIndex(x: number, y: number, width: number): number {
  return y * width + x;
}

/**
 * Convert 1D array index to 2D coordinates
 */
export function fromIndex(index: number, width: number): { x: number; y: number } {
  return {
    x: index % width,
    y: Math.floor(index / width)
  };
}

/**
 * Get tile from flattened array
 */
export function getTile(tiles: Uint8Array, x: number, y: number, width: number, height: number): TileType {
  if (x < 0 || x >= width || y < 0 || y >= height) {
    return TileType.VOID;
  }
  return tiles[toIndex(x, y, width)] as TileType;
}

/**
 * Set tile in flattened array
 */
export function setTile(tiles: Uint8Array, x: number, y: number, width: number, height: number, type: TileType): void {
  if (x >= 0 && x < width && y >= 0 && y < height) {
    tiles[toIndex(x, y, width)] = type;
  }
}

/**
 * Fill rectangular area with tile type
 */
export function fillRect(
  tiles: Uint8Array,
  x: number,
  y: number,
  width: number,
  height: number,
  dungeonWidth: number,
  dungeonHeight: number,
  type: TileType
): void {
  for (let dy = 0; dy < height; dy++) {
    for (let dx = 0; dx < width; dx++) {
      setTile(tiles, x + dx, y + dy, dungeonWidth, dungeonHeight, type);
    }
  }
}

/**
 * Get 4-directional neighbors (up, right, down, left)
 */
export function getNeighbors(x: number, y: number): Array<{ x: number; y: number }> {
  return [
    { x: x, y: y - 1 },  // Up
    { x: x + 1, y: y },  // Right
    { x: x, y: y + 1 },  // Down
    { x: x - 1, y: y }   // Left
  ];
}

/**
 * Get 8-directional neighbors (including diagonals)
 */
export function getNeighbors8(x: number, y: number): Array<{ x: number; y: number }> {
  return [
    { x: x - 1, y: y - 1 },  // Top-left
    { x: x, y: y - 1 },      // Top
    { x: x + 1, y: y - 1 },  // Top-right
    { x: x - 1, y: y },      // Left
    { x: x + 1, y: y },      // Right
    { x: x - 1, y: y + 1 },  // Bottom-left
    { x: x, y: y + 1 },      // Bottom
    { x: x + 1, y: y + 1 }   // Bottom-right
  ];
}

/**
 * Count wall neighbors (4-directional) for cellular automata
 */
export function countWallNeighbors(
  tiles: Uint8Array,
  x: number,
  y: number,
  width: number,
  height: number
): number {
  let count = 0;
  const neighbors = getNeighbors(x, y);
  
  for (const n of neighbors) {
    if (n.x < 0 || n.x >= width || n.y < 0 || n.y >= height) {
      count++; // Out of bounds counts as wall
    } else if (isWall(getTile(tiles, n.x, n.y, width, height))) {
      count++;
    }
  }
  
  return count;
}

/**
 * Count wall neighbors including diagonals (8-directional)
 */
export function countWallNeighbors8(
  tiles: Uint8Array,
  x: number,
  y: number,
  width: number,
  height: number
): number {
  let count = 0;
  const neighbors = getNeighbors8(x, y);
  
  for (const n of neighbors) {
    if (n.x < 0 || n.x >= width || n.y < 0 || n.y >= height) {
      count++; // Out of bounds counts as wall
    } else if (isWall(getTile(tiles, n.x, n.y, width, height))) {
      count++;
    }
  }
  
  return count;
}

/**
 * Apply wall top/mid/bottom variants based on neighbors
 */
export function applyWallVariants(
  tiles: Uint8Array,
  width: number,
  height: number
): void {
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tile = getTile(tiles, x, y, width, height);
      
      if (tile === TileType.WALL_TOP || tile === TileType.WALL_MID || tile === TileType.WALL_BOTTOM) {
        const below = getTile(tiles, x, y + 1, width, height);
        const above = getTile(tiles, x, y - 1, width, height);
        
        if (isWall(above) && !isWall(below)) {
          setTile(tiles, x, y, width, height, TileType.WALL_BOTTOM);
        } else if (!isWall(above) && isWall(below)) {
          setTile(tiles, x, y, width, height, TileType.WALL_TOP);
        } else if (isWall(above) && isWall(below)) {
          setTile(tiles, x, y, width, height, TileType.WALL_MID);
        } else {
          setTile(tiles, x, y, width, height, TileType.WALL_TOP);
        }
      }
    }
  }
}
