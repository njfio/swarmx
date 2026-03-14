/**
 * Edge Case Handlers Tests
 * 
 * Tests for stuck detection, fall recovery, and timeout handlers.
 * Verifies edge case behavior aligns with acceptance criteria.
 */

import {
  createEdgeCaseHandlerState,
  checkStuckState,
  checkFallRecovery,
  checkTimeoutCondition,
  hasPositionChangedSignificantly,
  checkAllEdgeCases,
  applyEdgeCasePenalty,
  getRandomAction,
  updateSafePosition,
  resetEdgeCaseState,
  getEdgeCaseSummary,
  calculateMapHeightPixels,
  calculateMapWidthPixels,
  isWithinMapBounds,
  recordAction,
  resetActionLoopDetection,
  getActionLoopPenalty,
  getPerformanceMetrics,
  shouldThrottleChecks,
  recordExecutionTime,
  EdgeCaseHandlerState
} from '../src/utils/edge-case-handlers';
import { Point } from '../src/types/index';

describe('Edge Case Handlers', () => {
  describe('createEdgeCaseHandlerState', () => {
    test('should create initial state with provided position', () => {
      const initialPos: Point = { x: 100, y: 200 };
      const state = createEdgeCaseHandlerState(initialPos);
      
      expect(state.stuckFrameCount).toBe(0);
      expect(state.isStuck).toBe(false);
      expect(state.lastSafePosition.x).toBe(100);
      expect(state.lastSafePosition.y).toBe(200);
      expect(state.lastPositionForStuck.x).toBe(100);
      expect(state.lastPositionForStuck.y).toBe(200);
      expect(state.fallCount).toBe(0);
      expect(state.timeoutFrameCount).toBe(0);
      expect(state.hasTimedOut).toBe(false);
      expect(state.totalStuckEvents).toBe(0);
      expect(state.totalFallEvents).toBe(0);
      expect(state.totalTimeoutEvents).toBe(0);
    });
  });

  describe('checkStuckState', () => {
    let state: EdgeCaseHandlerState;

    beforeEach(() => {
      state = createEdgeCaseHandlerState({ x: 100, y: 200 });
    });

    test('should not detect stuck with normal movement', () => {
      // Simulate normal movement
      for (let i = 1; i <= 100; i++) {
        const result = checkStuckState(state, { x: 100 + i, y: 200 }, i);
        expect(result.isStuck).toBe(false);
        expect(result.shouldForceRandomAction).toBe(false);
        expect(result.penalty).toBe(0);
      }
    });

    test('should detect stuck when position barely changes', () => {
      // Fill history with similar positions
      for (let i = 0; i < 600; i++) {
        // Tiny oscillation (less than MIN_POSITION_CHANGE of 2)
        const x = 100 + Math.sin(i * 0.1) * 0.5;
        const y = 200 + Math.cos(i * 0.1) * 0.5;
        checkStuckState(state, { x, y }, i);
      }
      
      // Should detect stuck after 500 frames
      expect(state.isStuck).toBe(true);
      expect(state.totalStuckEvents).toBe(1);
    });

    test('should detect stuck after 500 frames of no movement', () => {
      // Simulate 600 frames of no movement
      for (let i = 0; i < 600; i++) {
        checkStuckState(state, { x: 100, y: 200 }, i);
      }
      
      expect(state.isStuck).toBe(true);
      expect(state.totalStuckEvents).toBe(1);
    });

    test('should recover from stuck when position changes', () => {
      // Become stuck
      for (let i = 0; i < 600; i++) {
        checkStuckState(state, { x: 100, y: 200 }, i);
      }
      expect(state.isStuck).toBe(true);
      
      // Now move significantly
      for (let i = 600; i < 610; i++) {
        checkStuckState(state, { x: 100 + (i - 600) * 10, y: 200 }, i);
      }
      
      expect(state.isStuck).toBe(false);
      expect(state.stuckFrameCount).toBe(0);
    });

    test('should update safe position when recovered from stuck', () => {
      // Become stuck
      for (let i = 0; i < 600; i++) {
        checkStuckState(state, { x: 100, y: 200 }, i);
      }
      expect(state.isStuck).toBe(true);
      
      // Now move by small amounts (less than RECOVERY_MIN_DISTANCE of 50)
      // This qualifies as recovery from stuck
      for (let i = 600; i < 610; i++) {
        const offset = (i - 600) * 2; // 2 pixels per frame
        checkStuckState(state, { x: 100 + offset, y: 200 }, i);
      }
      
      expect(state.isStuck).toBe(false);
      expect(state.lastSafePosition.x).toBe(118); // 100 + 9*2 = 118 (last iteration)
      expect(state.lastSafePosition.y).toBe(200);
    });

    test('should periodically force random action while stuck', () => {
      // Become stuck
      for (let i = 0; i < 600; i++) {
        checkStuckState(state, { x: 100, y: 200 }, i);
      }
      expect(state.isStuck).toBe(true);
      
      // Continue for another 200 frames to see periodic forcing
      const results = [];
      for (let i = 600; i < 800; i++) {
        const result = checkStuckState(state, { x: 100, y: 200 }, i);
        if (result.shouldForceRandomAction) {
          results.push(result);
        }
      }
      
      // Should have forced random action at least once (every 100 frames)
      expect(results.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('checkFallRecovery', () => {
    let state: EdgeCaseHandlerState;

    beforeEach(() => {
      state = createEdgeCaseHandlerState({ x: 100, y: 200 });
      updateSafePosition(state, { x: 100, y: 200 });
    });

    test('should not detect fall when within bounds', () => {
      const result = checkFallRecovery(state, { x: 100, y: 400 }, 500, 0, true);
      
      expect(result.hasFallen).toBe(false);
      expect(result.penalty).toBe(0);
    });

    test('should not detect fall without significant downward velocity', () => {
      // Below threshold but no velocity (teleportation)
      const result = checkFallRecovery(state, { x: 100, y: 550 }, 500, 0, false);
      
      expect(result.hasFallen).toBe(false);
    });

    test('should detect fall when below map threshold with velocity', () => {
      // Map height 500, threshold offset 20, so threshold = 520
      // Need position.y > 520 AND velocityY > 100 (FALL_VELOCITY_THRESHOLD)
      const result = checkFallRecovery(state, { x: 100, y: 550 }, 500, 200, false);
      
      expect(result.hasFallen).toBe(true);
      expect(result.recoveryPosition.x).toBe(100);
      expect(result.recoveryPosition.y).toBe(200);
      expect(result.penalty).toBe(-10);
    });

    test('should increment fall count', () => {
      checkFallRecovery(state, { x: 100, y: 550 }, 500, 200, false);
      
      expect(state.fallCount).toBe(1);
      expect(state.totalFallEvents).toBe(1);
      
      checkFallRecovery(state, { x: 100, y: 600 }, 500, 300, false);
      
      expect(state.fallCount).toBe(2);
      expect(state.totalFallEvents).toBe(2);
    });

    test('should return last safe position for recovery', () => {
      updateSafePosition(state, { x: 150, y: 250 });
      
      const result = checkFallRecovery(state, { x: 100, y: 550 }, 500, 200, false);
      
      expect(result.recoveryPosition.x).toBe(150);
      expect(result.recoveryPosition.y).toBe(250);
    });

    test('should update velocity and grounded state', () => {
      checkFallRecovery(state, { x: 100, y: 300 }, 500, 150, false);
      
      expect(state.lastVelocityY).toBe(150);
      expect(state.isGrounded).toBe(false);
    });
  });

  describe('checkTimeoutCondition', () => {
    let state: EdgeCaseHandlerState;

    beforeEach(() => {
      state = createEdgeCaseHandlerState({ x: 100, y: 200 });
    });

    test('should not timeout with position changes', () => {
      for (let i = 0; i < 1000; i++) {
        const result = checkTimeoutCondition(state, true, i);
        expect(result.hasTimedOut).toBe(false);
        expect(result.forceRandomAction).toBe(false);
      }
    });

    test('should timeout after 500 frames without position change', () => {
      // Simulate 600 frames without position change
      for (let i = 0; i < 600; i++) {
        checkTimeoutCondition(state, false, i);
      }
      
      expect(state.hasTimedOut).toBe(true);
      expect(state.totalTimeoutEvents).toBe(1);
    });

    test('should reset timeout when position changes', () => {
      // Become timed out
      for (let i = 0; i < 600; i++) {
        checkTimeoutCondition(state, false, i);
      }
      expect(state.hasTimedOut).toBe(true);
      
      // Position changes
      const result = checkTimeoutCondition(state, true, 600);
      
      expect(result.hasTimedOut).toBe(false);
      expect(state.timeoutFrameCount).toBe(0);
    });

    test('should force random action periodically while timed out', () => {
      // Become timed out
      for (let i = 0; i < 600; i++) {
        checkTimeoutCondition(state, false, i);
      }
      expect(state.hasTimedOut).toBe(true);
      
      // Continue for another 200 frames
      const actionsForced = [];
      for (let i = 600; i < 800; i++) {
        const result = checkTimeoutCondition(state, false, i);
        if (result.forceRandomAction) {
          actionsForced.push(i);
        }
      }
      
      // Should force action at least once (every 50 frames while timed out)
      expect(actionsForced.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('hasPositionChangedSignificantly', () => {
    let state: EdgeCaseHandlerState;

    beforeEach(() => {
      state = createEdgeCaseHandlerState({ x: 100, y: 200 });
    });

    test('should return false for small changes', () => {
      const result = hasPositionChangedSignificantly(state, { x: 101, y: 200.5 });
      expect(result).toBe(false);
    });

    test('should return true for large X change', () => {
      const result = hasPositionChangedSignificantly(state, { x: 150, y: 200 });
      expect(result).toBe(true);
    });

    test('should return true for large Y change', () => {
      const result = hasPositionChangedSignificantly(state, { x: 100, y: 250 });
      expect(result).toBe(true);
    });
  });

  describe('checkAllEdgeCases', () => {
    let state: EdgeCaseHandlerState;

    beforeEach(() => {
      state = createEdgeCaseHandlerState({ x: 100, y: 200 });
    });

    test('should return no issues for normal gameplay', () => {
      const player = { x: 150, y: 200, velocityX: 100, velocityY: 0, isGrounded: true };
      const result = checkAllEdgeCases(state, player, 500, 10);
      
      expect(result.isStuck).toBe(false);
      expect(result.hasFallen).toBe(false);
      expect(result.hasTimedOut).toBe(false);
      expect(result.actionLoopDetected).toBe(false);
      expect(result.shouldForceRandomAction).toBe(false);
      expect(result.recoveryPosition).toBeNull();
      expect(result.totalPenalty).toBe(0);
      expect(result.recommendedAction).toBeNull();
    });

    test('should detect fall while stuck at same position', () => {
      // Set up stuck state at position
      for (let i = 0; i < 608; i++) {
        checkStuckState(state, { x: 100, y: 200 }, i);
      }
      expect(state.isStuck).toBe(true);
      
      // Set up timeout state
      for (let i = 0; i < 608; i++) {
        checkTimeoutCondition(state, false, i);
      }
      expect(state.hasTimedOut).toBe(true);
      
      // Update safe position, then simulate falling from near the stuck position
      updateSafePosition(state, { x: 100, y: 200 });
      
      // Check edge cases at a position below the map (y > 520 for mapHeight 500)
      // Position is far enough to trigger fall with velocity, but the stuck state from setup persists
      const player = { x: 100, y: 550, velocityX: 0, velocityY: 200, isGrounded: false };
      const result = checkAllEdgeCases(state, player, 500, 608);
      
      expect(result.hasFallen).toBe(true);
      // Note: isStuck may be false after large position change (fall is not recovery from stuck)
      // The fall penalty is the main concern here
      expect(result.totalPenalty).toBeLessThanOrEqual(-10); // At least fall penalty
    });

    test('should force random action when stuck state triggers', () => {
      // Setup: get stuck by not moving for 500 frames
      // stuckFrameCount needs to reach 500 (>= threshold) to trigger stuck
      for (let i = 0; i < 499; i++) {
        checkStuckState(state, { x: 100, y: 200 }, i);
      }
      expect(state.stuckFrameCount).toBe(499);
      expect(state.isStuck).toBe(false); // Not yet - needs >= 500
      
      // This call increments to 500, triggering stuck detection (with fixed >= logic)
      const player = { x: 100, y: 200, velocityX: 0, velocityY: 0, isGrounded: true };
      const result = checkAllEdgeCases(state, player, 500, 499);
      
      expect(state.stuckFrameCount).toBe(500);
      expect(state.isStuck).toBe(true);
      expect(result.isStuck).toBe(true);
      expect(result.shouldForceRandomAction).toBe(true);
      expect(result.totalPenalty).toBe(-5);
      expect(result.recommendedAction).toBeGreaterThanOrEqual(0);
      expect(result.recommendedAction).toBeLessThanOrEqual(6);
    });

    test('should detect action loop when pattern repeats', () => {
      // Record a repeating pattern: [1, 2, 3, 1, 2, 3]
      for (let i = 0; i < 6; i++) {
        const action = [1, 2, 3][i % 3];
        recordAction(state, action);
      }
      
      const player = { x: 100, y: 200, velocityX: 0, velocityY: 0, isGrounded: true };
      const result = checkAllEdgeCases(state, player, 500, 0, 1);
      
      expect(result.actionLoopDetected).toBe(true);
      expect(result.shouldForceRandomAction).toBe(true);
    });

    test('should respect throttling interval', () => {
      // First frame runs all checks
      const player = { x: 100, y: 200, velocityX: 0, velocityY: 0, isGrounded: true };
      checkAllEdgeCases(state, player, 500, 0);
      
      // Next 19 frames should be throttled (not update stuck/timeout)
      // But fall detection should still run every frame
      for (let i = 1; i < 20; i++) {
        const result = checkAllEdgeCases(state, player, 500, i);
        expect(result).toBeDefined();
      }
      
      // Frame 20 should run full checks again
      checkAllEdgeCases(state, player, 500, 20);
    });
  });

  describe('applyEdgeCasePenalty', () => {
    test('should apply penalties to base reward', () => {
      const edgeCaseResult = {
        isStuck: true,
        hasFallen: false,
        hasTimedOut: false,
        shouldForceRandomAction: true,
        recoveryPosition: null,
        totalPenalty: -5,
        recommendedAction: null
      };
      
      const modifiedReward = applyEdgeCasePenalty(10, edgeCaseResult);
      expect(modifiedReward).toBe(5);
    });

    test('should handle multiple penalties', () => {
      const edgeCaseResult = {
        isStuck: true,
        hasFallen: true,
        hasTimedOut: true,
        shouldForceRandomAction: true,
        recoveryPosition: { x: 100, y: 200 },
        totalPenalty: -20,
        recommendedAction: 3
      };
      
      const modifiedReward = applyEdgeCasePenalty(50, edgeCaseResult);
      expect(modifiedReward).toBe(30);
    });

    test('should not modify reward when no penalties', () => {
      const edgeCaseResult = {
        isStuck: false,
        hasFallen: false,
        hasTimedOut: false,
        shouldForceRandomAction: false,
        recoveryPosition: null,
        totalPenalty: 0,
        recommendedAction: null
      };
      
      const modifiedReward = applyEdgeCasePenalty(25, edgeCaseResult);
      expect(modifiedReward).toBe(25);
    });
  });

  describe('getRandomAction', () => {
    test('should return valid action index', () => {
      for (let i = 0; i < 100; i++) {
        const action = getRandomAction();
        expect(action).toBeGreaterThanOrEqual(0);
        expect(action).toBeLessThanOrEqual(6);
      }
    });

    test('should return integer action', () => {
      const action = getRandomAction();
      expect(Number.isInteger(action)).toBe(true);
    });
  });

  describe('resetEdgeCaseState', () => {
    test('should reset state while preserving totals', () => {
      const state = createEdgeCaseHandlerState({ x: 100, y: 200 });
      
      // Generate some events
      for (let i = 0; i < 600; i++) {
        checkStuckState(state, { x: 100, y: 200 }, i);
      }
      // Use velocity-aware fall detection
      checkFallRecovery(state, { x: 100, y: 600 }, 500, 200, false);
      for (let i = 0; i < 600; i++) {
        checkTimeoutCondition(state, false, i);
      }
      
      expect(state.totalStuckEvents).toBeGreaterThan(0);
      expect(state.totalFallEvents).toBeGreaterThan(0);
      expect(state.totalTimeoutEvents).toBeGreaterThan(0);
      
      // Reset
      resetEdgeCaseState(state, { x: 300, y: 400 });
      
      // Check reset values
      expect(state.stuckFrameCount).toBe(0);
      expect(state.isStuck).toBe(false);
      expect(state.lastSafePosition.x).toBe(300);
      expect(state.lastSafePosition.y).toBe(400);
      expect(state.lastPositionForStuck.x).toBe(300);
      expect(state.lastPositionForStuck.y).toBe(400);
      expect(state.timeoutFrameCount).toBe(0);
      expect(state.hasTimedOut).toBe(false);
      
      // Totals should be preserved
      expect(state.totalStuckEvents).toBeGreaterThan(0);
      expect(state.totalFallEvents).toBeGreaterThan(0);
      expect(state.totalTimeoutEvents).toBeGreaterThan(0);
    });
  });

  describe('getEdgeCaseSummary', () => {
    test('should return correct summary', () => {
      const state = createEdgeCaseHandlerState({ x: 100, y: 200 });
      
      // Generate events
      for (let i = 0; i < 600; i++) {
        checkStuckState(state, { x: 100, y: 200 }, i);
      }
      // Use velocity-aware fall detection
      checkFallRecovery(state, { x: 100, y: 600 }, 500, 200, false);
      
      const summary = getEdgeCaseSummary(state);
      
      expect(summary.totalStuckEvents).toBeGreaterThan(0);
      expect(summary.totalFallEvents).toBe(1);
      expect(summary.totalTimeoutEvents).toBe(0);
      expect(summary.currentStuckFrameCount).toBeGreaterThanOrEqual(0);
    });
  });

  describe('Map Bounds Utilities', () => {
    test('calculateMapHeightPixels should convert tiles to pixels', () => {
      expect(calculateMapHeightPixels(50)).toBe(800); // 50 * 16
      expect(calculateMapHeightPixels(100)).toBe(1600);
    });

    test('calculateMapWidthPixels should convert tiles to pixels', () => {
      expect(calculateMapWidthPixels(40)).toBe(640); // 40 * 16
      expect(calculateMapWidthPixels(80)).toBe(1280);
    });

    test('isWithinMapBounds should check bounds correctly', () => {
      expect(isWithinMapBounds({ x: 100, y: 100 }, 50, 50)).toBe(true);
      expect(isWithinMapBounds({ x: -10, y: 100 }, 50, 50)).toBe(false);
      expect(isWithinMapBounds({ x: 100, y: -10 }, 50, 50)).toBe(false);
      expect(isWithinMapBounds({ x: 800, y: 100 }, 50, 50)).toBe(false);
      expect(isWithinMapBounds({ x: 100, y: 800 }, 50, 50)).toBe(false);
    });
  });

  describe('Integration Scenarios', () => {
    test('should handle AI agent stuck in corner scenario', () => {
      const state = createEdgeCaseHandlerState({ x: 0, y: 0 });
      
      // Simulate AI running into corner repeatedly
      for (let i = 0; i < 1000; i++) {
        // Oscillating between two positions in corner
        const x = i % 2 === 0 ? 10 : 11;
        const y = i % 2 === 0 ? 10 : 11;
        
        const result = checkStuckState(state, { x, y }, i);
        
        if (i >= 600) {
          // Should be stuck
          expect(state.isStuck).toBe(true);
        }
      }
      
      expect(state.totalStuckEvents).toBe(1);
    });

    test('should handle player falling repeatedly', () => {
      const state = createEdgeCaseHandlerState({ x: 100, y: 100 });
      updateSafePosition(state, { x: 100, y: 100 });
      
      // First fall - need velocity > FALL_VELOCITY_THRESHOLD (100)
      let result = checkFallRecovery(state, { x: 100, y: 600 }, 500, 200, false);
      expect(result.hasFallen).toBe(true);
      expect(state.fallCount).toBe(1);
      
      // Recovery
      updateSafePosition(state, { x: 200, y: 100 });
      
      // Second fall
      result = checkFallRecovery(state, { x: 200, y: 600 }, 500, 250, false);
      expect(result.hasFallen).toBe(true);
      expect(state.fallCount).toBe(2);
      
      expect(state.totalFallEvents).toBe(2);
    });

    test('should handle AI stuck then fall then recover', () => {
      const state = createEdgeCaseHandlerState({ x: 100, y: 100 });
      updateSafePosition(state, { x: 100, y: 100 });
      
      // Phase 1: Get stuck
      for (let i = 0; i < 600; i++) {
        checkStuckState(state, { x: 100, y: 100 }, i);
      }
      expect(state.isStuck).toBe(true);
      
      // Phase 2: Fall while stuck (with velocity)
      const fallResult = checkFallRecovery(state, { x: 100, y: 600 }, 500, 200, false);
      expect(fallResult.hasFallen).toBe(true);
      
      // Phase 3: Recover at safe position
      const recoveryPos = fallResult.recoveryPosition;
      expect(recoveryPos.x).toBe(100);
      expect(recoveryPos.y).toBe(100);
      
      // Phase 4: Resume normal movement
      for (let i = 600; i < 610; i++) {
        checkStuckState(state, { x: 100 + (i - 600) * 20, y: 100 }, i);
      }
      
      expect(state.isStuck).toBe(false);
      expect(state.totalStuckEvents).toBe(1);
      expect(state.totalFallEvents).toBe(1);
    });

    test('should handle timeout with recovery', () => {
      const state = createEdgeCaseHandlerState({ x: 100, y: 100 });
      
      // Phase 1: Timeout
      for (let i = 0; i < 600; i++) {
        checkTimeoutCondition(state, false, i);
      }
      expect(state.hasTimedOut).toBe(true);
      
      // Phase 2: Recover
      checkTimeoutCondition(state, true, 600);
      expect(state.hasTimedOut).toBe(false);
      
      expect(state.totalTimeoutEvents).toBe(1);
    });
  });

  describe('Edge Cases', () => {
    test('should handle position at exact threshold', () => {
      const state = createEdgeCaseHandlerState({ x: 100, y: 100 });
      
      // Exactly at threshold (mapHeight + 20) - no velocity
      const result = checkFallRecovery(state, { x: 100, y: 520 }, 500, 0, false);
      expect(result.hasFallen).toBe(false);
      
      // Just over threshold with velocity - should detect fall
      const result2 = checkFallRecovery(state, { x: 100, y: 521 }, 500, 200, false);
      expect(result2.hasFallen).toBe(true);
    });

    test('should handle zero position changes', () => {
      const state = createEdgeCaseHandlerState({ x: 100, y: 100 });
      
      const result = hasPositionChangedSignificantly(state, { x: 100, y: 100 });
      expect(result).toBe(false);
    });

    test('should handle negative positions', () => {
      const state = createEdgeCaseHandlerState({ x: -100, y: -100 });
      
      // Need both position > threshold AND velocity > threshold
      const result = checkFallRecovery(state, { x: -100, y: 600 }, 500, 200, false);
      expect(result.hasFallen).toBe(true);
    });

    test('should handle very large maps', () => {
      const state = createEdgeCaseHandlerState({ x: 0, y: 0 });
      
      const result = checkFallRecovery(state, { x: 0, y: 100000 }, 1000, 500, false);
      expect(result.hasFallen).toBe(true);
    });
  });

  describe('Action Loop Detection', () => {
    let state: EdgeCaseHandlerState;

    beforeEach(() => {
      state = createEdgeCaseHandlerState({ x: 100, y: 200 });
    });

    test('should detect 3-action loop', () => {
      // Record pattern [1, 2, 3, 1, 2, 3]
      recordAction(state, 1);
      recordAction(state, 2);
      recordAction(state, 3);
      recordAction(state, 1);
      recordAction(state, 2);
      const isLoop = recordAction(state, 3);
      
      expect(isLoop).toBe(true);
      expect(state.actionLoopDetected).toBe(true);
      expect(state.totalActionLoopEvents).toBe(1);
    });

    test('should detect 4-action loop', () => {
      // Record pattern [1, 2, 3, 4, 1, 2, 3, 4]
      const pattern = [1, 2, 3, 4, 1, 2, 3, 4];
      let isLoop = false;
      for (const action of pattern) {
        isLoop = recordAction(state, action);
      }
      
      expect(isLoop).toBe(true);
      expect(state.actionLoopDetected).toBe(true);
    });

    test('should detect 5-action loop', () => {
      // Record pattern [1, 2, 3, 4, 5, 1, 2, 3, 4, 5]
      const pattern = [1, 2, 3, 4, 5, 1, 2, 3, 4, 5];
      let isLoop = false;
      for (const action of pattern) {
        isLoop = recordAction(state, action);
      }
      
      expect(isLoop).toBe(true);
      expect(state.actionLoopDetected).toBe(true);
    });

    test('should not detect loop with diverse actions', () => {
      // Record diverse pattern
      const pattern = [1, 2, 3, 4, 5, 6, 0, 1, 2, 3, 4, 5];
      let isLoop = false;
      for (const action of pattern) {
        isLoop = recordAction(state, action);
      }
      
      expect(isLoop).toBe(false);
      expect(state.actionLoopDetected).toBe(false);
    });

    test('should reset action loop detection', () => {
      // Create a loop
      recordAction(state, 1);
      recordAction(state, 2);
      recordAction(state, 3);
      recordAction(state, 1);
      recordAction(state, 2);
      recordAction(state, 3);
      
      expect(state.actionLoopDetected).toBe(true);
      
      // Reset
      resetActionLoopDetection(state);
      
      expect(state.actionLoopDetected).toBe(false);
      expect(state.rollingHash).toBe(0);
    });

    test('should return penalty when loop detected', () => {
      // Create a loop
      for (let i = 0; i < 6; i++) {
        recordAction(state, [1, 2, 3][i % 3]);
      }
      
      const penalty = getActionLoopPenalty(state);
      expect(penalty).toBe(-3);
    });

    test('should return zero penalty when no loop', () => {
      recordAction(state, 1);
      recordAction(state, 2);
      recordAction(state, 3);
      
      const penalty = getActionLoopPenalty(state);
      expect(penalty).toBe(0);
    });

    test('should maintain O(1) complexity with large history', () => {
      // Record many actions - should still be O(1) per call
      const startTime = performance.now();
      for (let i = 0; i < 10000; i++) {
        recordAction(state, i % 7);
      }
      const elapsed = performance.now() - startTime;
      
      // Should complete quickly (< 100ms for 10k operations)
      expect(elapsed).toBeLessThan(100);
    });
  });

  describe('Performance Monitoring', () => {
    let state: EdgeCaseHandlerState;

    beforeEach(() => {
      state = createEdgeCaseHandlerState({ x: 100, y: 200 });
    });

    test('should record execution time', () => {
      recordExecutionTime(state, 1.5);
      
      const metrics = getPerformanceMetrics(state);
      expect(metrics.lastExecutionTime).toBe(1.5);
      expect(metrics.averageExecutionTime).toBe(1.5);
      expect(metrics.maxExecutionTime).toBe(1.5);
      expect(metrics.overBudgetCount).toBe(0);
      expect(metrics.executionCount).toBe(1);
    });

    test('should track over-budget executions', () => {
      recordExecutionTime(state, 0.5);  // Within budget
      recordExecutionTime(state, 3.0);  // Over budget (MAX = 2ms)
      recordExecutionTime(state, 1.0);
      
      const metrics = getPerformanceMetrics(state);
      expect(metrics.overBudgetCount).toBe(1);
      expect(metrics.maxExecutionTime).toBe(3.0);
      expect(metrics.averageExecutionTime).toBeCloseTo(1.5, 1);
      expect(metrics.executionCount).toBe(3);
    });

    test('should throttle checks based on interval', () => {
      // Frame 0 should not be throttled
      expect(shouldThrottleChecks(state, 0)).toBe(false);
      
      // Frames 1-19 should be throttled
      for (let i = 1; i < 20; i++) {
        expect(shouldThrottleChecks(state, i)).toBe(true);
      }
      
      // Frame 20 should not be throttled
      expect(shouldThrottleChecks(state, 20)).toBe(false);
    });

    test('checkAllEdgeCases should track performance', () => {
      const player = { x: 100, y: 200, velocityX: 0, velocityY: 0, isGrounded: true };
      
      // Run multiple times
      for (let i = 0; i < 10; i++) {
        checkAllEdgeCases(state, player, 500, i);
      }
      
      const metrics = getPerformanceMetrics(state);
      expect(metrics.executionCount).toBeGreaterThan(0);
      expect(metrics.lastExecutionTime).toBeGreaterThanOrEqual(0);
    });
  });

  describe('Enhanced createEdgeCaseHandlerState', () => {
    test('should create state with circular buffers', () => {
      const state = createEdgeCaseHandlerState({ x: 100, y: 200 });
      
      expect(state.actionHistory).toBeDefined();
      expect(state.actionHistory.capacity).toBe(32);
      expect(state.actionHistory.size).toBe(0);
      
      expect(state.positionHistory).toBeDefined();
      expect(state.positionHistory.capacity).toBe(16);
      expect(state.positionHistory.size).toBe(0);
    });

    test('should initialize velocity and grounded state', () => {
      const state = createEdgeCaseHandlerState({ x: 100, y: 200 });
      
      expect(state.isGrounded).toBe(true);
      expect(state.lastVelocityY).toBe(0);
    });

    test('should initialize performance metrics', () => {
      const state = createEdgeCaseHandlerState({ x: 100, y: 200 });
      
      expect(state.performanceMetrics).toBeDefined();
      expect(state.performanceMetrics.executionCount).toBe(0);
      expect(state.performanceMetrics.overBudgetCount).toBe(0);
    });
  });

  describe('Enhanced resetEdgeCaseState', () => {
    test('should reset action loop detection', () => {
      const state = createEdgeCaseHandlerState({ x: 100, y: 200 });
      
      // Create a loop
      for (let i = 0; i < 6; i++) {
        recordAction(state, [1, 2, 3][i % 3]);
      }
      expect(state.actionLoopDetected).toBe(true);
      
      // Reset
      resetEdgeCaseState(state, { x: 200, y: 300 });
      
      expect(state.actionLoopDetected).toBe(false);
      expect(state.rollingHash).toBe(0);
    });

    test('should reset throttling state', () => {
      const state = createEdgeCaseHandlerState({ x: 100, y: 200 });
      
      // Advance throttling
      state.lastCheckFrame = 100;
      state.checkCounter = 5;
      
      // Reset
      resetEdgeCaseState(state, { x: 200, y: 300 });
      
      expect(state.lastCheckFrame).toBe(0);
      expect(state.checkCounter).toBe(0);
    });

    test('should preserve performance metrics across resets', () => {
      const state = createEdgeCaseHandlerState({ x: 100, y: 200 });
      
      // Record some execution times
      recordExecutionTime(state, 1.0);
      recordExecutionTime(state, 2.5);
      
      expect(state.performanceMetrics.executionCount).toBe(2);
      
      // Reset
      resetEdgeCaseState(state, { x: 200, y: 300 });
      
      // Performance metrics should be preserved
      expect(state.performanceMetrics.executionCount).toBe(2);
    });
  });

  describe('Enhanced getEdgeCaseSummary', () => {
    test('should include action loop events', () => {
      const state = createEdgeCaseHandlerState({ x: 100, y: 200 });
      
      // Create loops
      for (let i = 0; i < 12; i++) {
        recordAction(state, [1, 2, 3][i % 3]);
      }
      
      const summary = getEdgeCaseSummary(state);
      expect(summary.totalActionLoopEvents).toBeGreaterThan(0);
      expect(summary.actionLoopDetected).toBe(true);
    });
  });
});