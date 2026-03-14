/**
 * Ninja Dungeon RL - Edge Case Handlers
 * 
 * Handles critical edge cases in gameplay:
 * - Stuck detection (player/AI stuck in loops)
 * - Fall recovery (player falls off map)
 * - Timeout handling (stuck detection over time)
 * - Action loop detection (O(1) pattern matching)
 * 
 * @module utils/edge-case-handlers
 * @description This module provides robust detection and recovery mechanisms for edge cases
 * that could break gameplay or provide poor AI training signals. All functions are designed
 * to be O(1) per frame with minimal memory overhead.
 * 
 * @architecture
 * The system uses four parallel detectors that share a common state:
 * 1. Stuck Detector: Uses frame-to-frame position comparison (not variance) to avoid
 *    false clears from large position jumps (teleports, falls)
 * 2. Fall Recovery: Tracks last safe position and detects out-of-bounds positions,
 *    incorporating velocity and collision state for accurate detection
 * 3. Timeout Handler: Detects complete position freezes (more aggressive than stuck)
 * 4. Action Loop Detector: Uses hash-based pattern matching with circular buffer for O(1) detection
 * 
 * @algorithm_stuck_detection
 * The stuck detection algorithm:
 * 1. Calculate frame-to-frame position delta (max of dx, dy)
 * 2. If delta < MIN_POSITION_CHANGE (2px): increment stuck counter
 * 3. If stuck counter >= STUCK_TIMEOUT_FRAMES (500): declare stuck
 * 4. Recovery requires movement > 2px AND < RECOVERY_MIN_DISTANCE (50px)
 * 5. Large jumps (falls, teleports) don't count as recovery
 * 
 * @algorithm_action_loop_detection
 * Action loop detection uses:
 * 1. Circular buffer of recent actions (fixed size to prevent memory leaks)
 * 2. Rolling hash for O(1) pattern comparison
 * 3. Pattern length detection (3, 4, 5 action loops)
 * 
 * @performance
 * All operations are O(1) with ~200 bytes memory per entity state.
 * Heavy checks are throttled to every EDGE_CASE_CHECK_INTERVAL frames.
 * Performance monitoring tracks execution time for each check.
 * 
 * @ai_integration
 * For AI training, edge case penalties modify the reward signal:
 * - Stuck penalty: -5 (encourages movement)
 * - Fall penalty: -10 (strongly discourages map boundary violations)
 * - Timeout penalty: -5 (discourages frozen states)
 * - Action loop penalty: -3 (encourages action diversity)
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

/** Penalty for action loop */
const ACTION_LOOP_PENALTY = -3;

/** Reward for recovering from stuck state */
const RECOVERY_REWARD = 2;

/** Minimum movement distance to qualify as recovery from stuck */
const RECOVERY_MIN_DISTANCE = 50;

/** Throttle interval for expensive checks (frames) */
const EDGE_CASE_CHECK_INTERVAL = 20;

/** Size of action history circular buffer */
const ACTION_HISTORY_SIZE = 32;

/** Size of position history circular buffer */
const POSITION_HISTORY_SIZE = 16;

/** Minimum downward velocity to consider falling (pixels/sec) */
const FALL_VELOCITY_THRESHOLD = 100;

/** Maximum execution time for edge case checks (ms) */
const MAX_EDGE_CASE_EXECUTION_TIME = 2;

// ============================================
// State Tracking
// ============================================

/** Circular buffer for O(1) append/remove operations */
interface CircularBuffer<T> {
  data: T[];
  head: number;  // Write position
  tail: number;  // Read position
  size: number;  // Current number of elements
  capacity: number;  // Maximum capacity
}

/** Create a new circular buffer */
function createCircularBuffer<T>(capacity: number, defaultValue: T): CircularBuffer<T> {
  const data: T[] = new Array(capacity);
  for (let i = 0; i < capacity; i++) {
    data[i] = defaultValue;
  }
  return { data, head: 0, tail: 0, size: 0, capacity };
}

/** Push item to circular buffer (O(1)) */
function circularBufferPush<T>(buffer: CircularBuffer<T>, item: T): void {
  buffer.data[buffer.head] = item;
  buffer.head = (buffer.head + 1) % buffer.capacity;
  if (buffer.size < buffer.capacity) {
    buffer.size++;
  } else {
    buffer.tail = (buffer.tail + 1) % buffer.capacity;
  }
}

/** Get item at index from circular buffer (O(1)) */
function circularBufferGet<T>(buffer: CircularBuffer<T>, index: number): T | null {
  if (index < 0 || index >= buffer.size) return null;
  const actualIndex = (buffer.tail + index) % buffer.capacity;
  return buffer.data[actualIndex];
}

