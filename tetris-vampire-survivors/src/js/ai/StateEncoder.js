/**
 * StateEncoder - Converts game state to observation vector for AI
 */

import { CONFIG } from '../config.js';

export class StateEncoder {
  constructor() {
    this.stateSize = CONFIG.AI.STATE_SIZE;
  }

  /**
   * Encode complete game state to observation vector
   * @param {Object} gameState - Complete game state
   * @returns {Float32Array} Encoded observation vector
   */
  encode(gameState) {
    const parts = [];

    // 1. Grid state (200 values: 20 rows x 10 cols, normalized)
    parts.push(this.encodeGrid(gameState.grid));

    // 2. Current piece (12 values: one-hot type + position + rotation)
    parts.push(this.encodeCurrentPiece(gameState.currentPiece));

    // 3. Next piece (7 values: one-hot type)
    parts.push(this.encodeNextPiece(gameState.nextPiece));

    // 4. Nearest enemies (40 values: 10 enemies x 4 features)
    parts.push(this.encodeEnemies(gameState.enemies, gameState.gridCenter));

    // 5. Player state (5 values: health, xp, level normalized)
    parts.push(this.encodePlayerState(gameState.player));

    // 6. Game stats (3 values: score, wave, time normalized)
    parts.push(this.encodeGameStats(gameState));

    // Concatenate all parts
    const totalLength = parts.reduce((sum, p) => sum + p.length, 0);
    const observation = new Float32Array(totalLength);
    let offset = 0;

    for (const part of parts) {
      observation.set(part, offset);
      offset += part.length;
    }

    return observation;
  }

  /**
   * Encode grid state
   * @param {number[][]} grid - 20x10 grid
   * @returns {Float32Array} Flattened and normalized grid (200 values)
   */
  encodeGrid(grid) {
    const encoded = new Float32Array(CONFIG.GRID.HEIGHT * CONFIG.GRID.WIDTH);
    let idx = 0;

    for (let y = 0; y < CONFIG.GRID.HEIGHT; y++) {
      for (let x = 0; x < CONFIG.GRID.WIDTH; x++) {
        // Normalize: 0 = empty, 1-7 = piece types / 7
        encoded[idx++] = grid[y][x] / 7;
      }
    }

    return encoded;
  }

  /**
   * Encode current piece
   * @param {Object} piece - Current piece data
   * @returns {Float32Array} Encoded piece (12 values)
   */
  encodeCurrentPiece(piece) {
    const encoded = new Float32Array(12);

    if (!piece) {
      return encoded; // All zeros if no piece
    }

    // One-hot encode piece type (7 values)
    const typeIndex = this.getPieceTypeIndex(piece.type);
    if (typeIndex >= 0 && typeIndex < 7) {
      encoded[typeIndex] = 1;
    }

    // Position X (normalized by grid width)
    encoded[7] = piece.x / CONFIG.GRID.WIDTH;

    // Position Y (normalized by grid height)
    encoded[8] = piece.y / CONFIG.GRID.HEIGHT;

    // Rotation (normalized to 0-1)
    encoded[9] = piece.rotation / 3;

    // Piece width (normalized)
    encoded[10] = piece.shape[0].length / 4;

    // Piece height (normalized)
    encoded[11] = piece.shape.length / 4;

    return encoded;
  }

  /**
   * Encode next piece
   * @param {string} type - Next piece type
   * @returns {Float32Array} One-hot encoded type (7 values)
   */
  encodeNextPiece(type) {
    const encoded = new Float32Array(7);

    if (type) {
      const typeIndex = this.getPieceTypeIndex(type);
      if (typeIndex >= 0 && typeIndex < 7) {
        encoded[typeIndex] = 1;
      }
    }

    return encoded;
  }

