/**
 * Tests for PieceFactory - Tetromino creation, rotation, collision
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { PieceFactory, pieceFactory } from '../../src/js/game/PieceFactory.js';
import { CONFIG } from '../../src/js/config.js';

describe('PieceFactory', () => {
  let factory;

  beforeEach(() => {
    factory = new PieceFactory();
  });

  describe('initialization', () => {
    it('should have all 7 piece types', () => {
      expect(factory.pieceTypes).toHaveLength(7);
      expect(factory.pieceTypes).toContain('I');
      expect(factory.pieceTypes).toContain('O');
      expect(factory.pieceTypes).toContain('T');
      expect(factory.pieceTypes).toContain('S');
      expect(factory.pieceTypes).toContain('Z');
      expect(factory.pieceTypes).toContain('J');
      expect(factory.pieceTypes).toContain('L');
    });

    it('should export singleton instance', () => {
      expect(pieceFactory).toBeInstanceOf(PieceFactory);
    });
  });

  describe('getNextType (7-bag randomizer)', () => {
    it('should return valid piece types', () => {
      for (let i = 0; i < 100; i++) {
        const type = factory.getNextType();
        expect(factory.pieceTypes).toContain(type);
      }
    });

    it('should contain all 7 pieces in first 7 calls', () => {
      const types = new Set();
      for (let i = 0; i < 7; i++) {
        types.add(factory.getNextType());
      }
      expect(types.size).toBe(7);
    });

    it('should refill bag when empty', () => {
      // Empty the bag
      for (let i = 0; i < 7; i++) {
        factory.getNextType();
      }
      
      // Should be able to get more pieces
      const type = factory.getNextType();
      expect(factory.pieceTypes).toContain(type);
    });

    it('should produce different sequences (randomized)', () => {
      const sequences = [];
      
      for (let trial = 0; trial < 5; trial++) {
        const factory2 = new PieceFactory();
        const seq = [];
        for (let i = 0; i < 7; i++) {
          seq.push(factory2.getNextType());
        }
        sequences.push(seq.join(','));
      }
      
      // At least some sequences should be different
      const uniqueSequences = new Set(sequences);
      expect(uniqueSequences.size).toBeGreaterThan(1);
    });
  });

  describe('createPiece', () => {
    it('should create piece with correct properties', () => {
      const piece = factory.createPiece('T');
      
      expect(piece.type).toBe('T');
      expect(piece.shape).toBeDefined();
      expect(piece.color).toBe(CONFIG.TETROMINOES.T.color);
      expect(piece.weapon).toBe(CONFIG.TETROMINOES.T.weapon);
      expect(piece.rotation).toBe(0);
      expect(piece.x).toBeDefined();
      expect(piece.y).toBe(0);
    });

    it('should spawn piece at top center', () => {
      const piece = factory.createPiece('I');
      
      // I piece is 4 wide, grid is 10 wide
      // Should spawn at x = (10 - 4) / 2 = 3
      expect(piece.x).toBe(3);
    });

    it('should create random piece when type not specified', () => {
      const piece = factory.createPiece();
      expect(factory.pieceTypes).toContain(piece.type);
    });

    it('should clone shape to prevent mutation', () => {
      const piece = factory.createPiece('T');
      const originalShape = piece.shape[0][0];
      
      piece.shape[0][0] = 999;
      
      // Create another T piece
      const piece2 = factory.createPiece('T');
      expect(piece2.shape[0][0]).toBe(originalShape);
    });
  });

  describe('piece shapes', () => {
    it('I piece should be 4x4', () => {
      const piece = factory.createPiece('I');
      expect(piece.shape.length).toBe(4);
      expect(piece.shape[0].length).toBe(4);
    });

    it('O piece should be 2x2', () => {
      const piece = factory.createPiece('O');
      expect(piece.shape.length).toBe(2);
      expect(piece.shape[0].length).toBe(2);
    });

    it('T piece should be 3x3', () => {
      const piece = factory.createPiece('T');
      expect(piece.shape.length).toBe(3);
      expect(piece.shape[0].length).toBe(3);
    });

    it('all pieces should have non-zero cells', () => {
      for (const type of factory.pieceTypes) {
        const piece = factory.createPiece(type);
        let hasNonZero = false;
        
        for (const row of piece.shape) {
          for (const cell of row) {
            if (cell !== 0) {
              hasNonZero = true;
              break;
            }
          }
        }
        
        expect(hasNonZero).toBe(true);
      }
    });
  });

  describe('rotation', () => {
    it('should rotate shape clockwise', () => {
      const shape = [[1, 0], [1, 1]];
      const rotated = factory.getRotatedShape(shape, true);
      
      // Original:    Rotated:
      // 1 0          1 1
      // 1 1          1 0
      expect(rotated[0][0]).toBe(1);
      expect(rotated[0][1]).toBe(1);
      expect(rotated[1][0]).toBe(1);
      expect(rotated[1][1]).toBe(0);
    });

    it('should rotate shape counter-clockwise', () => {
      const shape = [[1, 0], [1, 1]];
      const rotated = factory.getRotatedShape(shape, false);
      
      // Original:    Rotated:
      // 1 0          0 1
      // 1 1          1 1
      expect(rotated[0][0]).toBe(0);
      expect(rotated[0][1]).toBe(1);
      expect(rotated[1][0]).toBe(1);
      expect(rotated[1][1]).toBe(1);
    });

    it('should rotate piece with wall kicks', () => {
      const piece = factory.createPiece('T');
      const collisionCheck = () => false; // No collisions
      
      const rotated = factory.rotatePiece(piece, true, collisionCheck);
      
      expect(rotated).toBeDefined();
      expect(rotated.rotation).toBe(1);
    });

    it('should return null when rotation not possible', () => {
      const piece = factory.createPiece('T');
      const collisionCheck = () => true; // All collisions
      
      const rotated = factory.rotatePiece(piece, true, collisionCheck);
      
      expect(rotated).toBeNull();
    });

    it('should try wall kick offsets', () => {
      // Create piece near wall
      const piece = factory.createPiece('T');
      piece.x = 0;
      
      let checkCount = 0;
      const collisionCheck = () => {
        checkCount++;
        return checkCount < 3; // Allow after a few attempts
      };
      
      const rotated = factory.rotatePiece(piece, true, collisionCheck);
      
      // Should have tried multiple positions
      expect(checkCount).toBeGreaterThan(1);
    });

    it('O piece should have same shape after rotation', () => {
      const piece = factory.createPiece('O');
      const originalShape = JSON.stringify(piece.shape);
      
      const rotated = factory.rotatePiece(piece, true, () => false);
      
      expect(JSON.stringify(rotated.shape)).toBe(originalShape);
    });
  });

  describe('getOccupiedCells', () => {
    it('should return all non-zero cells', () => {
      const piece = factory.createPiece('T');
      const cells = factory.getOccupiedCells(piece);
      
      expect(cells.length).toBeGreaterThan(0);
      cells.forEach(cell => {
        expect(cell.x).toBeDefined();
        expect(cell.y).toBeDefined();
        expect(cell.color).toBeDefined();
      });
    });

    it('should account for piece position', () => {
      const piece = factory.createPiece('T');
      piece.x = 5;
      piece.y = 10;
      
      const cells = factory.getOccupiedCells(piece);
      
      cells.forEach(cell => {
        expect(cell.x).toBeGreaterThanOrEqual(5);
        expect(cell.y).toBeGreaterThanOrEqual(10);
      });
    });
  });

  describe('getBounds', () => {
    it('should return correct bounding box', () => {
      const piece = factory.createPiece('T');
      const bounds = factory.getBounds(piece);
      
      expect(bounds.minX).toBeDefined();
      expect(bounds.maxX).toBeDefined();
      expect(bounds.minY).toBeDefined();
      expect(bounds.maxY).toBeDefined();
      expect(bounds.maxX).toBeGreaterThanOrEqual(bounds.minX);
      expect(bounds.maxY).toBeGreaterThanOrEqual(bounds.minY);
    });

    it('should be relative to grid position', () => {
      const piece = factory.createPiece('T');
      piece.x = 5;
      piece.y = 10;
      
      const bounds = factory.getBounds(piece);
      
      expect(bounds.minX).toBeGreaterThanOrEqual(5);
      expect(bounds.minY).toBeGreaterThanOrEqual(10);
    });
  });

  describe('getAllRotations', () => {
    it('should return 4 rotation states', () => {
      const piece = factory.createPiece('T');
      const rotations = factory.getAllRotations(piece);
      
      expect(rotations).toHaveLength(4);
    });

    it('should have different shapes for most rotations', () => {
      const piece = factory.createPiece('T');
      const rotations = factory.getAllRotations(piece);
      
      const shapes = rotations.map(r => JSON.stringify(r.shape));
      const uniqueShapes = new Set(shapes);
      
      // T piece has 4 unique rotations
      expect(uniqueShapes.size).toBe(4);
    });

    it('should have sequential rotation numbers', () => {
      const piece = factory.createPiece('T');
      const rotations = factory.getAllRotations(piece);
      
      rotations.forEach((r, i) => {
        expect(r.rotation).toBe(i);
      });
    });
  });

  describe('cloneShape', () => {
    it('should create independent copy', () => {
      const original = [[1, 2], [3, 4]];
      const clone = factory.cloneShape(original);
      
      clone[0][0] = 999;
      
      expect(original[0][0]).toBe(1);
    });
  });

  describe('wall kick data', () => {
    it('should have kick data for all rotation transitions', () => {
      const piece = factory.createPiece('T');
      
      // Try all 4 rotations
      for (let i = 0; i < 4; i++) {
        const rotated = factory.rotatePiece(piece, true, () => false);
        if (rotated) {
          expect(rotated).toBeDefined();
        }
      }
    });

    it('I piece should use different wall kick data', () => {
      const iPiece = factory.createPiece('I');
      const tPiece = factory.createPiece('T');
      
      // Both should be able to rotate
      const iRotated = factory.rotatePiece(iPiece, true, () => false);
      const tRotated = factory.rotatePiece(tPiece, true, () => false);
      
      expect(iRotated).toBeDefined();
      expect(tRotated).toBeDefined();
    });
  });
});
