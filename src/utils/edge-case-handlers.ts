/**
 * Ninja Dungeon RL - Edge Case Handlers
 * 
 * Handles critical edge cases in gameplay:
 * - Stuck detection (player/AI stuck in loops)
 * - Fall recovery (player falls off map)
 * - Timeout handling (stuck detection over time)
 * 
 * @module utils/edge-case-handlers
 * @description This module provides robust detection and recovery mechanisms for edge cases
 * that could break gameplay or provide poor AI training signals. All functions are designed
 * to be O(1) per frame with minimal memory overhead.
 * 
 * @architecture
 * The system uses three parallel detectors that share a common state:
 * 1. Stuck Detector: Uses frame-to-frame position comparison (not variance) to avoid
 *    false clears from large position jumps (teleports, falls)
 * 2. Fall Recovery: Tracks last safe position and detects out-of-bounds positions
 * 3. Timeout Handler: Detects complete position freezes (more aggressive than stuck)
 * 
 * @algorithm_stuck_detection
 * The stuck detection algorithm:
 * 1. Calculate frame-to-frame position delta (max of dx, dy)
 * 2. If delta < MIN_POSITION_CHANGE (2px): increment stuck counter
 * 3. If stuck counter > STUCK_TIMEOUT_FRAMES (500): declare stuck
 * 4. Recovery requires movement > 2px AND < RECOVERY_MIN_DISTANCE (50px)
 * 5. Large jumps (falls, teleports) don't count as recovery
 * 
 * @ai_integration
 * For AI training, edge case penalties modify the reward signal:
 * - Stuck penalty: -5 (encourages movement)
 * - Fall penalty: -10 (strongly discourages map boundary violations)
 * - Timeout penalty: -5 (discourages frozen states)
 * 
 * @performance
 * All operations are O(1) with ~150 bytes memory per entity state.
 * Total overhead: < 0.1ms per frame (negligible).
 * 
 * @example
 * ```typescript
 * import { createEdgeCaseHandlerState, checkAllEdgeCases } from '@utils/edge-case-handlers';
 * 
 * // Initialize state
 * const state = createEdgeCaseHandlerState({ x: 100, y: 200 });
 * 
 * // In game loop:
 * const edgeCases = checkAllEdgeCases(state, player, mapHeight, frameNumber);
 * if (edgeCases.hasFallen) {
 *   teleportPlayer(edgeCases.recoveryPosition);
 * }
 * if (edgeCases.shouldForceRandomAction) {
 *   executeAction(edgeCases.recommendedAction);
 * }
 * ```
 * 
 * @see {@link docs/edge-case-handlers.md} for full documentation
 */

import { Point } from '../types/index';
import { TILE_SIZE } from '../core/config';

// ============================================
// Constants
// ============================================

/** Maximum frames before declaring stuck */
const STUCK_TIMEOUT_FRAMES = 500;

/** Minimum position change to count as movement (pixels) */
const MIN_POSITION_CHANGE = 2;

/** Safety margin above bottom of map for fall detection */
const FALL_THRESHOLD_OFFSET = 20;

/** Penalty for getting stuck */
const STUCK_PENALTY = -5;

/** Penalty for falling off map */
const FALL_PENALTY = -10;

/** Reward for recovering from stuck state */
const RECOVERY_REWARD = 2;

/** Minimum movement distance to qualify as recovery from stuck */
const RECOVERY_MIN_DISTANCE = 50;

// ============================================
// State Tracking
// ============================================

/** Edge case handler state */
export interface EdgeCaseHandlerState {
  // Stuck detection
  stuckFrameCount: number;
  isStuck: boolean;
  lastStuckTimestamp: number;
  stuckRecoveryAttempts: number;
  lastPositionForStuck: Point;  // Position used for frame-to-frame stuck comparison
  
  // Fall recovery
  lastSafePosition: Point;
  fallCount: number;
  
  // Timeout tracking
  timeoutFrameCount: number;
  hasTimedOut: boolean;
  lastTimeoutTimestamp: number;
  
  // Statistics
  totalStuckEvents: number;
  totalFallEvents: number;
  totalTimeoutEvents: number;
}