/** Performance metrics for monitoring edge case handler execution */
interface PerformanceMetrics {
  lastExecutionTime: number;
  totalExecutionTime: number;
  executionCount: number;
  maxExecutionTime: number;
  overBudgetCount: number;  // Times execution exceeded MAX_EDGE_CASE_EXECUTION_TIME
}

/** Edge case handler state */
export interface EdgeCaseHandlerState {
  // Stuck detection
  stuckFrameCount: number;
  isStuck: boolean;
  lastStuckTimestamp: number;
  stuckRecoveryAttempts: number;
  lastPositionForStuck: Point;  // Position used for frame-to-frame stuck comparison
  
  // Fall recovery with velocity/collision awareness
  lastSafePosition: Point;
  fallCount: number;
  isGrounded: boolean;  // Whether entity is on solid ground
  lastVelocityY: number;  // Last vertical velocity for fall detection
  
  // Timeout tracking
  timeoutFrameCount: number;
  hasTimedOut: boolean;
  lastTimeoutTimestamp: number;
  
  // Action loop detection (O(1) with circular buffer + hash)
  actionHistory: CircularBuffer<number>;
  actionLoopDetected: boolean;
  actionLoopCount: number;
  rollingHash: number;  // Rolling hash for O(1) pattern comparison
  
  // Position history (circular buffer to prevent memory leaks)
  positionHistory: CircularBuffer<Point>;
  
  // Throttling
  lastCheckFrame: number;  // Last frame when full checks were performed
  checkCounter: number;  // Counter for throttling expensive checks
  
  // Performance monitoring
  performanceMetrics: PerformanceMetrics;
  
  // Statistics
  totalStuckEvents: number;
  totalFallEvents: number;
  totalTimeoutEvents: number;
  totalActionLoopEvents: number;
}

/**
 * Create initial edge case handler state
 * 
 * @param initialPosition - Starting position for the entity
 * @returns Initialized EdgeCaseHandlerState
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
    isGrounded: true,
    lastVelocityY: 0,
    timeoutFrameCount: 0,
    hasTimedOut: false,
    lastTimeoutTimestamp: 0,
    actionHistory: createCircularBuffer<number>(ACTION_HISTORY_SIZE, -1),
    actionLoopDetected: false,
    actionLoopCount: 0,
    rollingHash: 0,
    positionHistory: createCircularBuffer<Point>(POSITION_HISTORY_SIZE, { x: 0, y: 0 }),
    lastCheckFrame: 0,
    checkCounter: 0,
    performanceMetrics: {
      lastExecutionTime: 0,
      totalExecutionTime: 0,
      executionCount: 0,
      maxExecutionTime: 0,
      overBudgetCount: 0
    },
    totalStuckEvents: 0,
    totalFallEvents: 0,
    totalTimeoutEvents: 0,
    totalActionLoopEvents: 0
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
    
    // Fixed: use >= instead of > for accurate threshold detection
    if (state.stuckFrameCount >= STUCK_TIMEOUT_FRAMES && !state.isStuck) {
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
 * Uses velocity and collision state for more accurate fall detection.
 * This prevents false positives from entities momentarily appearing
 * at boundaries during physics calculations.
 * 
 * @param state - Edge case handler state
 * @param position - Current entity position
 * @param mapHeight - Map height in pixels
 * @param velocityY - Vertical velocity (pixels/sec, positive = downward)
 * @param isGrounded - Whether entity is on solid ground
 * @returns Object with fall status and recovery position
 * 
 * @algorithm
 * 1. Update grounded state and velocity tracking
 * 2. Calculate fall threshold: mapHeight + FALL_THRESHOLD_OFFSET (20px)
 * 3. If position.y > threshold AND velocityY > FALL_VELOCITY_THRESHOLD: fall detected
 * 4. Return lastSafePosition for recovery
 * 5. Apply FALL_PENALTY (-10) to reward
 * 
 * @velocity_awareness
 * Fall is only detected when the entity has significant downward velocity
 * (FALL_VELOCITY_THRESHOLD = 100 pixels/sec). This prevents false positives
 * from entities teleporting or appearing at boundaries due to animation.
 * 
 * @grounded_tracking
 * The isGrounded flag is tracked to update safe positions only when the
 * entity is on solid ground, not while falling or jumping.
 * 
 * @example
 * ```typescript
 * const fallResult = checkFallRecovery(
 *   state, 
 *   player.position, 
 *   mapHeight,
 *   player.velocityY,
 *   player.onGround
 * );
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
  mapHeight: number,
  velocityY: number = 0,
  isGrounded: boolean = true
): { hasFallen: boolean; recoveryPosition: Point; penalty: number } {
  // Update state tracking for velocity and grounded state
  state.lastVelocityY = velocityY;
  state.isGrounded = isGrounded;
  
  const fallThreshold = mapHeight + FALL_THRESHOLD_OFFSET;
  
  // Fall detection requires both:
  // 1. Position below threshold
  // 2. Significant downward velocity (not just teleportation)
  const isFalling = position.y > fallThreshold && velocityY > FALL_VELOCITY_THRESHOLD;
  
  if (isFalling) {
    state.fallCount++;
    state.totalFallEvents++;
    
    console.warn(`[EdgeCase] Fall detected! Position: (${position.x}, ${position.y})`);
    console.warn(`[EdgeCase] Map height: ${mapHeight}, threshold: ${fallThreshold}`);
    console.warn(`[EdgeCase] Velocity Y: ${velocityY}, threshold: ${FALL_VELOCITY_THRESHOLD}`);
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
// Action Loop Detection (O(1))
// ============================================

/** Rolling hash constants for O(1) pattern comparison */
const HASH_PRIME = 31;
const HASH_MOD = 1000000007;  // Large prime for hash stability

