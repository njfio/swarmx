import { describe, it, expect, beforeEach } from 'vitest';
import { StateEncoder } from '../../src/ai/StateEncoder.js';
import { AI_CONFIG, GAME_WIDTH, GAME_HEIGHT } from '../../src/constants.js';

describe('StateEncoder', () => {
  let encoder;

  beforeEach(() => {
    encoder = new StateEncoder();
  });

  describe('Constructor', () => {
    it('should initialize with default bin configuration', () => {
      expect(encoder.bins).toBe(AI_CONFIG.STATE_BINS);
    });

    it('should have POSITION_X bins', () => {
      expect(encoder.bins.POSITION_X).toBe(10);
    });

    it('should have POSITION_Y bins', () => {
      expect(encoder.bins.POSITION_Y).toBe(10);
    });
  });

  describe('Value Binning', () => {
    it('should bin value 0 to 0', () => {
      expect(encoder.binValue(0, 10)).toBe(0);
    });

    it('should bin value 1 to max bin', () => {
      expect(encoder.binValue(1, 10)).toBe(9);
    });

    it('should bin value 0.5 to middle bin', () => {
      expect(encoder.binValue(0.5, 10)).toBe(4);
    });

    it('should clamp negative values to 0', () => {
      expect(encoder.binValue(-0.5, 10)).toBe(0);
    });

    it('should clamp values above 1 to max', () => {
      expect(encoder.binValue(1.5, 10)).toBe(9);
    });

    it('should handle different bin counts', () => {
      expect(encoder.binValue(0.5, 5)).toBe(2);
      expect(encoder.binValue(0.5, 3)).toBe(1);
    });
  });

  describe('Velocity Binning', () => {
    it('should bin zero velocity to middle', () => {
      // velocity = 0, maxVel = 300
      // normalized = (0 + 300) / 600 = 0.5
      expect(encoder.binVelocity(0, 300, 5)).toBe(2);
    });

    it('should bin max positive velocity to max', () => {
      expect(encoder.binVelocity(300, 300, 5)).toBe(4);
    });

    it('should bin max negative velocity to 0', () => {
      expect(encoder.binVelocity(-300, 300, 5)).toBe(0);
    });
  });

  describe('Distance Binning', () => {
    it('should bin zero distance to 0', () => {
      expect(encoder.binDistance(0, 6)).toBe(0);
    });

    it('should bin infinity to max bin', () => {
      expect(encoder.binDistance(Infinity, 6)).toBe(5);
    });

    it('should bin large distance to max bin', () => {
      expect(encoder.binDistance(600, 6)).toBe(5);
    });

    it('should bin small distance correctly', () => {
      // distance = 100, normalized = 100/500 = 0.2
      expect(encoder.binDistance(100, 6)).toBe(1);
    });
  });

  describe('Direction Calculation', () => {
    it('should return 0 when no enemy position provided', () => {
      expect(encoder.getDirection(100, 100, undefined, undefined)).toBe(0);
    });

    it('should detect right direction', () => {
      // Enemy is to the right
      expect(encoder.getDirection(100, 100, 200, 100)).toBe(1);
    });

    it('should detect left direction', () => {
      // Enemy is to the left
      expect(encoder.getDirection(200, 100, 100, 100)).toBe(2);
    });

    it('should detect below direction', () => {
      // Enemy is below (larger dy than dx)
      expect(encoder.getDirection(100, 100, 110, 200)).toBe(3);
    });

    it('should detect above direction', () => {
      // Enemy is above
      expect(encoder.getDirection(100, 200, 110, 100)).toBe(4);
    });

    it('should detect below when dx equals dy', () => {
      // Equal distance - implementation uses > so vertical wins
      expect(encoder.getDirection(100, 100, 200, 200)).toBe(3); // Below (vertical wins when equal)
    });
  });

  describe('Position Zone', () => {
    it('should return zone 0 for top-left', () => {
      expect(encoder.getPositionZone(0, 0)).toBe(0);
    });

    it('should return zone 8 for bottom-right', () => {
      expect(encoder.getPositionZone(GAME_WIDTH - 1, GAME_HEIGHT - 1)).toBe(8);
    });

    it('should return zone 4 for center', () => {
      expect(encoder.getPositionZone(GAME_WIDTH / 2, GAME_HEIGHT / 2)).toBe(4);
    });

    it('should handle all 9 zones', () => {
      const zones = new Set();
      const thirdW = GAME_WIDTH / 3;
      const thirdH = GAME_HEIGHT / 3;

      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 3; col++) {
          const x = col * thirdW + thirdW / 2;
          const y = row * thirdH + thirdH / 2;
          zones.add(encoder.getPositionZone(x, y));
        }
      }

      expect(zones.size).toBe(9);
    });
  });

  describe('Threat Level', () => {
    it('should return 0 for no enemy', () => {
      expect(encoder.getThreatLevel(Infinity, 100, 100)).toBe(0);
    });

    it('should return 3 for very close enemy', () => {
      expect(encoder.getThreatLevel(50, 150, 100)).toBe(3);
    });

    it('should return 2 for close enemy', () => {
      expect(encoder.getThreatLevel(150, 250, 100)).toBe(2);
    });

    it('should return 1 for approaching enemy', () => {
      expect(encoder.getThreatLevel(250, 350, 100)).toBe(1);
    });

    it('should return 0 for distant enemy', () => {
      expect(encoder.getThreatLevel(350, 450, 100)).toBe(0);
    });
  });

  describe('Opportunity Level', () => {
    it('should return 0 for no item', () => {
      expect(encoder.getOpportunityLevel(Infinity)).toBe(0);
    });

    it('should return 2 for very close item', () => {
      expect(encoder.getOpportunityLevel(50)).toBe(2);
    });

    it('should return 1 for reachable item', () => {
      expect(encoder.getOpportunityLevel(150)).toBe(1);
    });

    it('should return 0 for distant item', () => {
      expect(encoder.getOpportunityLevel(300)).toBe(0);
    });
  });

  describe('Full State Encoding', () => {
    const createGameState = (overrides = {}) => ({
      playerX: 400,
      playerY: 300,
      playerVelX: 0,
      playerVelY: 0,
      nearestEnemyDist: 200,
      nearestEnemyX: 500,
      nearestEnemyY: 300,
      nearestItemDist: 150,
      onGround: true,
      onVine: false,
      bubbleReady: true,
      nearHazard: false,
      score: 100,
      lives: 3,
      ...overrides
    });

    it('should return a string key', () => {
      const gameState = createGameState();
      const encoded = encoder.encode(gameState);
      expect(typeof encoded).toBe('string');
    });

    it('should produce consistent encoding for same state', () => {
      const gameState = createGameState();
      const encoded1 = encoder.encode(gameState);
      const encoded2 = encoder.encode(gameState);
      expect(encoded1).toBe(encoded2);
    });

    it('should produce different encoding for different positions', () => {
      const state1 = createGameState({ playerX: 100 });
      const state2 = createGameState({ playerX: 700 });
      expect(encoder.encode(state1)).not.toBe(encoder.encode(state2));
    });

    it('should produce different encoding for different enemy distances', () => {
      const state1 = createGameState({ nearestEnemyDist: 50 });
      const state2 = createGameState({ nearestEnemyDist: 400 });
      expect(encoder.encode(state1)).not.toBe(encoder.encode(state2));
    });

    it('should produce different encoding for ground state', () => {
      const state1 = createGameState({ onGround: true });
      const state2 = createGameState({ onGround: false });
      expect(encoder.encode(state1)).not.toBe(encoder.encode(state2));
    });

    it('should encode with correct format (comma-separated values)', () => {
      const gameState = createGameState();
      const encoded = encoder.encode(gameState);
      const parts = encoded.split(',');
      expect(parts.length).toBe(11);
    });
  });

  describe('Simple State Encoding', () => {
    const createGameState = (overrides = {}) => ({
      playerX: 400,
      playerY: 300,
      playerVelX: 0,
      playerVelY: 0,
      nearestEnemyDist: 200,
      nearestEnemyX: 500,
      nearestEnemyY: 300,
      nearestItemDist: 150,
      onGround: true,
      onVine: false,
      bubbleReady: true,
      nearHazard: false,
      ...overrides
    });

    it('should return a string key', () => {
      const gameState = createGameState();
      const encoded = encoder.encodeSimple(gameState);
      expect(typeof encoded).toBe('string');
    });

    it('should have 8 comma-separated values', () => {
      const gameState = createGameState();
      const encoded = encoder.encodeSimple(gameState);
      expect(encoded.split(',').length).toBe(8);
    });

    it('should encode movement state correctly', () => {
      const movingState = createGameState({ playerVelX: 100 });
      const idleState = createGameState({ playerVelX: 0 });

      expect(encoder.encodeSimple(movingState)).not.toBe(encoder.encodeSimple(idleState));
    });

    it('should encode jumping state', () => {
      const jumpingState = createGameState({ playerVelY: -100 });
      const idleState = createGameState({ playerVelY: 0 });

      expect(encoder.encodeSimple(jumpingState)).not.toBe(encoder.encodeSimple(idleState));
    });

    it('should encode falling state', () => {
      const fallingState = createGameState({ playerVelY: 100 });
      const idleState = createGameState({ playerVelY: 0 });

      expect(encoder.encodeSimple(fallingState)).not.toBe(encoder.encodeSimple(idleState));
    });
  });

  describe('Actions', () => {
    it('should return all valid actions', () => {
      const actions = encoder.getActions();
      expect(actions).toContain('idle');
      expect(actions).toContain('move_left');
      expect(actions).toContain('move_right');
      expect(actions).toContain('jump');
      expect(actions).toContain('bubble');
      expect(actions).toContain('climb_up');
      expect(actions).toContain('climb_down');
      expect(actions.length).toBe(7);
    });
  });

  describe('State Decoding', () => {
    it('should decode state key back to readable format', () => {
      const key = '5,3,2,1,3,1,2,1,0,1,0';
      const decoded = encoder.decodeStateKey(key);

      expect(decoded.posX).toBe(5);
      expect(decoded.posY).toBe(3);
      expect(decoded.velX).toBe(2);
      expect(decoded.velY).toBe(1);
      expect(decoded.enemyDist).toBe(3);
      expect(decoded.enemyDir).toBe(1);
      expect(decoded.itemDist).toBe(2);
      expect(decoded.onGround).toBe(true);
      expect(decoded.onVine).toBe(false);
      expect(decoded.bubbleReady).toBe(true);
      expect(decoded.nearHazard).toBe(false);
    });

    it('should decode boolean states correctly', () => {
      const key = '0,0,0,0,0,0,0,0,1,0,1';
      const decoded = encoder.decodeStateKey(key);

      expect(decoded.onGround).toBe(false);
      expect(decoded.onVine).toBe(true);
      expect(decoded.bubbleReady).toBe(false);
      expect(decoded.nearHazard).toBe(true);
    });
  });

  describe('State Space Reduction', () => {
    it('should produce limited unique states for coarse grid', () => {
      const states = new Set();

      // Sample various positions
      for (let x = 0; x < GAME_WIDTH; x += 50) {
        for (let y = 0; y < GAME_HEIGHT; y += 50) {
          const state = encoder.encode({
            playerX: x,
            playerY: y,
            playerVelX: 0,
            playerVelY: 0,
            nearestEnemyDist: 200,
            nearestEnemyX: 400,
            nearestEnemyY: 300,
            nearestItemDist: 200,
            onGround: true,
            onVine: false,
            bubbleReady: true,
            nearHazard: false
          });
          states.add(state);
        }
      }

      // With 10x10 position bins, should have around 100 unique position states
      // (plus variations from other factors)
      expect(states.size).toBeLessThan(5000);
    });

    it('should produce even fewer states with simple encoding', () => {
      const states = new Set();

      for (let x = 0; x < GAME_WIDTH; x += 50) {
        for (let y = 0; y < GAME_HEIGHT; y += 50) {
          const state = encoder.encodeSimple({
            playerX: x,
            playerY: y,
            playerVelX: 0,
            playerVelY: 0,
            nearestEnemyDist: 200,
            nearestEnemyX: 400,
            nearestEnemyY: 300,
            nearestItemDist: 200,
            onGround: true,
            onVine: false,
            bubbleReady: true,
            nearHazard: false
          });
          states.add(state);
        }
      }

      // Simple encoding uses 3x3 zones = 9 position states
      expect(states.size).toBeLessThan(1000);
    });
  });

  describe('Edge Cases', () => {
    it('should handle player at boundaries', () => {
      const state1 = encoder.encode({
        playerX: 0,
        playerY: 0,
        playerVelX: 0,
        playerVelY: 0,
        nearestEnemyDist: Infinity,
        nearestEnemyX: undefined,
        nearestEnemyY: undefined,
        nearestItemDist: Infinity,
        onGround: true,
        onVine: false,
        bubbleReady: true,
        nearHazard: false
      });

      const state2 = encoder.encode({
        playerX: GAME_WIDTH,
        playerY: GAME_HEIGHT,
        playerVelX: 0,
        playerVelY: 0,
        nearestEnemyDist: Infinity,
        nearestEnemyX: undefined,
        nearestEnemyY: undefined,
        nearestItemDist: Infinity,
        onGround: true,
        onVine: false,
        bubbleReady: true,
        nearHazard: false
      });

      expect(state1).not.toBe(state2);
    });

    it('should handle extreme velocities', () => {
      const state = encoder.encode({
        playerX: 400,
        playerY: 300,
        playerVelX: 1000,
        playerVelY: -1000,
        nearestEnemyDist: Infinity,
        nearestEnemyX: undefined,
        nearestEnemyY: undefined,
        nearestItemDist: Infinity,
        onGround: false,
        onVine: false,
        bubbleReady: false,
        nearHazard: false
      });

      expect(typeof state).toBe('string');
    });

    it('should handle all states being false/off', () => {
      const state = encoder.encode({
        playerX: 400,
        playerY: 300,
        playerVelX: 0,
        playerVelY: 0,
        nearestEnemyDist: Infinity,
        nearestEnemyX: undefined,
        nearestEnemyY: undefined,
        nearestItemDist: Infinity,
        onGround: false,
        onVine: false,
        bubbleReady: false,
        nearHazard: false
      });

      const parts = state.split(',');
      expect(parts[7]).toBe('0'); // onGround
      expect(parts[8]).toBe('0'); // onVine
      expect(parts[9]).toBe('0'); // bubbleReady
      expect(parts[10]).toBe('0'); // nearHazard
    });
  });
});

export default {};