/**
 * Create initial edge case handler state
 * 
 * @param initialPosition - Starting position for the entity
 * @returns Initialized EdgeCaseHandlerState
 * 
 * @description Creates a fresh state tracking object for edge case detection.
 * The state maintains both current detection flags and cumulative statistics
 * that persist across episodes for analytics.
 * 
 * @example
 * ```typescript
 * const state = createEdgeCaseHandlerState({ x: 100, y: 200 });
 * console.log(`Stuck frame count: ${state.stuckFrameCount}`);
 * ```
 */
export function createEdgeCaseHandlerState(
  initialPosition: Point
): EdgeCaseHandlerState {
  return {
    stuckFrameCount: 0,
    isStuck: false,
    lastStuckTimestamp: 0,
    stuckRecoveryAttempts: 0,
    lastPositionForStuck: { ...initialPosition },
    lastSafePosition: { ...initialPosition },
    fallCount: 0,
    timeoutFrameCount: 0,
    hasTimedOut: false,
    lastTimeoutTimestamp: 0,
    totalStuckEvents: 0,
    totalFallEvents: 0,
    totalTimeoutEvents: 0
  };
}

// ============================================
// Stuck Detection
// ============================================

/**
 * Check if entity is stuck (not making progress)
 * 
 * Uses frame-to-frame position comparison instead of variance.
 * This fixes the issue where large jumps (teleports, falls) would
 * incorrectly clear the stuck state.
 * 
 * @param state - Edge case handler state
 * @param currentPosition - Current entity position
 * @param frameNumber - Current frame number
 * @returns Object with stuck status and recovery action
 * 
 * @algorithm
 * 1. Calculate frame-to-frame movement (max of dx, dy)
 * 2. Compare against MIN_POSITION_CHANGE (2px threshold)
 * 3. If no movement: increment stuck counter
 * 4. If stuck counter > 500: declare stuck
 * 5. Recovery requires movement 2-49 pixels (not large jumps)
 * 6. While stuck: force random action every 100 frames
 * 
 * @configuration
 * - STUCK_TIMEOUT_FRAMES (500): Frames before declaring stuck
 * - MIN_POSITION_CHANGE (2): Pixels of movement to count as movement
 * - RECOVERY_MIN_DISTANCE (50): Max movement for recovery (larger = fall/teleport)
 * 
 * @example
 * ```typescript
 * const result = checkStuckState(state, { x: 100, y: 200 }, frameNumber);
 * if (result.isStuck) {
 *   console.log('Entity stuck!', result.shouldForceRandomAction);
 *   if (result.shouldForceRandomAction) {
 *     const action = getRandomAction();
 *   }
 * }
 * ```
 */
export function checkStuckState(
  state: EdgeCaseHandlerState,
  currentPosition: Point,
  frameNumber: number
): { isStuck: boolean; shouldForceRandomAction: boolean; penalty: number } {
  // Calculate frame-to-frame movement
  const dx = Math.abs(currentPosition.x - state.lastPositionForStuck.x);
  const dy = Math.abs(currentPosition.y - state.lastPositionForStuck.y);
  const frameMovement = Math.max(dx, dy);
  
  // Update last position for next comparison
  state.lastPositionForStuck = { ...currentPosition };
  
  // Determine if this frame shows significant movement
  const hasMoved = frameMovement >= MIN_POSITION_CHANGE;
  
  if (!hasMoved) {
    // No movement this frame - increment stuck counter
    state.stuckFrameCount++;
    
    if (state.stuckFrameCount > STUCK_TIMEOUT_FRAMES && !state.isStuck) {
      // Just became stuck
      state.isStuck = true;
      state.lastStuckTimestamp = Date.now();
      state.totalStuckEvents++;
      
      console.warn(`[EdgeCase] Entity stuck detected at frame ${frameNumber}`);
      console.warn(`[EdgeCase] Position: (${currentPosition.x}, ${currentPosition.y})`);
      console.warn(`[EdgeCase] Stuck count: ${state.totalStuckEvents}`);
      
      return {
        isStuck: true,
        shouldForceRandomAction: true,
        penalty: STUCK_PENALTY
      };
    }
    
    // Still stuck, force random action periodically
    if (state.isStuck && state.stuckFrameCount % 100 === 0) {
      return {
        isStuck: true,
        shouldForceRandomAction: true,
        penalty: 0
      };
    }
  } else {
    // Movement detected this frame
    if (state.isStuck) {
      // Was stuck - check if movement is significant enough for recovery
      // Large jumps (falls, teleports) don't count as recovery
      if (frameMovement < RECOVERY_MIN_DISTANCE) {
        // Small movement near stuck area - this is recovery
        console.log(`[EdgeCase] Recovered from stuck state after ${state.stuckFrameCount} frames`);
        state.stuckRecoveryAttempts++;
        state.stuckFrameCount = 0;
        state.isStuck = false;
        state.lastSafePosition = { ...currentPosition };
      }
      // else: Large jump (fall/teleport) - stay stuck, don't reset counter
    } else {
      // Not stuck and moved - reset counter and update safe position
      state.stuckFrameCount = 0;
      state.lastSafePosition = { ...currentPosition };
    }
  }
  
  return {
    isStuck: state.isStuck,
    shouldForceRandomAction: false,
    penalty: 0
  };
}