  /**
   * Encode nearest enemies
   * @param {Array} enemies - Array of enemies
   * @param {Object} gridCenter - Grid center position
   * @returns {Float32Array} Encoded enemies (40 values: 10 enemies x 4 features)
   */
  encodeEnemies(enemies, gridCenter) {
    const maxEnemies = 10;
    const featuresPerEnemy = 4;
    const encoded = new Float32Array(maxEnemies * featuresPerEnemy);

    if (!enemies || enemies.length === 0) {
      return encoded;
    }

    // Sort by distance to grid center
    const sorted = enemies
      .map(e => {
        const dx = e.x - gridCenter.x;
        const dy = e.y - gridCenter.y;
        return { ...e, dist: Math.sqrt(dx * dx + dy * dy) };
      })
      .sort((a, b) => a.dist - b.dist)
      .slice(0, maxEnemies);

    // Encode each enemy
    for (let i = 0; i < sorted.length; i++) {
      const enemy = sorted[i];
      const baseIdx = i * featuresPerEnemy;

      // Relative X position (normalized)
      encoded[baseIdx] = (enemy.x - gridCenter.x) / 500;

      // Relative Y position (normalized)
      encoded[baseIdx + 1] = (enemy.y - gridCenter.y) / 500;

      // Health percentage
      encoded[baseIdx + 2] = enemy.health / enemy.maxHealth;

      // Enemy type encoding (basic=0.2, fast=0.4, tank=0.6, ranged=0.8, boss=1.0)
      encoded[baseIdx + 3] = this.getEnemyTypeValue(enemy.type);
    }

    return encoded;
  }

  /**
   * Encode player state
   * @param {Object} player - Player data
   * @returns {Float32Array} Encoded player state (5 values)
   */
  encodePlayerState(player) {
    const encoded = new Float32Array(5);

    if (!player) {
      return encoded;
    }

    // Health percentage
    encoded[0] = player.health / player.maxHealth;

    // XP progress to next level
    encoded[1] = player.xp / player.xpToNextLevel;

    // Current level (normalized by max level)
    encoded[2] = player.level / CONFIG.PLAYER.MAX_LEVEL;

    // Invulnerability flag (if exists)
    encoded[3] = player.invulnerable ? 1 : 0;

    // Upgrades count (normalized)
    encoded[4] = (player.upgrades?.length || 0) / 10;

    return encoded;
  }

  /**
   * Encode game stats
   * @param {Object} gameState - Game state
   * @returns {Float32Array} Encoded stats (3 values)
   */
  encodeGameStats(gameState) {
    const encoded = new Float32Array(3);

    // Score (log-normalized)
    encoded[0] = Math.log1p(gameState.score || 0) / 15;

    // Wave number (normalized)
    encoded[1] = Math.min((gameState.wave || 1) / 50, 1);

    // Time elapsed (normalized by 5 minutes)
    encoded[2] = Math.min((gameState.time || 0) / 300000, 1);

    return encoded;
  }

  /**
   * Get piece type index for one-hot encoding
   * @param {string} type - Piece type
   * @returns {number} Index (0-6)
   */
  getPieceTypeIndex(type) {
    const types = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];
    return types.indexOf(type);
  }

  /**
   * Get enemy type value for encoding
   * @param {string} type - Enemy type
   * @returns {number} Encoded value
   */
  getEnemyTypeValue(type) {
    const values = {
      basic: 0.2,
      fast: 0.4,
      tank: 0.6,
      ranged: 0.8,
      boss: 1.0
    };
    return values[type] || 0;
  }

  /**
   * Create minimal state for faster training
   * @param {Object} gameState - Game state
   * @returns {Float32Array} Reduced observation vector
   */
  encodeMinimal(gameState) {
    const parts = [];

    // Column heights (10 values)
    parts.push(this.encodeColumnHeights(gameState.columnHeights));

    // Holes count (1 value, normalized)
    parts.push(new Float32Array([Math.min(gameState.holes / 20, 1)]));

    // Bumpiness (1 value, normalized)
    parts.push(new Float32Array([Math.min(gameState.bumpiness / 50, 1)]));

    // Current piece type (7 values)
    parts.push(this.encodeNextPiece(gameState.currentPiece?.type));

    // Piece X position (1 value)
    parts.push(new Float32Array([(gameState.currentPiece?.x || 0) / CONFIG.GRID.WIDTH]));

    // Concatenate
    const totalLength = parts.reduce((sum, p) => sum + p.length, 0);
    const observation = new Float32Array(totalLength);
    let offset = 0;

    for (const part of parts) {
      observation.set(part, offset);
      offset += part.length;
    }

    return observation;
  }

  /**
   * Encode column heights
   * @param {number[]} heights - Column heights
   * @returns {Float32Array} Normalized heights
   */
  encodeColumnHeights(heights) {
    const encoded = new Float32Array(heights.length);
    for (let i = 0; i < heights.length; i++) {
      encoded[i] = heights[i] / CONFIG.GRID.HEIGHT;
    }
    return encoded;
  }

  /**
   * Get observation size for minimal encoding
   * @returns {number} Size of minimal observation vector
   */
  getMinimalStateSize() {
    return 10 + 1 + 1 + 7 + 1; // 20 values
  }
}

// Singleton instance
export const stateEncoder = new StateEncoder();