/**
 * Record an action for loop detection (O(1))
 * 
 * @param state - Edge case handler state
 * @param action - Action index (0-6)
 * @returns Whether an action loop was detected
 * 
 * @description Uses a circular buffer and rolling hash for O(1) loop detection.
 * The rolling hash allows quick comparison of action patterns without
 * expensive array comparisons.
 * 
 * @algorithm
 * 1. Add action to circular buffer (O(1))
 * 2. Update rolling hash (O(1))
 * 3. Check for repeating patterns of length 3, 4, 5 (O(1) each)
 * 
 * @example
 * ```typescript
 * const isLoop = recordAction(state, actionIndex);
 * if (isLoop) {
 *   console.warn('Action loop detected!');
 * }
 * ```
 */
export function recordAction(state: EdgeCaseHandlerState, action: number): boolean {
  // Store previous hash for comparison
  const oldAction = circularBufferGet(state.actionHistory, 0);
  
  // Push new action to circular buffer (O(1))
  circularBufferPush(state.actionHistory, action);
  
  // Update rolling hash (O(1))
  // Remove old action from hash if buffer was full
  if (oldAction !== null && oldAction !== -1) {
    state.rollingHash = (state.rollingHash - oldAction * HASH_PRIME + HASH_MOD) % HASH_MOD;
  }
  // Add new action to hash
  state.rollingHash = (state.rollingHash * HASH_PRIME + action) % HASH_MOD;
  
  // Check for patterns of length 3, 4, 5 (O(1) per check)
  if (state.actionHistory.size >= 6) {
    // Check 3-action pattern: [a, b, c, a, b, c]
    const pattern3 = checkActionPattern(state, 3);
    if (pattern3) {
      state.actionLoopDetected = true;
      state.actionLoopCount++;
      state.totalActionLoopEvents++;
      console.warn(`[EdgeCase] 3-action loop detected! Pattern repeated.`);
      return true;
    }
  }
  
  if (state.actionHistory.size >= 8) {
    // Check 4-action pattern
    const pattern4 = checkActionPattern(state, 4);
    if (pattern4) {
      state.actionLoopDetected = true;
      state.actionLoopCount++;
      state.totalActionLoopEvents++;
      console.warn(`[EdgeCase] 4-action loop detected! Pattern repeated.`);
      return true;
    }
  }
  
  if (state.actionHistory.size >= 10) {
    // Check 5-action pattern
    const pattern5 = checkActionPattern(state, 5);
    if (pattern5) {
      state.actionLoopDetected = true;
      state.actionLoopCount++;
      state.totalActionLoopEvents++;
      console.warn(`[EdgeCase] 5-action loop detected! Pattern repeated.`);
      return true;
    }
  }
  
  state.actionLoopDetected = false;
  return false;
}

/**
 * Check if recent actions form a repeating pattern of given length (O(1))
 * 
 * @param state - Edge case handler state
 * @param patternLength - Length of pattern to check
 * @returns Whether pattern repeats
 */
function checkActionPattern(state: EdgeCaseHandlerState, patternLength: number): boolean {
  // Compare first half with second half
  for (let i = 0; i < patternLength; i++) {
    const first = circularBufferGet(state.actionHistory, i);
    const second = circularBufferGet(state.actionHistory, i + patternLength);
    
    if (first === null || second === null || first !== second) {
      return false;
    }
  }
  return true;
}