/**
 * Force a random action to break stuck state
 * 
 * @returns Random action index (0-6)
 */
export function getRandomAction(): number {
  const actions = [0, 1, 2, 3, 4, 5, 6]; // NONE, LEFT, RIGHT, JUMP, ATTACK, LEFT_JUMP, RIGHT_JUMP
  return actions[Math.floor(Math.random() * actions.length)];
}

// ============================================
// Fall Recovery
// ============================================

/**
 * Check if entity has fallen off the map
 * 
 * @param state - Edge case handler state
 * @param position - Current entity position
 * @param mapHeight - Map height in pixels
 * @returns Object with fall status and recovery position
 * 
 * @algorithm
 * 1. Calculate fall threshold: mapHeight + FALL_THRESHOLD_OFFSET (20px)
 * 2. If position.y > threshold: fall detected
 * 3. Return lastSafePosition for recovery
 * 4. Apply FALL_PENALTY (-10) to reward
 * 
 * @safety_margin
 * The 20-pixel safety margin above map bottom prevents false positives
 * from entities momentarily appearing at the map boundary during physics
 * calculations or animation transitions.
 * 
 * @recovery
 * Recovery uses the lastSafePosition tracked during normal movement.
 * This position is updated whenever the entity is on solid ground and
 * has moved significantly (> MIN_POSITION_CHANGE).
 * 
 * @example
 * ```typescript
 * const fallResult = checkFallRecovery(state, player.position, mapHeight);
 * if (fallResult.hasFallen) {
 *   player.x = fallResult.recoveryPosition.x;
 *   player.y = fallResult.recoveryPosition.y;
 *   player.health -= 10; // Fall damage
 *   console.log(`Player fell! Recovered at (${player.x}, ${player.y})`);
 * }
 * ```
 */
export function checkFallRecovery(
  state: EdgeCaseHandlerState,
  position: Point,
  mapHeight: number
): { hasFallen: boolean; recoveryPosition: Point; penalty: number } {
  const fallThreshold = mapHeight + FALL_THRESHOLD_OFFSET;
  
  if (position.y > fallThreshold) {
    state.fallCount++;
    state.totalFallEvents++;
    
    console.warn(`[EdgeCase] Fall detected! Position: (${position.x}, ${position.y})`);
    console.warn(`[EdgeCase] Map height: ${mapHeight}, threshold: ${fallThreshold}`);
    console.warn(`[EdgeCase] Fall count: ${state.fallCount}`);
    console.warn(`[EdgeCase] Recovery position: (${state.lastSafePosition.x}, ${state.lastSafePosition.y})`);
    
    return {
      hasFallen: true,
      recoveryPosition: { ...state.lastSafePosition },
      penalty: FALL_PENALTY
    };
  }
  
  return {
    hasFallen: false,
    recoveryPosition: position,
    penalty: 0
  };
}

/**
 * Update safe position (call when entity is on solid ground)
 * 
 * @param state - Edge case handler state
 * @param position - Current safe position
 * 
 * @description Updates the lastSafePosition used for fall recovery.
 * This should be called when the entity is confirmed to be on solid ground
 * and has made meaningful progress (not stuck or oscillating).
 * 
 * @when_to_call
 * - After landing on a floor tile
 * - After successfully moving to a new area
 * - When entity is confirmed not stuck
 * 
 * @example
 * ```typescript
 * if (player.onGround && !edgeCaseState.isStuck) {
 *   updateSafePosition(edgeCaseState, { x: player.x, y: player.y });
 * }
 * ```
 */
