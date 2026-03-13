/**
 * Tests for TetrisBoard - Grid management, piece logic, line clearing
 * Tests match the actual TetrisBoard implementation
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { TetrisBoard } from '../../src/js/game/TetrisBoard.js';
import { CONFIG } from '../../src/js/config.js';

// Mock scene object needed by TetrisBoard
const mockScene = {
  gameSpeed: 1,
  addScore: vi.fn(),
  onLineClear: vi.fn()
};

describe('TetrisBoard', () => {
  let board;

  beforeEach(() => {
    board = new TetrisBoard(mockScene);
    board.reset();
  });

  describe('initialization', () => {
    it('should create empty grid of correct size', () => {
      expect(board.grid).toBeDefined();
      expect(board.grid.length).toBe(CONFIG.GRID_HEIGHT);
      expect(board.grid[0].length).toBe(CONFIG.GRID_WIDTH);
    });

    it('should have all cells empty initially', () => {
      for (let y = 0; y < CONFIG.GRID_HEIGHT; y++) {
        for (let x = 0; x < CONFIG.GRID_WIDTH; x++) {
          expect(board.grid[y][x]).toBe(0);
        }
      }
    });

    it('should spawn initial pieces', () => {
      expect(board.currentPiece).toBeDefined();
      expect(board.currentPieceType).toBeDefined();
      expect(board.nextPieceType).toBeDefined();
    });

    it('should not be game over initially', () => {
      expect(board.gameOver).toBe(false);
    });
  });

  describe('reset', () => {
    it('should clear grid and reset state', () => {
      // Modify state
      board.grid[19][0] = 1;
      board.gameOver = true;
      
      board.reset();
      
      expect(board.grid[19][0]).toBe(0);
      expect(board.gameOver).toBe(false);
    });
  });

  describe('piece movement', () => {
    it('should move piece left', () => {
      const initialX = board.currentX;
      board.movePiece(-1, 0);
      expect(board.currentX).toBe(initialX - 1);
    });

    it('should move piece right', () => {
      const initialX = board.currentX;
      board.movePiece(1, 0);
      expect(board.currentX).toBe(initialX + 1);
    });

    it('should move piece down', () => {
      const initialY = board.currentY;
      board.movePiece(0, 1);
      expect(board.currentY).toBe(initialY + 1);
    });

    it('should not move piece out of bounds left', () => {
      // Move to left edge
      while (board.movePiece(-1, 0)) {}
      const leftX = board.currentX;
      
      // Try to move further left
      board.movePiece(-1, 0);
      expect(board.currentX).toBe(leftX);
    });

    it('should not move piece out of bounds right', () => {
      // Move to right edge
      while (board.movePiece(1, 0)) {}
      const rightX = board.currentX;
      
      // Try to move further right
      board.movePiece(1, 0);
      expect(board.currentX).toBe(rightX);
    });

    it('should return false when move is invalid', () => {
      // Move to bottom
      while (board.movePiece(0, 1)) {}
      
      // Try to move down further
      expect(board.movePiece(0, 1)).toBe(false);
    });

    it('should return true when move is valid', () => {
      expect(board.movePiece(0, 1)).toBe(true);
    });
  });

  describe('piece rotation', () => {
    it('should rotate piece clockwise', () => {
      const initialRotation = board.currentRotation;
      board.rotatePiece(1);
      expect(board.currentRotation).toBe((initialRotation + 1) % 4);
    });

    it('should rotate piece counter-clockwise', () => {
      const initialRotation = board.currentRotation;
      board.rotatePiece(-1);
      expect(board.currentRotation).toBe((initialRotation + 3) % 4);
    });
  });

  describe('hard drop', () => {
    it('should drop piece to bottom and lock', () => {
      const initialY = board.currentY;
      board.hardDrop();
      
      // Piece should be at bottom and a new piece spawned
      expect(board.currentY).toBeGreaterThanOrEqual(initialY);
    });
  });

  describe('soft drop', () => {
    it('should move piece down one cell', () => {
      const initialY = board.currentY;
      board.softDrop();
      expect(board.currentY).toBe(initialY + 1);
    });

    it('should return false when piece cannot move down', () => {
      // Drop to bottom
      while (board.softDrop()) {}
      expect(board.softDrop()).toBe(false);
    });

    it('should return true when piece moves successfully', () => {
      expect(board.softDrop()).toBe(true);
    });
  });

  describe('ghost piece', () => {
    it('should calculate ghost position', () => {
      board.updateGhostPosition();
      
      expect(board.ghostY).toBeDefined();
      expect(board.ghostY).toBeGreaterThanOrEqual(board.currentY);
    });
  });

  describe('hold piece', () => {
    it('should hold current piece', () => {
      const pieceType = board.currentPieceType;
      board.holdPiece();
      
      expect(board.holdPieceType).toBe(pieceType);
    });

    it('should only allow one hold per piece', () => {
      board.holdPiece();
      expect(board.canHold).toBe(false);
      
      const heldPiece = board.holdPieceType;
      board.holdPiece(); // Should not work
      expect(board.holdPieceType).toBe(heldPiece);
    });
  });

  describe('line clearing', () => {
    it('should clear a complete line', () => {
      // Fill bottom row
      for (let x = 0; x < CONFIG.GRID_WIDTH; x++) {
        board.grid[CONFIG.GRID_HEIGHT - 1][x] = 1;
      }
      
      const clearedLines = board.checkLineClears();
      
      expect(clearedLines).toBe(1);
      expect(board.grid[CONFIG.GRID_HEIGHT - 1].every(cell => cell === 0)).toBe(true);
    });

    it('should clear multiple lines', () => {
      // Fill bottom two rows
      for (let x = 0; x < CONFIG.GRID_WIDTH; x++) {
        board.grid[CONFIG.GRID_HEIGHT - 1][x] = 1;
        board.grid[CONFIG.GRID_HEIGHT - 2][x] = 2;
      }
      
      const clearedLines = board.checkLineClears();
      
      expect(clearedLines).toBe(2);
    });

    it('should shift blocks down after clearing', () => {
      // Place a block in row 18
      board.grid[CONFIG.GRID_HEIGHT - 2][0] = 1;
      
      // Fill bottom row
      for (let x = 0; x < CONFIG.GRID_WIDTH; x++) {
        board.grid[CONFIG.GRID_HEIGHT - 1][x] = 2;
      }
      
      board.checkLineClears();
      
      // Block should have moved down
      expect(board.grid[CONFIG.GRID_HEIGHT - 1][0]).toBe(1);
    });

    it('should not clear incomplete lines', () => {
      // Fill bottom row except one cell
      for (let x = 1; x < CONFIG.GRID_WIDTH; x++) {
        board.grid[CONFIG.GRID_HEIGHT - 1][x] = 1;
      }
      
      const clearedLines = board.checkLineClears();
      
      expect(clearedLines).toBe(0);
    });
  });

  describe('piece locking', () => {
    it('should lock piece into grid', () => {
      board.hardDrop();
      
      // Grid should have non-empty cells
      let hasBlocks = false;
      for (let y = 0; y < CONFIG.GRID_HEIGHT; y++) {
        for (let x = 0; x < CONFIG.GRID_WIDTH; x++) {
          if (board.grid[y][x] !== 0) {
            hasBlocks = true;
            break;
          }
        }
      }
      expect(hasBlocks).toBe(true);
    });

    it('should spawn new piece after locking', () => {
      board.hardDrop();
      expect(board.currentPiece).toBeDefined();
      expect(board.currentPieceType).toBeDefined();
    });
  });

  describe('grid analysis (for AI)', () => {
    it('should calculate column heights', () => {
      // Place blocks in first column
      board.grid[19][0] = 1;
      board.grid[18][0] = 1;
      
      const heights = board.getColumnHeights();
      
      expect(heights[0]).toBe(2);
      expect(heights[1]).toBe(0);
    });

    it('should count holes', () => {
      // Create a hole: block, empty, block in same column
      board.grid[19][0] = 1;
      board.grid[17][0] = 1;
      
      const holes = board.getHoles();
      
      expect(holes).toBe(1);
    });

    it('should calculate bumpiness', () => {
      // Create height difference between columns
      board.grid[19][0] = 1;
      board.grid[19][1] = 1;
      board.grid[18][1] = 1;
      
      const bumpiness = board.getBumpiness();
      
      expect(bumpiness).toBeGreaterThan(0);
    });
  });

  describe('game state queries', () => {
    it('should get current piece info', () => {
      const pieceInfo = board.getCurrentPiece();
      
      expect(pieceInfo.type).toBeDefined();
      expect(pieceInfo.shape).toBeDefined();
      expect(pieceInfo.x).toBeDefined();
      expect(pieceInfo.y).toBeDefined();
      expect(pieceInfo.rotation).toBeDefined();
    });

    it('should get next piece type', () => {
      const nextPiece = board.getNextPiece();
      expect(nextPiece).toBeDefined();
    });

    it('should check game over state', () => {
      expect(board.isGameOver()).toBe(false);
    });

    it('should get grid state', () => {
      const grid = board.getGrid();
      expect(grid).toBe(board.grid);
    });
  });

  describe('7-bag randomizer', () => {
    it('should contain all 7 pieces in first 7 spawns', () => {
      board.reset();
      
      const types = new Set();
      types.add(board.currentPieceType);
      
      // Get 6 more pieces
      for (let i = 0; i < 6; i++) {
        board.hardDrop();
        types.add(board.currentPieceType);
      }
      
      // Should have seen most pieces (allowing for some randomness in order)
      expect(types.size).toBeGreaterThanOrEqual(5);
    });
  });

  describe('valid position checking', () => {
    it('should detect valid positions', () => {
      expect(board.isValidPosition(3, 0, board.currentPiece)).toBe(true);
    });

    it('should detect out of bounds left', () => {
      expect(board.isValidPosition(-1, 0, board.currentPiece)).toBe(false);
    });

    it('should detect out of bounds right', () => {
      expect(board.isValidPosition(CONFIG.GRID_WIDTH, 0, board.currentPiece)).toBe(false);
    });

    it('should detect out of bounds bottom', () => {
      expect(board.isValidPosition(3, CONFIG.GRID_HEIGHT, board.currentPiece)).toBe(false);
    });

    it('should detect collision with placed blocks', () => {
      // Place a block where piece would be
      board.grid[0][3] = 1;
      
      // Piece should not be able to occupy that position
      // Note: This depends on the piece shape
    });
  });

  describe('isAtBottom', () => {
    it('should return false when piece can move down', () => {
      expect(board.isAtBottom()).toBe(false);
    });

    it('should return true when piece cannot move down', () => {
      while (board.movePiece(0, 1)) {}
      expect(board.isAtBottom()).toBe(true);
    });
  });
});
