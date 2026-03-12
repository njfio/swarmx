/**
 * TetrisBoard
 * Manages the tetris grid, piece spawning, movement, and line clearing
 */

import { CONFIG } from '../config.js';

export class TetrisBoard {
  constructor(scene) {
    this.scene = scene;
    
    // Grid state (0 = empty, 1-7 = piece types)
    this.grid = [];
    this.gridColors = [];
    
    // Current piece state
    this.currentPiece = null;
    this.currentPieceType = null;
    this.currentRotation = 0;
    this.currentX = 0;
    this.currentY = 0;
    this.currentColor = 0;
    
    // Next and hold pieces
    this.nextPieceType = null;
    this.holdPieceType = null;
    this.canHold = true;
    
    // 7-bag randomizer
    this.bag = [];
    
    // Piece lock delay
    this.lockDelayTimer = 0;
    this.isLocking = false;
    this.lockMovesRemaining = 15; // Max moves while locking
    
    // Game over flag
    this.gameOver = false;
    
    // Ghost piece position
    this.ghostY = 0;
  }
  
  reset() {
    // Initialize empty grid
    this.grid = [];
    this.gridColors = [];
    for (let y = 0; y < CONFIG.GRID_HEIGHT; y++) {
      this.grid[y] = [];
      this.gridColors[y] = [];
      for (let x = 0; x < CONFIG.GRID_WIDTH; x++) {
        this.grid[y][x] = 0;
        this.gridColors[y][x] = 0;
      }
    }
    
    // Reset piece state
    this.currentPiece = null;
    this.holdPieceType = null;
    this.canHold = true;
    this.gameOver = false;
    this.isLocking = false;
    this.lockDelayTimer = 0;
    
    // Fill bag and spawn first pieces
    this.fillBag();
    this.nextPieceType = this.getNextFromBag();
    this.spawnPiece();
  }
  
  fillBag() {
    // 7-bag randomizer: ensures all 7 pieces appear before any repeats
    this.bag = Object.keys(CONFIG.PIECES);
    
    // Fisher-Yates shuffle
    for (let i = this.bag.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
    }
  }
  
  getNextFromBag() {
    if (this.bag.length === 0) {
      this.fillBag();
    }
    return this.bag.pop();
  }
  
  spawnPiece() {
    if (this.nextPieceType === null) {
      this.nextPieceType = this.getNextFromBag();
    }
    
    this.currentPieceType = this.nextPieceType;
    this.nextPieceType = this.getNextFromBag();
    
    const pieceConfig = CONFIG.PIECES[this.currentPieceType];
    this.currentPiece = pieceConfig.shape;
    this.currentColor = pieceConfig.color;
    this.currentRotation = 0;
    
    // Center piece horizontally
    this.currentX = Math.floor((CONFIG.GRID_WIDTH - this.currentPiece[0].length) / 2);
    this.currentY = 0;
    
    // Check if spawn position is valid
    if (!this.isValidPosition(this.currentX, this.currentY, this.currentPiece)) {
      this.gameOver = true;
      return;
    }
    
    // Calculate ghost piece position
    this.updateGhostPosition();
    
    // Reset lock delay
    this.isLocking = false;
    this.lockDelayTimer = 0;
    this.canHold = true;
  }
  
  update(delta) {
    if (this.gameOver || !this.currentPiece) return;
    
    // Auto-drop (handled by scene based on game speed)
    const dropInterval = 1000 / this.scene.gameSpeed;
    
    // Check if piece is at bottom
    if (this.isAtBottom()) {
      if (!this.isLocking) {
        this.isLocking = true;
        this.lockDelayTimer = 0;
      }
      
      this.lockDelayTimer += delta;
      
      if (this.lockDelayTimer >= CONFIG.LOCK_DELAY_MS) {
        this.lockPiece();
      }
    } else {
      this.isLocking = false;
      this.lockDelayTimer = 0;
    }
  }
  
  movePiece(dx, dy) {
    if (this.gameOver || !this.currentPiece) return false;
    
    const newX = this.currentX + dx;
    const newY = this.currentY + dy;
    
    if (this.isValidPosition(newX, newY, this.currentPiece)) {
      this.currentX = newX;
      this.currentY = newY;
      
      // Reset lock delay on horizontal movement
      if (dx !== 0 && this.isLocking) {
        if (this.lockMovesRemaining > 0) {
          this.lockDelayTimer = 0;
          this.lockMovesRemaining--;
        }
      }
      
      // Update ghost position
      this.updateGhostPosition();
      
      return true;
    }
    
    return false;
  }
  