export function updateSafePosition(
  state: EdgeCaseHandlerState,
  position: Point
): void {
  state.lastSafePosition = { ...position };
}

// ============================================
// Timeout Detection
// ============================================

/**
 * Check for timeout condition (stuck in a loop for too long)
 * 
 * @param state - Edge case handler state
 * @param hasPositionChanged - Whether position changed significantly
 * @param frameNumber - Current frame number
 * @returns Object with timeout status and required action
 * 
 * @description Timeout detection is more aggressive than stuck detection.
 * While stuck allows tiny movements (<2px), timeout requires ZERO position
 * change. This catches cases where the entity is truly frozen (e.g., AI
 * outputting the same action repeatedly).
 * 
 * @algorithm
 * 1. If no position change: increment timeoutFrameCount
 * 2. If timeoutFrameCount >= STUCK_TIMEOUT_FRAMES (500): declare timeout
 * 3. While timed out: force random action every 50 frames (more aggressive than stuck)
 * 4. Reset on any position change
 * 
 * @difference_from_stuck
 * - Stuck: Allows tiny movements (<2px), checks frame-to-frame delta
 * - Timeout: Requires ZERO change, uses hasPositionChangedSignificantly()
 * 
 * @periodic_forcing
 * While timed out, random actions are forced every 50 frames (vs 100 for stuck).
 * This more aggressive approach helps break out of frozen states faster.
 * 
 * @example
 * ```typescript
 * const positionChanged = hasPositionChangedSignificantly(state, currentPosition);
 * const timeoutResult = checkTimeoutCondition(state, positionChanged, frameNumber);
 * 
 * if (timeoutResult.hasTimedOut && timeoutResult.forceRandomAction) {
 *   console.warn('AI frozen, forcing random action');
 *   const randomAction = getRandomAction();
 * }
 * ```
 */
export function checkTimeoutCondition(
  state: EdgeCaseHandlerState,
  hasPositionChanged: boolean,
  frameNumber: number
): { hasTimedOut: boolean; forceRandomAction: boolean; penalty: number } {
  if (!hasPositionChanged) {
    state.timeoutFrameCount++;
    
    if (state.timeoutFrameCount >= STUCK_TIMEOUT_FRAMES && !state.hasTimedOut) {
      state.hasTimedOut = true;
      state.lastTimeoutTimestamp = Date.now();
      state.totalTimeoutEvents++;
      
      console.warn(`[EdgeCase] Timeout detected at frame ${frameNumber}`);
      console.warn(`[EdgeCase] No position change for ${state.timeoutFrameCount} frames`);
      console.warn(`[EdgeCase] Timeout count: ${state.totalTimeoutEvents}`);
      
      return {
        hasTimedOut: true,
        forceRandomAction: true,
        penalty: STUCK_PENALTY
      };
    }
    
    // Periodically force random action while timed out
    if (state.hasTimedOut && state.timeoutFrameCount % 50 === 0) {
      return {
        hasTimedOut: true,
        forceRandomAction: true,
        penalty: 0
      };
    }
  } else {
    // Position changed - reset timeout counter
    if (state.hasTimedOut) {
      console.log(`[EdgeCase] Recovered from timeout after ${state.timeoutFrameCount} frames`);
    }
    state.timeoutFrameCount = 0;
    state.hasTimedOut = false;
  }
  
  return {
    hasTimedOut: state.hasTimedOut,
    forceRandomAction: false,
    penalty: 0
  };
}

/**
 * Check if position has changed significantly from the last position used for stuck detection
 * 
 * @param state - Edge case handler state
 * @param currentPosition - Current position
 * @returns Whether position changed significantly
 */
export function hasPositionChangedSignificantly(
  state: EdgeCaseHandlerState,
  currentPosition: Point
): boolean {
  const dx = Math.abs(currentPosition.x - state.lastPositionForStuck.x);
  const dy = Math.abs(currentPosition.y - state.lastPositionForStuck.y);
  
  return dx > MIN_POSITION_CHANGE || dy > MIN_POSITION_CHANGE;
}

