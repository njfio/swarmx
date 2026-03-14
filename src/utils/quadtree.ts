/**
 * Ninja Dungeon RL - Quadtree Spatial Partitioning
 * 
 * Implements a Quadtree data structure for efficient spatial queries
 * and collision detection. Reduces O(n²) collision checks to O(n log n)
 * by partitioning space into quadrants.
 * 
 * @module utils/quadtree
 * 
 * @architecture
 * ```
 *              ┌─────────────────────┐
 *              │                     │
 *              │     NW  │  NE       │
 *              │         │           │
 *              │─────────┼───────────│
 *              │         │           │
 *              │     SW  │  SE       │
 *              │                     │
 *              └─────────────────────┘
 * 
 * Each node can:
 * - Hold up to capacity objects
 * - Subdivide into 4 children when full
 * - Query objects in a region
 * - Update object positions
 * ```
 * 
 * @performance
 * - Insert: O(log n) average
 * - Query: O(log n + k) where k is results
 * - Update: O(log n) average
 * - Memory: O(n) where n is number of objects
 * 
 * @usage
 * ```typescript
 * const quadtree = new Quadtree({ x: 0, y: 0, width: 1000, height: 1000 });
 * 
 * // Insert entities
 * quadtree.insert({ x: 100, y: 100, width: 16, height: 16, id: 'player' });
 * 
 * // Query nearby entities
 * const nearby = quadtree.query({ x: 90, y: 90, width: 32, height: 32 });
 * 
 * // Check collisions
 * const collisions = quadtree.getCollisions(entity);
 * ```
 */

// ============================================
// Types
// ============================================

/**
 * Rectangle bounds
 */
export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Quadtree object with position and dimensions
 */
export interface QuadtreeObject {
  x: number;
  y: number;
  width: number;
  height: number;
  id?: string;
  [key: string]: any;
}

/**
 * Quadtree node
 */
interface QuadtreeNode {
  bounds: Bounds;
  objects: QuadtreeObject[];
  children: QuadtreeNode[] | null;
  depth: number;
}

/**
 * Quadtree configuration
 */
export interface QuadtreeConfig {
  /** Maximum objects per node before subdivision */
  maxObjects: number;
  /** Maximum depth of the tree */
  maxDepth: number;
  /** Whether to remove empty nodes */
  autoCleanup: boolean;
}

/**
 * Default quadtree configuration
 */
const DEFAULT_CONFIG: QuadtreeConfig = {
  maxObjects: 4,
  maxDepth: 8,
  autoCleanup: true
};

// ============================================
// Quadtree Implementation
// ============================================

/**
 * Quadtree spatial partitioning structure
 * 
 * Efficiently organizes objects in 2D space for fast spatial queries.
 * Used for:
 * - Collision detection optimization
 * - Spatial queries (find nearby entities)
 * - Viewport culling (only render visible objects)
 * - Pathfinding optimization (check nearby obstacles)
 */
export class Quadtree {
  private root: QuadtreeNode;
  private config: QuadtreeConfig;
  private objectCount: number = 0;
  private nodeCount: number = 1;
  
  /**
   * Create a new quadtree
   * @param bounds The root bounds of the quadtree
   * @param config Configuration options
   */
  constructor(bounds: Bounds, config: Partial<QuadtreeConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.root = this.createNode(bounds, 0);
  }
  
  /**
   * Create a new quadtree node
   */
  private createNode(bounds: Bounds, depth: number): QuadtreeNode {
    return {
      bounds,
      objects: [],
      children: null,
      depth
    };
  }
  
  /**
   * Check if bounds overlap
   */
  private boundsOverlap(a: Bounds, b: Bounds): boolean {
    return !(
      a.x + a.width <= b.x ||
      b.x + b.width <= a.x ||
      a.y + a.height <= b.y ||
      b.y + b.height <= a.y
    );
  }
  
  /**
   * Check if object is within bounds
   */
  private isWithinBounds(obj: QuadtreeObject, bounds: Bounds): boolean {
    return (
      obj.x >= bounds.x &&
      obj.y >= bounds.y &&
      obj.x + obj.width <= bounds.x + bounds.width &&
      obj.y + obj.height <= bounds.y + bounds.height
    );
  }
  
  /**
   * Divide a node into 4 children
   */
  private subdivide(node: QuadtreeNode): void {
    const { x, y, width, height } = node.bounds;
    const halfWidth = width / 2;
    const halfHeight = height / 2;
    const nextDepth = node.depth + 1;
    
    node.children = [
      // Northwest
      this.createNode(
        { x, y, width: halfWidth, height: halfHeight },
        nextDepth
      ),
      // Northeast
      this.createNode(
        { x: x + halfWidth, y, width: halfWidth, height: halfHeight },
        nextDepth
      ),
      // Southwest
      this.createNode(
        { x, y: y + halfHeight, width: halfWidth, height: halfHeight },
        nextDepth
      ),
      // Southeast
      this.createNode(
        { x: x + halfWidth, y: y + halfHeight, width: halfWidth, height: halfHeight },
        nextDepth
      )
    ];
    
    this.nodeCount += 4;
    
    // Redistribute existing objects
    const objects = [...node.objects];
    node.objects = [];
    
    for (const obj of objects) {
      this.insertIntoNode(node, obj);
    }
  }
  