  rotatePiece(direction) {
    if (this.gameOver || !this.currentPiece) return false;
    
    const rotated = this.getRotatedPiece(this.currentPiece, direction);
    
    // Try basic rotation
    if (this.isValidPosition(this.currentX, this.currentY, rotated)) {
      this.currentPiece = rotated;
      this.currentRotation = (this.currentRotation + direction + 4) % 4;
      this.updateGhostPosition();
      
      // Reset lock delay on rotation
      if (this.isLocking && this.lockMovesRemaining > 0) {
        this.lockDelayTimer = 0;
        this.lockMovesRemaining--;
      }
      
      return true;
    }
    
    // Wall kick attempts
    const kicks = this.getWallKicks(this.currentPieceType, this.currentRotation, direction);
    for (const kick of kicks) {
      if (this.isValidPosition(this.currentX + kick.x, this.currentY + kick.y, rotated)) {
        this.currentX += kick.x;
        this.currentY += kick.y;
        this.currentPiece = rotated;
        this.currentRotation = (this.currentRotation + direction + 4) % 4;
        this.updateGhostPosition();
        
        if (this.isLocking && this.lockMovesRemaining > 0) {
          this.lockDelayTimer = 0;
          this.lockMovesRemaining--;
        }
        
        return true;
      }
    }
    
    return false;
  }
  
  getRotatedPiece(piece, direction) {
    const rows = piece.length;
    const cols = piece[0].length;
    const rotated = [];
    
    if (direction === 1) {
      // Clockwise
      for (let x = 0; x < cols; x++) {
        rotated[x] = [];
        for (let y = rows - 1; y >= 0; y--) {
          rotated[x][rows - 1 - y] = piece[y][x];
        }
      }
    } else {
      // Counter-clockwise
      for (let x = cols - 1; x >= 0; x--) {
        rotated[cols - 1 - x] = [];
        for (let y = 0; y < rows; y++) {
          rotated[cols - 1 - x][y] = piece[y][x];
        }
      }
    }
    
    return rotated;
  }
  
  getWallKicks(pieceType, currentRotation, direction) {
    // Simplified SRS wall kicks
    const kicks = [];
    
    if (pieceType === 'I') {
      // I-piece has special wall kicks
      kicks.push({ x: -1, y: 0 });
      kicks.push({ x: 1, y: 0 });
      kicks.push({ x: 0, y: -1 });
      kicks.push({ x: -2, y: 0 });
      kicks.push({ x: 2, y: 0 });
    } else {
      // Standard wall kicks for other pieces
      kicks.push({ x: -1, y: 0 });
      kicks.push({ x: 1, y: 0 });
      kicks.push({ x: 0, y: -1 });
      kicks.push({ x: -1, y: -1 });
      kicks.push({ x: 1, y: -1 });
    }
    
    return kicks;
  }
  
  softDrop() {
    if (this.movePiece(0, 1)) {
      this.scene.addScore(CONFIG.SCORE_SOFT_DROP);
      return true;
    }
    return false;
  }
  
  hardDrop() {
    if (this.gameOver || !this.currentPiece) return;
    
    let dropDistance = 0;
    while (this.movePiece(0, 1)) {
      dropDistance++;
    }
    
    this.scene.addScore(dropDistance * CONFIG.SCORE_HARD_DROP);
    this.lockPiece();
  }
  
  holdPiece() {
    if (!this.canHold || this.gameOver) return;
    
    const currentType = this.currentPieceType;
    
    if (this.holdPieceType === null) {
      // First hold
      this.holdPieceType = currentType;
      this.spawnPiece();
    } else {
      // Swap
      this.holdPieceType = currentType;
      this.currentPieceType = this.holdPieceType;
      
      const pieceConfig = CONFIG.PIECES[this.currentPieceType];
      this.currentPiece = pieceConfig.shape;
      this.currentColor = pieceConfig.color;
      this.currentRotation = 0;
      this.currentX = Math.floor((CONFIG.GRID_WIDTH - this.currentPiece[0].length) / 2);
      this.currentY = 0;
    }
    
    this.canHold = false;
    this.updateGhostPosition();
  }
  
  isValidPosition(x, y, piece) {
    for (let py = 0; py < piece.length; py++) {
      for (let px = 0; px < piece[py].length; px++) {
        if (piece[py][px]) {
          const gridX = x + px;
          const gridY = y + py;
          
          // Check boundaries
          if (gridX < 0 || gridX >= CONFIG.GRID_WIDTH || 
              gridY >= CONFIG.GRID_HEIGHT) {
            return false;
          }
          
          // Check collision with placed blocks (ignore above grid)
          if (gridY >= 0 && this.grid[gridY][gridX]) {
            return false;
          }
        }
      }
    }
    
    return true;
  }
  