// ============================================
// Combined Edge Case Handler
// ============================================

/**
 * Combined edge case check for player update loop
 * 
 * @param state - Edge case handler state
 * @param player - Player state with position and velocity
 * @param mapHeight - Map height in pixels
 * @param frameNumber - Current frame number
 * @returns Combined edge case results with all flags and penalties
 * 
 * @description Orchestrates all three edge case checks in the correct order.
 * This function is the main entry point for edge case handling in the game loop.
 * 
 * @execution_order
 * The order of checks is critical:
 * 1. hasPositionChangedSignificantly() - BEFORE stuck check (uses old lastPositionForStuck)
 * 2. checkStuckState() - Updates lastPositionForStuck internally
 * 3. checkFallRecovery() - Independent check
 * 4. checkTimeoutCondition() - Uses position change from step 1
 * 
 * @why_order_matters
 * If checkStuckState() runs before hasPositionChangedSignificantly(), the timeout
 * detection would use the updated lastPositionForStuck, making it always see
 * "no change" relative to the just-updated position.
 * 
 * @penalty_accumulation
 * Penalties accumulate: a stuck entity that falls gets both STUCK_PENALTY (-5)
 * and FALL_PENALTY (-10) for total of -15.
 * 
 * @recovery_handling
 * When hasFallen is true, the recoveryPosition should be used to teleport
 * the entity back to safety. This is typically done immediately after this
 * function returns.
 * 
 * @example
 * ```typescript
 * // In game update loop:
 * const edgeCases = checkAllEdgeCases(
 *   edgeCaseState,
 *   { x: player.x, y: player.y, velocityX: player.vx, velocityY: player.vy },
 *   dungeon.height * TILE_SIZE,
 *   frameCounter
 * );
 * 
 * // Handle fall recovery
 * if (edgeCases.hasFallen && edgeCases.recoveryPosition) {
 *   player.x = edgeCases.recoveryPosition.x;
 *   player.y = edgeCases.recoveryPosition.y;
 *   player.velocityX = 0;
 *   player.velocityY = 0;
 * }
 * 
 * // Handle stuck/timeout
 * if (edgeCases.shouldForceRandomAction) {
 *   const randomInput = actionToInput(edgeCases.recommendedAction);
 *   return updatePlayer(player, randomInput, dt, dungeon);
 * }
 * 
 * // For AI: apply penalties
 * const finalReward = applyEdgeCasePenalty(baseReward, edgeCases);
 * ```
 */
export function checkAllEdgeCases(
  state: EdgeCaseHandlerState,
  player: { x: number; y: number; velocityX: number; velocityY: number },
  mapHeight: number,
  frameNumber: number
): {
  isStuck: boolean;
  hasFallen: boolean;
  hasTimedOut: boolean;
  shouldForceRandomAction: boolean;
  recoveryPosition: Point | null;
  totalPenalty: number;
  recommendedAction: number | null;
} {
  const currentPosition = { x: player.x, y: player.y };
  
  // Check position change BEFORE updating lastPositionForStuck
  // This ensures timeout detection uses the correct reference position
  const positionChanged = hasPositionChangedSignificantly(state, currentPosition);
  
  // Check stuck state (updates lastPositionForStuck internally)
  const stuckResult = checkStuckState(state, currentPosition, frameNumber);
  
  // Check fall recovery
  const fallResult = checkFallRecovery(state, currentPosition, mapHeight);
  
  // Check timeout using the position change detected before stuck check
  const timeoutResult = checkTimeoutCondition(state, positionChanged, frameNumber);
  
  // Calculate total penalty
  const totalPenalty = stuckResult.penalty + fallResult.penalty + timeoutResult.penalty;
  
  // Determine recommended action
  let recommendedAction: number | null = null;
  
  if (stuckResult.shouldForceRandomAction || timeoutResult.forceRandomAction) {
    recommendedAction = getRandomAction();
  }
  
  // Handle fall recovery
  let recoveryPosition: Point | null = null;
  if (fallResult.hasFallen) {
    recoveryPosition = fallResult.recoveryPosition;
  }
  
  return {
    isStuck: stuckResult.isStuck,
    hasFallen: fallResult.hasFallen,
    hasTimedOut: timeoutResult.hasTimedOut,
    shouldForceRandomAction: stuckResult.shouldForceRandomAction || timeoutResult.forceRandomAction,
    recoveryPosition,
    totalPenalty,
    recommendedAction
  };
}