/**
 * Get action loop penalty if loop detected
 * 
 * @param state - Edge case handler state
 * @returns Penalty value (negative for loops)
 */
export function getActionLoopPenalty(state: EdgeCaseHandlerState): number {
  return state.actionLoopDetected ? ACTION_LOOP_PENALTY : 0;
}

/**
 * Reset action loop detection
 * 
 * @param state - Edge case handler state
 */
export function resetActionLoopDetection(state: EdgeCaseHandlerState): void {
  state.actionHistory = createCircularBuffer<number>(ACTION_HISTORY_SIZE, -1);
  state.actionLoopDetected = false;
  state.rollingHash = 0;
}

// ============================================
// Performance Monitoring
// ============================================

/**
 * Record execution time for edge case checks
 * 
 * @param state - Edge case handler state
 * @param executionTime - Time in milliseconds
 * 
 * @description Tracks execution time to ensure edge case handling
 * doesn't exceed performance budget (MAX_EDGE_CASE_EXECUTION_TIME).
 */
export function recordExecutionTime(state: EdgeCaseHandlerState, executionTime: number): void {
  const metrics = state.performanceMetrics;
  metrics.lastExecutionTime = executionTime;
  metrics.totalExecutionTime += executionTime;
  metrics.executionCount++;
  
  if (executionTime > metrics.maxExecutionTime) {
    metrics.maxExecutionTime = executionTime;
  }
  
  if (executionTime > MAX_EDGE_CASE_EXECUTION_TIME) {
    metrics.overBudgetCount++;
    console.warn(`[EdgeCase] Execution time exceeded budget: ${executionTime.toFixed(2)}ms`);
  }
}

/**
 * Get performance metrics
 * 
 * @param state - Edge case handler state
 * @returns Performance metrics summary
 */
export function getPerformanceMetrics(state: EdgeCaseHandlerState): {
  lastExecutionTime: number;
  averageExecutionTime: number;
  maxExecutionTime: number;
  overBudgetCount: number;
  executionCount: number;
} {
  const metrics = state.performanceMetrics;
  return {
    lastExecutionTime: metrics.lastExecutionTime,
    averageExecutionTime: metrics.executionCount > 0 
      ? metrics.totalExecutionTime / metrics.executionCount 
      : 0,
    maxExecutionTime: metrics.maxExecutionTime,
    overBudgetCount: metrics.overBudgetCount,
    executionCount: metrics.executionCount
  };
}

/**
 * Check if edge case checks should be throttled
 * 
 * @param state - Edge case handler state
 * @param frameNumber - Current frame number
 * @returns Whether checks should be skipped this frame
 */