  isAtBottom() {
    return !this.isValidPosition(this.currentX, this.currentY + 1, this.currentPiece);
  }
  
  updateGhostPosition() {
    this.ghostY = this.currentY;
    
    while (this.isValidPosition(this.currentX, this.ghostY + 1, this.currentPiece)) {
      this.ghostY++;
    }
  }
  
  lockPiece() {
    if (!this.currentPiece) return;
    
    // Place piece on grid
    const pieceTypeIndex = Object.keys(CONFIG.PIECES).indexOf(this.currentPieceType) + 1;
    
    for (let py = 0; py < this.currentPiece.length; py++) {
      for (let px = 0; px < this.currentPiece[py].length; px++) {
        if (this.currentPiece[py][px]) {
          const gridX = this.currentX + px;
          const gridY = this.currentY + py;
          
          if (gridY >= 0 && gridY < CONFIG.GRID_HEIGHT && 
              gridX >= 0 && gridX < CONFIG.GRID_WIDTH) {
            this.grid[gridY][gridX] = pieceTypeIndex;
            this.gridColors[gridY][gridX] = this.currentColor;
          }
        }
      }
    }
    
    // Check for line clears
    const clearedLines = this.checkLineClears();
    
    if (clearedLines > 0) {
      this.scene.onLineClear(clearedLines);
    }
    
    // Spawn next piece
    this.spawnPiece();
  }
  
  checkLineClears() {
    let linesCleared = 0;
    
    for (let y = CONFIG.GRID_HEIGHT - 1; y >= 0; y--) {
      let complete = true;
      
      for (let x = 0; x < CONFIG.GRID_WIDTH; x++) {
        if (!this.grid[y][x]) {
          complete = false;
          break;
        }
      }
      
      if (complete) {
        // Remove line and shift everything down
        this.grid.splice(y, 1);
        this.gridColors.splice(y, 1);
        this.grid.unshift(new Array(CONFIG.GRID_WIDTH).fill(0));
        this.gridColors.unshift(new Array(CONFIG.GRID_WIDTH).fill(0));
        
        linesCleared++;
        y++; // Check same row again
      }
    }
    
    return linesCleared;
  }
  
  getGrid() {
    return this.grid;
  }
  
  getCurrentPiece() {
    return {
      type: this.currentPieceType,
      shape: this.currentPiece,
      x: this.currentX,
      y: this.currentY,
      rotation: this.currentRotation,
      color: this.currentColor,
      ghostY: this.ghostY
    };
  }
  
  getNextPiece() {
    return this.nextPieceType;
  }
  
  getHoldPiece() {
    return this.holdPieceType;
  }
  
  isGameOver() {
    return this.gameOver;
  }
  
  getColumnHeights() {
    const heights = new Array(CONFIG.GRID_WIDTH).fill(0);
    
    for (let x = 0; x < CONFIG.GRID_WIDTH; x++) {
      for (let y = 0; y < CONFIG.GRID_HEIGHT; y++) {
        if (this.grid[y][x]) {
          heights[x] = CONFIG.GRID_HEIGHT - y;
          break;
        }
      }
    }
    
    return heights;
  }
  
  getHoles() {
    let holes = 0;
    
    for (let x = 0; x < CONFIG.GRID_WIDTH; x++) {
      let foundBlock = false;
      for (let y = 0; y < CONFIG.GRID_HEIGHT; y++) {
        if (this.grid[y][x]) {
          foundBlock = true;
        } else if (foundBlock) {
          holes++;
        }
      }
    }
    
    return holes;
  }
  
  getBumpiness() {
    const heights = this.getColumnHeights();
    let bumpiness = 0;
    
    for (let i = 0; i < heights.length - 1; i++) {
      bumpiness += Math.abs(heights[i] - heights[i + 1]);
    }
    
    return bumpiness;
  }
  