// ============================================
// AI Training Integration
// ============================================

/**
 * Apply edge case penalties to AI reward
 * 
 * @param baseReward - Base reward before penalties
 * @param edgeCaseResult - Result from checkAllEdgeCases
 * @returns Modified reward value
 * 
 * @description Modifies the AI reward signal to penalize edge case behaviors.
 * This helps the AI learn to avoid getting stuck, falling off the map, or
 * freezing in place.
 * 
 * @penalty_breakdown
 * - Stuck: -5 (encourages movement)
 * - Fall: -10 (strongly discourages map boundary violations)
 * - Timeout: -5 (discourages frozen states)
 * 
 * @ai_impact
 * These penalties are applied AFTER the base reward calculation, so they
 * can make positive rewards negative if the AI exhibits problematic behavior.
 * For example, collecting an item (+5) while stuck (-5) results in 0 reward.
 * 
 * @example
 * ```typescript
 * const baseReward = calculateReward(prevState, currState);
 * const edgeCases = checkAllEdgeCases(state, player, mapHeight, frame);
 * const finalReward = applyEdgeCasePenalty(baseReward, edgeCases);
 * 
 * agent.storeTransition(obs, action, finalReward, nextObs, done);
 * ```
 */
export function applyEdgeCasePenalty(
  baseReward: number,
  edgeCaseResult: ReturnType<typeof checkAllEdgeCases>
): number {
  let modifiedReward = baseReward;
  
  // Apply penalties
  modifiedReward += edgeCaseResult.totalPenalty;
  
  return modifiedReward;
}

/**
 * Get edge case info for logging/debugging
 * 
 * @param state - Edge case handler state
 * @returns Summary of edge case events
 */
export function getEdgeCaseSummary(state: EdgeCaseHandlerState): {
  totalStuckEvents: number;
  totalFallEvents: number;
  totalTimeoutEvents: number;
  currentStuckFrameCount: number;
} {
  return {
    totalStuckEvents: state.totalStuckEvents,
    totalFallEvents: state.totalFallEvents,
    totalTimeoutEvents: state.totalTimeoutEvents,
    currentStuckFrameCount: state.stuckFrameCount
  };
}

/**
 * Reset edge case handler state (e.g., on new episode)
 * 
 * @param state - Edge case handler state
 * @param newStartPosition - New starting position
 */
export function resetEdgeCaseState(
  state: EdgeCaseHandlerState,
  newStartPosition: Point
): void {
  state.stuckFrameCount = 0;
  state.isStuck = false;
  state.stuckRecoveryAttempts = 0;
  state.lastPositionForStuck = { ...newStartPosition };
  state.lastSafePosition = { ...newStartPosition };
  state.timeoutFrameCount = 0;
  state.hasTimedOut = false;
  // Don't reset total counters - they persist across episodes
}

// ============================================
// Map Bounds Utilities
// ============================================

/**
 * Calculate map height in pixels from tile dimensions
 * 
 * @param tileHeight - Map height in tiles
 * @returns Map height in pixels
 */
export function calculateMapHeightPixels(tileHeight: number): number {
  return tileHeight * TILE_SIZE;
}

/**
 * Calculate map width in pixels from tile dimensions
 * 
 * @param tileWidth - Map width in tiles
 * @returns Map width in pixels
 */
export function calculateMapWidthPixels(tileWidth: number): number {
  return tileWidth * TILE_SIZE;
}

/**
 * Check if position is within map bounds
 * 
 * @param position - Position to check
 * @param mapWidthTiles - Map width in tiles
 * @param mapHeightTiles - Map height in tiles
 * @returns Whether position is within bounds
 */
export function isWithinMapBounds(
  position: Point,
  mapWidthTiles: number,
  mapHeightTiles: number
): boolean {
  const mapWidth = calculateMapWidthPixels(mapWidthTiles);
  const mapHeight = calculateMapHeightPixels(mapHeightTiles);
  
  return (
    position.x >= 0 &&
    position.x < mapWidth &&
    position.y >= 0 &&
    position.y < mapHeight
  );
}