  /**
   * Insert object into a node
   */
  private insertIntoNode(node: QuadtreeNode, obj: QuadtreeObject): boolean {
    // If node has children, try to insert into appropriate child
    if (node.children) {
      for (const child of node.children) {
        if (this.isWithinBounds(obj, child.bounds)) {
          return this.insertIntoNode(child, obj);
        }
      }
    }
    
    // Object doesn't fit entirely in any child, store in this node
    node.objects.push(obj);
    
    // Check if we need to subdivide
    if (
      !node.children &&
      node.objects.length > this.config.maxObjects &&
      node.depth < this.config.maxDepth
    ) {
      this.subdivide(node);
    }
    
    return true;
  }
  
  /**
   * Insert an object into the quadtree
   * @param obj The object to insert
   * @returns True if insertion was successful
   */
  insert(obj: QuadtreeObject): boolean {
    if (!this.isWithinBounds(obj, this.root.bounds)) {
      console.warn('Object outside quadtree bounds:', obj);
      return false;
    }
    
    this.insertIntoNode(this.root, obj);
    this.objectCount++;
    return true;
  }
  
  /**
   * Insert multiple objects
   * @param objects Array of objects to insert
   */
  insertBatch(objects: QuadtreeObject[]): void {
    for (const obj of objects) {
      this.insert(obj);
    }
  }
  
  /**
   * Query objects that overlap with the given bounds
   * @param bounds The bounds to query
   * @param node Optional starting node (defaults to root)
   * @returns Array of overlapping objects
   */
  query(bounds: Bounds, node: QuadtreeNode = this.root): QuadtreeObject[] {
    const results: QuadtreeObject[] = [];
    
    // Check if bounds overlap with this node
    if (!this.boundsOverlap(bounds, node.bounds)) {
      return results;
    }
    
    // Add objects from this node
    for (const obj of node.objects) {
      if (this.boundsOverlap(bounds, obj)) {
        results.push(obj);
      }
    }
    
    // Recursively check children
    if (node.children) {
      for (const child of node.children) {
        results.push(...this.query(bounds, child));
      }
    }
    
    return results;
  }
  
  /**
   * Get all objects that collide with a given object
   * @param obj The object to check collisions for
   * @returns Array of colliding objects (excluding the input object)
   */
  getCollisions(obj: QuadtreeObject): QuadtreeObject[] {
    const candidates = this.query(obj);
    
    return candidates.filter(candidate => {
      // Exclude self
      if (candidate === obj) return false;
      if (obj.id && candidate.id && candidate.id === obj.id) return false;
      
      // Check actual collision
      return this.boundsOverlap(obj, candidate);
    });
  }
  
  /**
   * Find nearest object to a point
   * @param x X coordinate
   * @param y Y coordinate
   * @param maxDistance Maximum search distance
   * @returns Nearest object or null
   */
  findNearest(x: number, y: number, maxDistance: number = Infinity): QuadtreeObject | null {
    const searchBounds: Bounds = {
      x: x - maxDistance,
      y: y - maxDistance,
      width: maxDistance * 2,
      height: maxDistance * 2
    };
    
    const candidates = this.query(searchBounds);
    
    let nearest: QuadtreeObject | null = null;
    let nearestDist = maxDistance;
    
    for (const obj of candidates) {
      const cx = obj.x + obj.width / 2;
      const cy = obj.y + obj.height / 2;
      const dist = Math.sqrt((cx - x) ** 2 + (cy - y) ** 2);
      
      if (dist < nearestDist) {
        nearestDist = dist;
        nearest = obj;
      }
    }
    
    return nearest;
  }
  
  /**
   * Find all objects within a radius of a point
   * @param x Center X coordinate
   * @param y Center Y coordinate
   * @param radius Search radius
   * @returns Array of objects within radius
   */
  findWithinRadius(x: number, y: number, radius: number): QuadtreeObject[] {
    const searchBounds: Bounds = {
      x: x - radius,
      y: y - radius,
      width: radius * 2,
      height: radius * 2
    };
    
    const candidates = this.query(searchBounds);
    const radiusSquared = radius * radius;
    
    return candidates.filter(obj => {
      const cx = obj.x + obj.width / 2;
      const cy = obj.y + obj.height / 2;
      const distSquared = (cx - x) ** 2 + (cy - y) ** 2;
      return distSquared <= radiusSquared;
    });
  }
  