  render(gridGraphics, pieceGraphics) {
    const offsetX = CONFIG.GRID_OFFSET_X;
    const offsetY = CONFIG.GRID_OFFSET_Y;
    const cellSize = CONFIG.CELL_SIZE;
    
    // Draw grid background
    gridGraphics.fillStyle(0x111122, 1);
    gridGraphics.fillRect(offsetX, offsetY, 
      CONFIG.GRID_WIDTH * cellSize, 
      CONFIG.GRID_HEIGHT * cellSize);
    
    // Draw grid lines
    gridGraphics.lineStyle(1, 0x222244, 0.5);
    for (let x = 0; x <= CONFIG.GRID_WIDTH; x++) {
      gridGraphics.lineBetween(
        offsetX + x * cellSize, offsetY,
        offsetX + x * cellSize, offsetY + CONFIG.GRID_HEIGHT * cellSize
      );
    }
    for (let y = 0; y <= CONFIG.GRID_HEIGHT; y++) {
      gridGraphics.lineBetween(
        offsetX, offsetY + y * cellSize,
        offsetX + CONFIG.GRID_WIDTH * cellSize, offsetY + y * cellSize
      );
    }
    
    // Draw placed blocks
    for (let y = 0; y < CONFIG.GRID_HEIGHT; y++) {
      for (let x = 0; x < CONFIG.GRID_WIDTH; x++) {
        if (this.grid[y][x]) {
          const color = this.gridColors[y][x];
          gridGraphics.fillStyle(color, 1);
          gridGraphics.fillRect(
            offsetX + x * cellSize + 1,
            offsetY + y * cellSize + 1,
            cellSize - 2,
            cellSize - 2
          );
          
          // Add highlight
          gridGraphics.fillStyle(0xffffff, 0.3);
          gridGraphics.fillRect(
            offsetX + x * cellSize + 1,
            offsetY + y * cellSize + 1,
            cellSize - 2,
            4
          );
        }
      }
    }
    
    // Draw ghost piece
    if (this.currentPiece && !this.gameOver) {
      pieceGraphics.fillStyle(this.currentColor, 0.3);
      for (let py = 0; py < this.currentPiece.length; py++) {
        for (let px = 0; px < this.currentPiece[py].length; px++) {
          if (this.currentPiece[py][px]) {
            pieceGraphics.fillRect(
              offsetX + (this.currentX + px) * cellSize + 1,
              offsetY + (this.ghostY + py) * cellSize + 1,
              cellSize - 2,
              cellSize - 2
            );
          }
        }
      }
    }
    
    // Draw current piece
    if (this.currentPiece && !this.gameOver) {
      pieceGraphics.fillStyle(this.currentColor, 1);
      for (let py = 0; py < this.currentPiece.length; py++) {
        for (let px = 0; px < this.currentPiece[py].length; px++) {
          if (this.currentPiece[py][px]) {
            pieceGraphics.fillRect(
              offsetX + (this.currentX + px) * cellSize + 1,
              offsetY + (this.currentY + py) * cellSize + 1,
              cellSize - 2,
              cellSize - 2
            );
            
            // Add highlight
            pieceGraphics.fillStyle(0xffffff, 0.4);
            pieceGraphics.fillRect(
              offsetX + (this.currentX + px) * cellSize + 1,
              offsetY + (this.currentY + py) * cellSize + 1,
              cellSize - 2,
              4
            );
            pieceGraphics.fillStyle(this.currentColor, 1);
          }
        }
      }
    }
    
    // Draw border
    gridGraphics.lineStyle(3, 0xe94560, 1);
    gridGraphics.strokeRect(offsetX, offsetY, 
      CONFIG.GRID_WIDTH * cellSize, 
      CONFIG.GRID_HEIGHT * cellSize);
    
    // Draw next piece preview
    this.drawPreview(gridGraphics, offsetX + CONFIG.GRID_WIDTH * cellSize + 20, offsetY, this.nextPieceType, 'NEXT');
    
    // Draw hold piece preview
    this.drawPreview(gridGraphics, offsetX - 100, offsetY, this.holdPieceType, 'HOLD');
  }
  
  drawPreview(graphics, x, y, pieceType, label) {
    if (!pieceType) return;
    
    const pieceConfig = CONFIG.PIECES[pieceType];
    const previewCellSize = 20;
    
    // Draw label
    // Note: We'd need text rendering here, simplified for now
    
    // Draw background
    graphics.fillStyle(0x111122, 1);
    graphics.fillRect(x, y, 80, 80);
    
    // Draw border
    graphics.lineStyle(2, 0xe94560, 1);
    graphics.strokeRect(x, y, 80, 80);
    
    // Draw piece
    graphics.fillStyle(pieceConfig.color, 1);
    const shape = pieceConfig.shape;
    const pieceWidth = shape[0].length * previewCellSize;
    const pieceHeight = shape.length * previewCellSize;
    const offsetX = x + (80 - pieceWidth) / 2;
    const offsetY = y + (80 - pieceHeight) / 2;
    
    for (let py = 0; py < shape.length; py++) {
      for (let px = 0; px < shape[py].length; px++) {
        if (shape[py][px]) {
          graphics.fillRect(
            offsetX + px * previewCellSize + 1,
            offsetY + py * previewCellSize + 1,
            previewCellSize - 2,
            previewCellSize - 2
          );
        }
      }
    }
  }
}
