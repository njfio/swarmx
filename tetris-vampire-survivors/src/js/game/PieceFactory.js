/**
 * PieceFactory - Creates and manages tetromino pieces
 */

import { CONFIG } from '../config.js';

// Rotation states for SRS (Super Rotation System)
const ROTATION_OFFSETS = {
  // Wall kick data for JLSTZ pieces
  'JLSTZ': {
    '0>1': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
    '1>0': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
    '1>2': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
    '2>1': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
    '2>3': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
    '3>2': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
    '3>0': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
    '0>3': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]]
  },
  // Wall kick data for I piece
  'I': {
    '0>1': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
    '1>0': [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
    '1>2': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
    '2>1': [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
    '2>3': [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
    '3>2': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
    '3>0': [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
    '0>3': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]]
  }
};

export class PieceFactory {
  constructor() {
    this.pieceTypes = Object.keys(CONFIG.TETROMINOES);
    this.bag = [];
  }

  /**
   * Get next piece type using 7-bag randomizer
   * @returns {string} Piece type (I, O, T, S, Z, J, L)
   */
  getNextType() {
    if (this.bag.length === 0) {
      this.refillBag();
    }
    return this.bag.pop();
  }

  /**
   * Refill the bag with all 7 pieces in random order
   */
  refillBag() {
    this.bag = [...this.pieceTypes];
    // Fisher-Yates shuffle
    for (let i = this.bag.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
    }
  }

  /**
   * Create a new piece at the spawn position
   * @param {string} type - Piece type (optional, random if not provided)
   * @returns {Object} Piece object
   */
  createPiece(type = null) {
    const pieceType = type || this.getNextType();
    const config = CONFIG.TETROMINOES[pieceType];
    
    return {
      type: pieceType,
      shape: this.cloneShape(config.shape),
      color: config.color,
      weapon: config.weapon,
      rotation: 0,
      x: Math.floor((CONFIG.GRID.WIDTH - config.shape[0].length) / 2),
      y: 0
    };
  }

  /**
   * Clone a shape matrix
   * @param {number[][]} shape - Shape to clone
   * @returns {number[][]} Cloned shape
   */
  cloneShape(shape) {
    return shape.map(row => [...row]);
  }

  /**
   * Rotate a piece clockwise or counter-clockwise
   * @param {Object} piece - The piece to rotate
   * @param {boolean} clockwise - Direction of rotation
   * @param {Function} collisionCheck - Function to check if position is valid
   * @returns {Object|null} Rotated piece or null if rotation not possible
   */
  rotatePiece(piece, clockwise = true, collisionCheck) {
    const oldRotation = piece.rotation;
    const newRotation = clockwise 
      ? (piece.rotation + 1) % 4 
      : (piece.rotation + 3) % 4;
    
    // Get the rotated shape
    const rotatedShape = this.getRotatedShape(piece.shape, clockwise);
    
    // Get wall kick data
    const kickKey = `${oldRotation}>${newRotation}`;
    const kickData = piece.type === 'I' 
      ? ROTATION_OFFSETS.I[kickKey]
      : ROTATION_OFFSETS.JLSTZ[kickKey];
    
    // Try each wall kick offset
    for (const [dx, dy] of kickData) {
      const newX = piece.x + dx;
      const newY = piece.y - dy; // Note: Y is inverted in wall kick data
      
      if (!collisionCheck(rotatedShape, newX, newY)) {
        return {
          ...piece,
          shape: rotatedShape,
          rotation: newRotation,
          x: newX,
          y: newY
        };
      }
    }
    
    return null; // Rotation not possible
  }

  /**
   * Get rotated shape matrix
   * @param {number[][]} shape - Original shape
   * @param {boolean} clockwise - Direction
   * @returns {number[][]} Rotated shape
   */
  getRotatedShape(shape, clockwise = true) {
    const N = shape.length;
    const rotated = Array.from({ length: N }, () => Array(N).fill(0));
    
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        if (clockwise) {
          rotated[x][N - 1 - y] = shape[y][x];
        } else {
          rotated[N - 1 - x][y] = shape[y][x];
        }
      }
    }
    
    return rotated;
  }

  /**
   * Get all cells occupied by a piece
   * @param {Object} piece - The piece
   * @returns {Array<{x: number, y: number, color: number}>} Occupied cells
   */
  getOccupiedCells(piece) {
    const cells = [];
    for (let y = 0; y < piece.shape.length; y++) {
      for (let x = 0; x < piece.shape[y].length; x++) {
        if (piece.shape[y][x]) {
          cells.push({
            x: piece.x + x,
            y: piece.y + y,
            color: piece.shape[y][x]
          });
        }
      }
    }
    return cells;
  }

  /**
   * Get the bounding box of a piece
   * @param {Object} piece - The piece
   * @returns {Object} {minX, maxX, minY, maxY}
   */
  getBounds(piece) {
    let minX = piece.shape[0].length;
    let maxX = 0;
    let minY = piece.shape.length;
    let maxY = 0;

    for (let y = 0; y < piece.shape.length; y++) {
      for (let x = 0; x < piece.shape[y].length; x++) {
        if (piece.shape[y][x]) {
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
        }
      }
    }

    return {
      minX: piece.x + minX,
      maxX: piece.x + maxX,
      minY: piece.y + minY,
      maxY: piece.y + maxY
    };
  }

  /**
   * Preview the next rotations for a piece (for AI planning)
   * @param {Object} piece - The piece
   * @returns {Array<Object>} Array of piece states for each rotation
   */
  getAllRotations(piece) {
    const rotations = [];
    let current = { ...piece };
    
    for (let i = 0; i < 4; i++) {
      rotations.push({
        shape: this.cloneShape(current.shape),
        rotation: current.rotation
      });
      current.shape = this.getRotatedShape(current.shape, true);
      current.rotation = (current.rotation + 1) % 4;
    }
    
    return rotations;
  }
}

// Singleton instance
export const pieceFactory = new PieceFactory();
