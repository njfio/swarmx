import { GameConfig } from '../game/config';

export class StateEncoder {
  constructor() {
    this.stateSize = GameConfig.ai.stateSize;
    
    // Cache for normalization to avoid repeated calculations
    this.normalizationCache = new Map();
    this.cacheHitCount = 0;
    this.cacheMissCount = 0;
  }

  /**
   * Optimized normalization with caching
   * @param {number} value - Value to normalize
   * @param {number} min - Minimum range
   * @param {number} max - Maximum range
   * @returns {number} Normalized value
   */
  normalize(value, min, max) {
    // Create cache key
    const key = `${Math.round(value)}_${min}_${max}`;
    
    // Check cache
    if (this.normalizationCache.has(key)) {
      this.cacheHitCount++;
      return this.normalizationCache.get(key);
    }
    
    this.cacheMissCount++;
    
    // Calculate normalized value
    const normalized = ((value - min) / (max - min)) * 2 - 1;
    
    // Cache result (limit cache size)
    if (this.normalizationCache.size < 1000) {
      this.normalizationCache.set(key, normalized);
    } else if (this.normalizationCache.size >= 1000) {
      // Clear old entries when cache is full
      const firstKey = this.normalizationCache.keys().next().value;
      this.normalizationCache.delete(firstKey);
      this.normalizationCache.set(key, normalized);
    }
    
    return normalized;
  }

  /**
   * Clear normalization cache to prevent memory leaks
   */
  clearCache() {
    this.normalizationCache.clear();
  }

  /**
   * Get cache performance statistics
   * @returns {Object} Cache statistics
   */
  getCacheStats() {
    const total = this.cacheHitCount + this.cacheMissCount;
    return {
      size: this.normalizationCache.size,
      hitRate: total > 0 ? this.cacheHitCount / total : 0,
      hits: this.cacheHitCount,
      misses: this.cacheMissCount
    };
  }

  encode(gameScene) {
    const gameState = gameScene.getGameState();
    const state = new Float32Array(this.stateSize);
    
    let index = 0;
    
    // Player state (7 values)
    state[index++] = this.normalize(gameState.player.x, 0, GameConfig.width);
    state[index++] = this.normalize(gameState.player.y, 0, GameConfig.height);
    state[index++] = this.normalize(gameState.player.hp, 0, GameConfig.player.maxHP);
    state[index++] = this.normalize(gameState.player.energy, 0, GameConfig.player.maxEnergy);
    state[index++] = this.normalize(gameState.player.velocity.x, -500, 500);
    state[index++] = this.normalize(gameState.player.velocity.y, -500, 500);
    state[index++] = gameState.player.grounded ? 1 : 0;
    
    // Nearest enemy info (5 values)
    const nearestEnemy = this.findNearestEnemy(gameState);
    if (nearestEnemy) {
      const dx = nearestEnemy.x - gameState.player.x;
      const dy = nearestEnemy.y - gameState.player.y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      
      state[index++] = this.normalize(dx, -1000, 1000);
      state[index++] = this.normalize(dy, -600, 600);
      state[index++] = this.normalize(distance, 0, 1000);
      state[index++] = this.normalize(nearestEnemy.hp, 0, 100);
      state[index++] = this.enemyTypeToNumber(nearestEnemy.type);
    } else {
      // No enemy nearby
      state[index++] = 0;
      state[index++] = 0;
      state[index++] = 1; // Far away
      state[index++] = 0;
      state[index++] = 0;
    }
    
    // Nearest item info (3 values)
    const nearestItem = this.findNearestItem(gameState);
    if (nearestItem) {
      const dx = nearestItem.x - gameState.player.x;
      const dy = nearestItem.y - gameState.player.y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      
      state[index++] = this.normalize(dx, -1000, 1000);
      state[index++] = this.normalize(dy, -600, 600);
      state[index++] = this.normalize(distance, 0, 1000);
    } else {
      state[index++] = 0;
      state[index++] = 0;
      state[index++] = 1;
    }
    
    // Exit info (2 values)
    const exitDx = gameState.level.exitPosition.x - gameState.player.x;
    const exitDy = gameState.level.exitPosition.y - gameState.player.y;
    state[index++] = this.normalize(exitDx, -2000, 2000);
    state[index++] = this.normalize(exitDy, -600, 600);
    
    // Game state (2 values)
    state[index++] = this.normalize(gameState.currentLevel, 1, 50);
    state[index++] = this.normalize(gameState.score, 0, 10000);
    
    // Fill remaining with zeros if needed
    while (index < this.stateSize) {
      state[index++] = 0;
    }
    
    return state;
  }

  normalize(value, min, max) {
    // Normalize to range [-1, 1]
    return ((value - min) / (max - min)) * 2 - 1;
  }

  findNearestEnemy(gameState) {
    if (!gameState.enemies || gameState.enemies.length === 0) {
      return null;
    }
    
    let nearest = null;
    let minDistance = Infinity;
    
    gameState.enemies.forEach(enemy => {
      const dx = enemy.x - gameState.player.x;
      const dy = enemy.y - gameState.player.y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      
      if (distance < minDistance) {
        minDistance = distance;
        nearest = enemy;
      }
    });
    
    return nearest;
  }

  findNearestItem(gameState) {
    if (!gameState.items || gameState.items.length === 0) {
      return null;
    }
    
    let nearest = null;
    let minDistance = Infinity;
    
    gameState.items.forEach(item => {
      const dx = item.x - gameState.player.x;
      const dy = item.y - gameState.player.y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      
      if (distance < minDistance) {
        minDistance = distance;
        nearest = item;
      }
    });
    
    return nearest;
  }

  enemyTypeToNumber(type) {
    switch (type) {
      case 'melee': return 0.33;
      case 'ranged': return 0.66;
      case 'flying': return 1.0;
      case 'boss': return 1.0;
      default: return 0;
    }
  }

  // Get state dimensions for debugging
  getStateDimensions() {
    return {
      player: 7,
      nearestEnemy: 5,
      nearestItem: 3,
      exit: 2,
      gameState: 2,
      padding: this.stateSize - 19
    };
  }
}