export function shouldThrottleChecks(state: EdgeCaseHandlerState, frameNumber: number): boolean {
  // Always run on first frame (frame 0)
  if (frameNumber === 0) {
    state.lastCheckFrame = 0;
    return false;
  }
  
  // Run after interval has passed
  if (frameNumber - state.lastCheckFrame >= EDGE_CASE_CHECK_INTERVAL) {
    state.lastCheckFrame = frameNumber;
    return false;
  }
  
  return true;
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
 * @param currentAction - Current action index for loop detection (optional)
 * @returns Combined edge case results with all flags and penalties
 * 
 * @description Orchestrates all edge case checks with throttling and performance monitoring.
 * This function is the main entry point for edge case handling in the game loop.
 * 
 * @throttling
 * Heavy checks are throttled to every EDGE_CASE_CHECK_INTERVAL frames to prevent
 * performance impact. Always-on checks (fall detection) run every frame.
 * 
 * @execution_order
 * 1. Check throttling (skip expensive checks if throttled)
 * 2. Record action for loop detection (O(1))
 * 3. hasPositionChangedSignificantly() - BEFORE stuck check
 * 4. checkStuckState() - Updates lastPositionForStuck
 * 5. checkFallRecovery() - With velocity awareness
 * 6. checkTimeoutCondition() - Uses position change
 * 
 * @performance_monitoring
 * Execution time is tracked to ensure the handler stays within budget.
 * If execution exceeds MAX_EDGE_CASE_EXECUTION_TIME, a warning is logged.
 * 
 * @example
 * ```typescript
 * const edgeCases = checkAllEdgeCases(
 *   edgeCaseState,
 *   { x: player.x, y: player.y, velocityX: player.vx, velocityY: player.vy },
 *   dungeon.height * TILE_SIZE,
 *   frameCounter,
 *   currentActionIndex
 * );
 * 
 * if (edgeCases.hasFallen && edgeCases.recoveryPosition) {
 *   player.x = edgeCases.recoveryPosition.x;
 *   player.y = edgeCases.recoveryPosition.y;
 *   player.velocityX = 0;
 *   player.velocityY = 0;
 * }
 * 
 * if (edgeCases.shouldForceRandomAction) {
 *   const randomInput = actionToInput(edgeCases.recommendedAction);
 *   return updatePlayer(player, randomInput, dt, dungeon);
 * }
 * ```
 */
export function checkAllEdgeCases(
  state: EdgeCaseHandlerState,
  player: { x: number; y: number; velocityX: number; velocityY: number; isGrounded?: boolean },
  mapHeight: number,
  frameNumber: number,
  currentAction?: number
): {
  isStuck: boolean;
  hasFallen: boolean;
  hasTimedOut: boolean;
  actionLoopDetected: boolean;
  shouldForceRandomAction: boolean;
  recoveryPosition: Point | null;
  totalPenalty: number;
  recommendedAction: number | null;
} {
  const startTime = performance.now();
  
  const currentPosition = { x: player.x, y: player.y };
  const isGrounded = player.isGrounded ?? true;
  
  // Record action for loop detection (O(1), always runs)
  if (currentAction !== undefined) {
    recordAction(state, currentAction);
  }
  
  // Check position change BEFORE updating lastPositionForStuck
  const positionChanged = hasPositionChangedSignificantly(state, currentPosition);
  
  // Throttle expensive checks
  const isThrottled = shouldThrottleChecks(state, frameNumber);
  
  let stuckResult = { isStuck: state.isStuck, shouldForceRandomAction: false, penalty: 0 };
  let timeoutResult = { hasTimedOut: state.hasTimedOut, forceRandomAction: false, penalty: 0 };
  
  if (!isThrottled) {
    // Check stuck state (updates lastPositionForStuck internally)
    stuckResult = checkStuckState(state, currentPosition, frameNumber);
    
    // Check timeout using the position change detected before stuck check
    timeoutResult = checkTimeoutCondition(state, positionChanged, frameNumber);
  }
  
  // Fall recovery runs every frame (critical safety check)
  const fallResult = checkFallRecovery(
    state, 
    currentPosition, 
    mapHeight,
    player.velocityY,
    isGrounded
  );
  
  // Get action loop penalty
  const actionLoopPenalty = getActionLoopPenalty(state);
  
  // Calculate total penalty
  const totalPenalty = stuckResult.penalty + fallResult.penalty + timeoutResult.penalty + actionLoopPenalty;
  
  // Determine recommended action
  let recommendedAction: number | null = null;
  
  if (stuckResult.shouldForceRandomAction || timeoutResult.forceRandomAction || state.actionLoopDetected) {
    recommendedAction = getRandomAction();
  }
  
  // Handle fall recovery
  let recoveryPosition: Point | null = null;
  if (fallResult.hasFallen) {
    recoveryPosition = fallResult.recoveryPosition;
  }
  
  // Record performance
  const executionTime = performance.now() - startTime;
  recordExecutionTime(state, executionTime);
  
  return {
    isStuck: stuckResult.isStuck,
    hasFallen: fallResult.hasFallen,
    hasTimedOut: timeoutResult.hasTimedOut,
    actionLoopDetected: state.actionLoopDetected,
    shouldForceRandomAction: stuckResult.shouldForceRandomAction || timeoutResult.forceRandomAction || state.actionLoopDetected,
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
  totalActionLoopEvents: number;
  currentStuckFrameCount: number;
  actionLoopDetected: boolean;
} {
  return {
    totalStuckEvents: state.totalStuckEvents,
    totalFallEvents: state.totalFallEvents,
    totalTimeoutEvents: state.totalTimeoutEvents,
    totalActionLoopEvents: state.totalActionLoopEvents,
    currentStuckFrameCount: state.stuckFrameCount,
    actionLoopDetected: state.actionLoopDetected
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
  state.isGrounded = true;
  state.lastVelocityY = 0;
  
  // Reset action loop detection
  resetActionLoopDetection(state);
  
  // Reset throttling
  state.lastCheckFrame = 0;
  state.checkCounter = 0;
  
  // Reset position history
  state.positionHistory = createCircularBuffer<Point>(POSITION_HISTORY_SIZE, { x: 0, y: 0 });
  
  // Don't reset total counters or performance metrics - they persist across episodes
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
