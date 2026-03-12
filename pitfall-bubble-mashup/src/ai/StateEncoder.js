import { AI_CONFIG, GAME_WIDTH, GAME_HEIGHT } from '../constants.js';

/**
 * StateEncoder - Converts game state to discretized state for Q-Learning
 * Handles state space reduction through binning and aggregation
 */
export class StateEncoder {
  constructor() {
    this.bins = AI_CONFIG.STATE_BINS;
  }

  /**
   * Encode the full game state into a discrete state key for Q-Table lookup
   * @param {Object} gameState - Raw game state from PlayScene
   * @returns {string} - Discrete state key
   */
  encode(gameState) {
    const encoded = {
      // Player position (normalized and binned)
      px: this.binValue(gameState.playerX / GAME_WIDTH, this.bins.POSITION_X),
      py: this.binValue(gameState.playerY / GAME_HEIGHT, this.bins.POSITION_Y),
      
      // Player velocity (normalized and binned)
      vx: this.binVelocity(gameState.playerVelX, 300, this.bins.VELOCITY_X),
      vy: this.binVelocity(gameState.playerVelY, 500, this.bins.VELOCITY_Y),
      
      // Nearest enemy (discretized distance and direction)
      ed: this.binDistance(gameState.nearestEnemyDist, this.bins.ENEMY_DISTANCE),
      eDir: this.getDirection(gameState.playerX, gameState.playerY, 
                              gameState.nearestEnemyX, gameState.nearestEnemyY),
      
      // Nearest item
      id: this.binDistance(gameState.nearestItemDist, this.bins.ITEM_DISTANCE),
      
      // Boolean states
      gnd: gameState.onGround ? 1 : 0,
      vin: gameState.onVine ? 1 : 0,
      bub: gameState.bubbleReady ? 1 : 0,
      
      // Danger states
      haz: gameState.nearHazard ? 1 : 0
    };

    return this.stateToKey(encoded);
  }

  /**
   * Create a simplified state for faster learning
   * Focuses on most important features
   */
  encodeSimple(gameState) {
    const simple = {
      // Relative position zones (3x3 grid)
      zone: this.getPositionZone(gameState.playerX, gameState.playerY),
      
      // Enemy threat level (0-3)
      threat: this.getThreatLevel(gameState.nearestEnemyDist, gameState.nearestEnemyX, gameState.playerX),
      
      // Item opportunity (0-2)
      opportunity: this.getOpportunityLevel(gameState.nearestItemDist),
      
      // Movement state
      moving: Math.abs(gameState.playerVelX) > 10 ? 1 : 0,
      jumping: gameState.playerVelY < -50 ? 1 : 0,
      falling: gameState.playerVelY > 50 ? 1 : 0,
      
      // Special states
      onGround: gameState.onGround ? 1 : 0,
      canBubble: gameState.bubbleReady ? 1 : 0
    };

    return this.simpleStateToKey(simple);
  }

  /**
   * Get all possible actions
   */
  getActions() {
    return ['idle', 'move_left', 'move_right', 'jump', 'bubble', 'climb_up', 'climb_down'];
  }

  /**
   * Create initial Q-Table with all state-action pairs
   */
  initializeQTable() {
    const qTable = new Map();
    // We'll populate lazily as states are encountered
    return qTable;
  }

  // Helper methods

  binValue(value, numBins) {
    const clamped = Math.max(0, Math.min(1, value));
    return Math.floor(clamped * (numBins - 1));
  }

  binVelocity(velocity, maxVel, numBins) {
    const normalized = (velocity + maxVel) / (2 * maxVel);
    return this.binValue(normalized, numBins);
  }

  binDistance(distance, numBins) {
    if (distance === Infinity || distance > 500) return numBins - 1;
    const normalized = distance / 500;
    return this.binValue(normalized, numBins);
  }

  getDirection(fromX, fromY, toX, toY) {
    if (toX === undefined || toY === undefined) return 0; // No enemy
    const dx = toX - fromX;
    const dy = toY - fromY;
    
    if (Math.abs(dx) > Math.abs(dy)) {
      return dx > 0 ? 1 : 2; // right : left
    } else {
      return dy > 0 ? 3 : 4; // below : above
    }
  }

  getPositionZone(x, y) {
    const col = Math.min(2, Math.floor(x / (GAME_WIDTH / 3)));
    const row = Math.min(2, Math.floor(y / (GAME_HEIGHT / 3)));
    return row * 3 + col;
  }

  getThreatLevel(distance, enemyX, playerX) {
    if (distance === Infinity || distance > 300) return 0;
    if (distance < 100) return 3; // Very close
    if (distance < 200) return 2; // Close
    if (distance < 300) return 1; // Approaching
    return 0;
  }

  getOpportunityLevel(distance) {
    if (distance === Infinity || distance > 300) return 0;
    if (distance < 100) return 2; // Very close
    if (distance < 200) return 1; // Reachable
    return 0;
  }

  stateToKey(state) {
    return `${state.px},${state.py},${state.vx},${state.vy},${state.ed},${state.eDir},${state.id},${state.gnd},${state.vin},${state.bub},${state.haz}`;
  }

  simpleStateToKey(state) {
    return `${state.zone},${state.threat},${state.opportunity},${state.moving},${state.jumping},${state.falling},${state.onGround},${state.canBubble}`;
  }

  /**
   * Decode a state key back to readable format (for debugging)
   */
  decodeStateKey(key) {
    const parts = key.split(',');
    return {
      posX: parseInt(parts[0]),
      posY: parseInt(parts[1]),
      velX: parseInt(parts[2]),
      velY: parseInt(parts[3]),
      enemyDist: parseInt(parts[4]),
      enemyDir: parseInt(parts[5]),
      itemDist: parseInt(parts[6]),
      onGround: parseInt(parts[7]) === 1,
      onVine: parseInt(parts[8]) === 1,
      bubbleReady: parseInt(parts[9]) === 1,
      nearHazard: parseInt(parts[10]) === 1
    };
  }
}

export default StateEncoder;