  /**
   * Remove an object from the quadtree
   * @param obj The object to remove
   * @returns True if object was found and removed
   */
  remove(obj: QuadtreeObject): boolean {
    return this.removeFromNode(this.root, obj);
  }
  
  /**
   * Remove object from a specific node
   */
  private removeFromNode(node: QuadtreeNode, obj: QuadtreeObject): boolean {
    // Try to find and remove from this node
    const index = node.objects.findIndex(o => o === obj || (obj.id && o.id === obj.id));
    if (index !== -1) {
      node.objects.splice(index, 1);
      this.objectCount--;
      return true;
    }
    
    // Try children
    if (node.children) {
      for (const child of node.children) {
        if (this.boundsOverlap(obj, child.bounds)) {
          if (this.removeFromNode(child, obj)) {
            return true;
          }
        }
      }
    }
    
    return false;
  }
  
  /**
   * Clear all objects from the quadtree
   */
  clear(): void {
    this.root = this.createNode(this.root.bounds, 0);
    this.objectCount = 0;
    this.nodeCount = 1;
  }
  
  /**
   * Get the total number of objects in the tree
   */
  get size(): number {
    return this.objectCount;
  }
  
  /**
   * Get the number of nodes in the tree
   */
  get nodes(): number {
    return this.nodeCount;
  }
  
  /**
   * Get tree statistics
   */
  getStats(): QuadtreeStats {
    let maxDepth = 0;
    let totalObjectsInLeaves = 0;
    let leafCount = 0;
    
    const traverse = (node: QuadtreeNode) => {
      maxDepth = Math.max(maxDepth, node.depth);
      
      if (!node.children) {
        leafCount++;
        totalObjectsInLeaves += node.objects.length;
      } else {
        for (const child of node.children) {
          traverse(child);
        }
      }
    };
    
    traverse(this.root);
    
    return {
      objectCount: this.objectCount,
      nodeCount: this.nodeCount,
      maxDepth,
      leafCount,
      avgObjectsPerLeaf: leafCount > 0 ? totalObjectsInLeaves / leafCount : 0
    };
  }
  
  /**
   * Visualize the quadtree (for debugging)
   * Returns an array of bounds for rendering
   */
  visualize(): Bounds[] {
    const bounds: Bounds[] = [];
    
    const traverse = (node: QuadtreeNode) => {
      bounds.push(node.bounds);
      
      if (node.children) {
        for (const child of node.children) {
          traverse(child);
        }
      }
    };
    
    traverse(this.root);
    return bounds;
  }
}

// ============================================
// Statistics
// ============================================

export interface QuadtreeStats {
  objectCount: number;
  nodeCount: number;
  maxDepth: number;
  leafCount: number;
  avgObjectsPerLeaf: number;
}

// ============================================
// Helper Functions
// ============================================

/**
 * Create a quadtree sized for a dungeon
 * @param dungeonWidth Dungeon width in pixels
 * @param dungeonHeight Dungeon height in pixels
 * @param tileSize Size of each tile in pixels
 * @returns Quadtree configured for the dungeon
 */
export function createDungeonQuadtree(
  dungeonWidth: number,
  dungeonHeight: number,
  tileSize: number = 16
): Quadtree {
  return new Quadtree(
    {
      x: 0,
      y: 0,
      width: dungeonWidth * tileSize,
      height: dungeonHeight * tileSize
    },
    {
      maxObjects: 8,
      maxDepth: 6,
      autoCleanup: true
    }
  );
}

/**
 * Check collision between two objects
 * @param a First object
 * @param b Second object
 * @returns True if objects overlap
 */
export function checkCollision(a: QuadtreeObject, b: QuadtreeObject): boolean {
  return !(
    a.x + a.width <= b.x ||
    b.x + b.width <= a.x ||
    a.y + a.height <= b.y ||
    b.y + b.height <= a.y
  );
}

/**
 * Get distance between two objects (center to center)
 * @param a First object
 * @param b Second object
 * @returns Distance in pixels
 */
export function getDistance(a: QuadtreeObject, b: QuadtreeObject): number {
  const ax = a.x + a.width / 2;
  const ay = a.y + a.height / 2;
  const bx = b.x + b.width / 2;
  const by = b.y + b.height / 2;
  
  return Math.sqrt((bx - ax) ** 2 + (by - ay) ** 2);
}

/**
 * Get Manhattan distance between two objects
 * @param a First object
 * @param b Second object
 * @returns Manhattan distance in pixels
 */
export function getManhattanDistance(a: QuadtreeObject, b: QuadtreeObject): number {
  const ax = a.x + a.width / 2;
  const ay = a.y + a.height / 2;
  const bx = b.x + b.width / 2;
  const by = b.y + b.height / 2;
  
  return Math.abs(bx - ax) + Math.abs(by - ay);
}
