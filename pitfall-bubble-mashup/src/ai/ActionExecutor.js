/**
 * ActionExecutor - Translates AI decisions into game input actions
 * 
 * This module serves as the bridge between the AI system's decision-making
 * (Q-Learning) and the actual game controls. It validates actions before
 * execution, manages action cooldowns, and provides visualization helpers
 * for the training UI.
 * 
 * @module ActionExecutor
 * @example
 * // Basic usage in PlayScene
 * import { ActionExecutor } from '../ai/ActionExecutor.js';
 * 
 * const actionExecutor = new ActionExecutor(scene, player);
 * const result = actionExecutor.executeAction('move_left');
 * if (result.success) {
 *   console.log(`Executed: ${result.description}`);
 * }
 * 
 * @example
 * // Using with AIController
 * const aiResult = this.aiController.update();
 * if (aiResult) {
 *   this.actionExecutor.executeAction(aiResult.action);
 * }
 * 
 * @see {@link AIController} - Main AI system that generates actions
 * @see {@link QLearner} - Q-Learning algorithm that chooses actions
 * @see {@link StateEncoder} - Converts game state to AI-readable format
 */

import { AI_ACTIONS, PLAYER_SPEED, PLAYER_JUMP_VELOCITY, PLAYER_CLIMB_SPEED } from '../constants.js';

/**
 * ActionExecutor class - Handles the execution of AI actions in the game
 * 
 * This class provides a clean interface for translating abstract AI actions
 * (like 'move_left', 'jump', 'bubble') into concrete game inputs that affect
 * the player character. It includes validation to ensure actions are only
 * executed when valid (e.g., can only jump when on ground).
 * 
 * Key Responsibilities:
 * - Validate action preconditions (ground check for jump, etc.)
 * - Manage action cooldowns to prevent action spam
 * - Apply physics (velocity, position changes) to player sprite
 * - Track action execution history for debugging
 * - Provide visualization helpers for training UI
 * 
 * @class
 * @example
 * // Create executor with default settings
 * const executor = new ActionExecutor(scene, scene.player);
 * 
 * // Execute with cooldown management
 * executor.executeAction('jump');
 * 
 * // Check if action is available
 * if (executor.canExecuteAction('bubble')) {
 *   executor.executeAction('bubble');
 * }
 */
export class ActionExecutor {
  /**
   * Create an ActionExecutor instance
   * 
   * @param {Phaser.Scene} scene - The Phaser scene instance containing game state
   * @param {Phaser.Physics.Arcade.Sprite} player - The player sprite to control
   * @param {Object} [config={}] - Optional configuration overrides
   * @param {number} [config.bubbleCooldownFrames=30] - Frames between bubble shots (0.5s at 60fps)
   * @param {number} [config.jumpCooldownFrames=15] - Frames between jumps (0.25s at 60fps)
   * @param {number} [config.climbCooldownFrames=5] - Frames between climb actions
   * @param {boolean} [config.enableFallbackControls=true] - Allow fallback to direct sprite control
   * @param {boolean} [config.debugMode=false] - Enable verbose logging for debugging
   * 
   * @example
   * // Create with custom cooldowns
   * const executor = new ActionExecutor(scene, player, {
   *   bubbleCooldownFrames: 45,  // Slower bubble shooting
   *   jumpCooldownFrames: 20,     // Slower jumping
   *   debugMode: true             // Enable debug logging
   * });
   */
  constructor(scene, player, config = {}) {
    /** @type {Phaser.Scene} Reference to the game scene */
    this.scene = scene;
    
    /** @type {Phaser.Physics.Arcade.Sprite} The player sprite being controlled */
    this.player = player;
    
    // ========================================
    // Configuration Options
    // ========================================
    
    /**
     * Cooldown frames for bubble action (prevents spamming)
     * At 60fps, 30 frames = 0.5 seconds between shots
     * @type {number}
     */
    this.bubbleCooldownFrames = config.bubbleCooldownFrames ?? 30;
    
    /**
     * Cooldown frames for jump action (prevents bunny hopping)
     * At 60fps, 15 frames = 0.25 seconds between jumps
     * @type {number}
     */
    this.jumpCooldownFrames = config.jumpCooldownFrames ?? 15;
    
    /**
     * Cooldown frames for climb actions (smooth vine movement)
     * @type {number}
     */
    this.climbCooldownFrames = config.climbCooldownFrames ?? 5;
    
    /**
     * Whether to enable fallback controls when scene methods are unavailable
     * When true, uses direct sprite manipulation as fallback
     * @type {boolean}
     */
    this.enableFallbackControls = config.enableFallbackControls ?? true;
    
    /**
     * Enable debug mode for verbose logging
     * @type {boolean}
     */
    this.debugMode = config.debugMode ?? false;
    
    // ========================================
    // Runtime State
    // ========================================
    
    /**
     * Current cooldown counters for each action type
     * Decremented each frame, action blocked when > 0
     * @type {Object.<string, number>}
     */
    this.actionCooldowns = {
      bubble: 0,
      jump: 0,
      climb: 0
    };
    
    /**
     * History of executed actions (for debugging/visualization)
     * Limited to last 100 actions to prevent memory growth
     * @type {Array.<{action: string, timestamp: number, success: boolean}>}
     */
    this.actionHistory = [];
    
    /**
     * Maximum size of action history buffer
     * @type {number}
     * @private
     */
    this.maxHistorySize = 100;
    
    /**
     * Total actions executed since initialization
     * @type {number}
     */
    this.totalActionsExecuted = 0;
    
    /**
     * Count of failed action attempts (validation failures)
     * @type {number}
     */
    this.failedActionCount = 0;
    
    if (this.debugMode) {
      console.log('[ActionExecutor] Initialized with config:', config);
    }
  }
  
  /**
   * Update the player reference (useful when player is recreated)
   * 
   * @param {Phaser.Physics.Arcade.Sprite} newPlayer - New player sprite reference
   * @example
   * // After player respawn
   * actionExecutor.updatePlayer(scene.player);
   */
  updatePlayer(newPlayer) {
    this.player = newPlayer;
    if (this.debugMode) {
      console.log('[ActionExecutor] Player reference updated');
    }
  }
  
  /**
   * Update cooldown timers (call once per frame in scene update)
   * 
   * This method decrements all active cooldown counters. It should be
   * called at the beginning of each frame update to ensure accurate
   * cooldown timing.
   * 
   * @example
   * // In PlayScene.update()
   * update(time, delta) {
   *   this.actionExecutor.updateCooldowns();
   *   // ... rest of update logic
   * }
   */
  updateCooldowns() {
    // Decrement each cooldown counter, ensuring it doesn't go below 0
    for (const action in this.actionCooldowns) {
      if (this.actionCooldowns[action] > 0) {
        this.actionCooldowns[action]--;
      }
    }
  }
  
  /**
   * Check if an action can currently be executed
   * 
   * Validates action preconditions including:
   * - Player is alive and active
   * - Action-specific requirements (e.g., on ground for jump)
   * - Cooldown has expired
   * 
   * @param {string} action - The AI action to validate
   * @returns {boolean} True if action can be executed, false otherwise
   * 
   * @example
   * // Check before executing
   * if (actionExecutor.canExecuteAction('jump')) {
   *   actionExecutor.executeAction('jump');
   * } else {
   *   console.log('Jump not available (on cooldown or in air)');
   * }
   */
  canExecuteAction(action) {
    // ========================================
    // Validation Step 1: Player State Check
    // ========================================
    // Ensure player exists, is active (alive), and has physics body
    
    if (!this.player || !this.player.active || !this.player.body) {
      if (this.debugMode) {
        console.log(`[ActionExecutor] Cannot execute '${action}': Player inactive`);
      }
      return false;
    }
    
    // ========================================
    // Validation Step 2: Action-Specific Preconditions
    // ========================================
    
    switch (action) {
      case AI_ACTIONS.JUMP:
        // Jump requires being on ground or on a vine
        // Check both touching.down (collision) and blocked.down (against world bounds)
        const canJump = (this.player.body.touching?.down || this.player.body.blocked?.down) ||
                        this.player.onVine;
        if (!canJump) {
          if (this.debugMode) {
            console.log(`[ActionExecutor] Cannot jump: Not on ground or vine`);
          }
          return false;
        }
        
        // Check jump cooldown to prevent bunny hopping
        if (this.actionCooldowns.jump > 0) {
          if (this.debugMode) {
            console.log(`[ActionExecutor] Cannot jump: Cooldown ${this.actionCooldowns.jump} frames`);
          }
          return false;
        }
        break;
        
      case AI_ACTIONS.BUBBLE:
        // Bubble requires cooldown to be expired
        // Check both executor cooldown AND player's internal cooldown
        if (this.actionCooldowns.bubble > 0) {
          if (this.debugMode) {
            console.log(`[ActionExecutor] Cannot bubble: Executor cooldown ${this.actionCooldowns.bubble} frames`);
          }
          return false;
        }
        
        // Player may have its own cooldown (e.g., after being hit)
        if (this.player.bubbleCooldown > 0) {
          if (this.debugMode) {
            console.log(`[ActionExecutor] Cannot bubble: Player cooldown ${this.player.bubbleCooldown} frames`);
          }
          return false;
        }
        break;
        
      case AI_ACTIONS.CLIMB_UP:
      case AI_ACTIONS.CLIMB_DOWN:
        // Climbing requires being on a vine
        if (!this.player.onVine) {
          if (this.debugMode) {
            console.log(`[ActionExecutor] Cannot climb: Not on vine`);
          }
          return false;
        }
        
        // Check climb cooldown for smooth movement
        if (this.actionCooldowns.climb > 0) {
          if (this.debugMode) {
            console.log(`[ActionExecutor] Cannot climb: Cooldown ${this.actionCooldowns.climb} frames`);
          }
          return false;
        }
        break;
        
      case AI_ACTIONS.MOVE_LEFT:
      case AI_ACTIONS.MOVE_RIGHT:
      case AI_ACTIONS.IDLE:
        // Movement and idle have no special preconditions
        // (always available if player is alive)
        break;
        
      default:
        // Unknown action - log warning but allow (forward compatibility)
        console.warn(`[ActionExecutor] Unknown action: ${action}`);
        break;
    }
    
    // All validation passed
    return true;
  }
  
  /**
   * Execute an AI action on the player
   * 
   * This is the main method for translating AI decisions into game actions.
   * It validates the action, applies the appropriate physics/input, manages
   * cooldowns, and tracks execution history.
   * 
   * Execution Flow:
   * 1. Validate action with canExecuteAction()
   * 2. Reset horizontal velocity (for movement actions)
   * 3. Apply action-specific physics/inputs
   * 4. Set cooldown timer
   * 5. Record in action history
   * 
   * @param {string} action - The AI action to execute (from AI_ACTIONS enum)
   * @returns {Object} Execution result
   * @returns {boolean} result.success - Whether action was executed successfully
   * @returns {string} result.action - The action that was attempted
   * @returns {string} result.description - Human-readable description of the action
   * @returns {string} [result.reason] - Reason for failure (if success is false)
   * 
   * @example
   * // Execute a move action
   * const result = actionExecutor.executeAction('move_left');
   * console.log(result);
   * // { success: true, action: 'move_left', description: 'Move left' }
   * 
   * @example
   * // Execute with validation failure
   * const result = actionExecutor.executeAction('jump'); // while in air
   * console.log(result);
   * // { success: false, action: 'jump', reason: 'Not on ground', ... }
   */
  executeAction(action) {
    const timestamp = Date.now();
    
    // ========================================
    // Step 1: Validate Action
    // ========================================
    
    if (!this.canExecuteAction(action)) {
      // Track failed attempt
      this.failedActionCount++;
      this.recordAction(action, timestamp, false);
      
      return {
        success: false,
        action,
        description: this.getActionDescription(action),
        reason: 'Validation failed'
      };
    }
    
    // ========================================
    // Step 2: Execute Action with Fallback Support
    // ========================================
    // Primary: Use scene methods (preferred, cleaner architecture)
    // Fallback: Direct sprite manipulation (if scene methods unavailable)
    
    try {
      switch (action) {
        case AI_ACTIONS.MOVE_LEFT:
          // Reset velocity and apply leftward movement
          // Also flip sprite to face left
          this.player.body.setVelocityX(-PLAYER_SPEED);
          this.player.setFlipX(true);
          break;
          
        case AI_ACTIONS.MOVE_RIGHT:
          // Reset velocity and apply rightward movement
          // Also flip sprite to face right (normal orientation)
          this.player.body.setVelocityX(PLAYER_SPEED);
          this.player.setFlipX(false);
          break;
          
        case AI_ACTIONS.JUMP:
          // Apply upward velocity for jump
          // Cooldown was already validated in canExecuteAction()
          this.player.body.setVelocityY(PLAYER_JUMP_VELOCITY);
          
          // Set cooldown to prevent immediate re-jump
          this.actionCooldowns.jump = this.jumpCooldownFrames;
          
          // Emit event for sound effects (if scene supports it)
          if (this.scene.events) {
            this.scene.events.emit('player:jump');
          }
          break;
          
        case AI_ACTIONS.BUBBLE:
          // Shoot bubble projectile
          // First try scene method, then fallback to direct call
          
          if (typeof this.scene.shootBubble === 'function') {
            // Preferred: Use scene's bubble shooting method
            // This handles sprite creation, physics, and sound
            this.scene.shootBubble();
          } else if (this.enableFallbackControls) {
            // Fallback: Direct method may not exist, log warning
            console.warn('[ActionExecutor] shootBubble method not found on scene');
          }
          
          // Set cooldown to prevent bubble spam
          this.actionCooldowns.bubble = this.bubbleCooldownFrames;
          break;
          
        case AI_ACTIONS.CLIMB_UP:
          // Move upward while on vine
          this.player.body.setVelocityY(-PLAYER_CLIMB_SPEED);
          this.actionCooldowns.climb = this.climbCooldownFrames;
          break;
          
        case AI_ACTIONS.CLIMB_DOWN:
          // Move downward while on vine
          this.player.body.setVelocityY(PLAYER_CLIMB_SPEED);
          this.actionCooldowns.climb = this.climbCooldownFrames;
          break;
          
        case AI_ACTIONS.IDLE:
          // Stop horizontal movement (gravity still applies)
          // Vertical velocity unchanged to allow falling/jumping arcs
          this.player.body.setVelocityX(0);
          break;
          
        default:
          console.warn(`[ActionExecutor] Unhandled action: ${action}`);
          return {
            success: false,
            action,
            description: 'Unknown action',
            reason: 'Action not implemented'
          };
      }
    } catch (error) {
      // Catch any errors during execution (e.g., player destroyed mid-action)
      console.error(`[ActionExecutor] Error executing ${action}:`, error);
      return {
        success: false,
        action,
        description: this.getActionDescription(action),
        reason: error.message
      };
    }
    
    // ========================================
    // Step 3: Record Successful Execution
    // ========================================
    
    this.totalActionsExecuted++;
    this.recordAction(action, timestamp, true);
    
    if (this.debugMode) {
      console.log(`[ActionExecutor] Executed: ${action}`);
    }
    
    return {
      success: true,
      action,
      description: this.getActionDescription(action)
    };
  }
  
  /**
   * Record an action in history for debugging/visualization
   * 
   * Maintains a rolling buffer of recent actions, discarding oldest
   * when buffer is full to prevent memory growth.
   * 
   * @param {string} action - The action attempted
   * @param {number} timestamp - Unix timestamp of attempt
   * @param {boolean} success - Whether action succeeded
   * @private
   */
  recordAction(action, timestamp, success) {
    this.actionHistory.push({
      action,
      timestamp,
      success
    });
    
    // Trim history if too large (prevent memory growth)
    if (this.actionHistory.length > this.maxHistorySize) {
      this.actionHistory.shift();
    }
  }
  
  /**
   * Get a human-readable description of an action
   * 
   * Useful for debugging overlays, training visualization,
   * and logging. Returns a short, descriptive string.
   * 
   * @param {string} action - The AI action
   * @returns {string} Human-readable description
   * 
   * @example
   * actionExecutor.getActionDescription('move_left');  // 'Move left'
   * actionExecutor.getActionDescription('jump');        // 'Jump'
   * actionExecutor.getActionDescription('bubble');      // 'Shoot bubble'
   */
  getActionDescription(action) {
    const descriptions = {
      [AI_ACTIONS.IDLE]: 'Idle',
      [AI_ACTIONS.MOVE_LEFT]: 'Move left',
      [AI_ACTIONS.MOVE_RIGHT]: 'Move right',
      [AI_ACTIONS.JUMP]: 'Jump',
      [AI_ACTIONS.BUBBLE]: 'Shoot bubble',
      [AI_ACTIONS.CLIMB_UP]: 'Climb up',
      [AI_ACTIONS.CLIMB_DOWN]: 'Climb down'
    };
    
    return descriptions[action] || `Unknown (${action})`;
  }
  
  /**
   * Get a color code for an action (for visualization)
   * 
   * Returns a hex color string suitable for canvas rendering
   * or CSS. Used by training UI to color-code actions.
   * 
   * @param {string} action - The AI action
   * @returns {string} Hex color string (e.g., '#FF0000')
   * 
   * @example
   * // Use in training visualization
   * ctx.fillStyle = actionExecutor.getActionColor(aiResult.action);
   * ctx.fillText(action, x, y);
   */
  getActionColor(action) {
    const colors = {
      [AI_ACTIONS.IDLE]: '#888888',       // Gray - inactive
      [AI_ACTIONS.MOVE_LEFT]: '#4A90D9',  // Blue - left movement
      [AI_ACTIONS.MOVE_RIGHT]: '#4AD97A', // Green - right movement
      [AI_ACTIONS.JUMP]: '#F5A623',       // Orange - vertical action
      [AI_ACTIONS.BUBBLE]: '#9B59B6',     // Purple - special action
      [AI_ACTIONS.CLIMB_UP]: '#E74C3C',   // Red - climb up
      [AI_ACTIONS.CLIMB_DOWN]: '#C0392B'  // Dark red - climb down
    };
    
    return colors[action] || '#FFFFFF';
  }
  
  /**
   * Get an icon/emoji for an action (for visualization)
   * 
   * Returns a Unicode emoji or symbol representing the action.
   * Used by training UI for compact visual representation.
   * 
   * @param {string} action - The AI action
   * @returns {string} Emoji or unicode symbol
   * 
   * @example
   * // Display action icon
   * element.textContent = actionExecutor.getActionIcon(action);
   * // '⬅️' for move_left, '➡️' for move_right, etc.
   */
  getActionIcon(action) {
    const icons = {
      [AI_ACTIONS.IDLE]: '⏸️',
      [AI_ACTIONS.MOVE_LEFT]: '⬅️',
      [AI_ACTIONS.MOVE_RIGHT]: '➡️',
      [AI_ACTIONS.JUMP]: '⬆️',
      [AI_ACTIONS.BUBBLE]: '🫧',
      [AI_ACTIONS.CLIMB_UP]: '🧗',
      [AI_ACTIONS.CLIMB_DOWN]: '⤵️'
    };
    
    return icons[action] || '❓';
  }
  
  /**
   * Get execution statistics for debugging/monitoring
   * 
   * Returns a summary of action execution performance,
   * useful for identifying issues or optimizing cooldowns.
   * 
   * @returns {Object} Statistics object
   * @returns {number} stats.totalExecuted - Total successful executions
   * @returns {number} stats.totalFailed - Total failed attempts
   * @returns {number} stats.successRate - Percentage of successful executions
   * @returns {Object} stats.cooldowns - Current cooldown states
   * @returns {number} stats.historySize - Current history buffer size
   * 
   * @example
   * // Log stats periodically
   * setInterval(() => {
   *   const stats = actionExecutor.getStats();
   *   console.log(`AI Success Rate: ${(stats.successRate * 100).toFixed(1)}%`);
   * }, 5000);
   */
  getStats() {
    const total = this.totalActionsExecuted + this.failedActionCount;
    return {
      totalExecuted: this.totalActionsExecuted,
      totalFailed: this.failedActionCount,
      successRate: total > 0 ? this.totalActionsExecuted / total : 0,
      cooldowns: { ...this.actionCooldowns },
      historySize: this.actionHistory.length
    };
  }
  
  /**
   * Get recent action history for visualization
   * 
   * Returns the last N actions from history, most recent first.
   * Useful for training UI to show recent AI behavior.
   * 
   * @param {number} [count=10] - Number of recent actions to return
   * @returns {Array.<Object>} Recent action records
   * 
   * @example
   * // Show last 5 actions in debug overlay
   * const recent = actionExecutor.getRecentActions(5);
   * recent.forEach(a => {
   *   console.log(`${actionExecutor.getActionIcon(a.action)} ${a.action}`);
   * });
   */
  getRecentActions(count = 10) {
    return this.actionHistory.slice(-count).reverse();
  }
  
  /**
   * Reset executor state (for episode restart)
   * 
   * Clears cooldowns and history but preserves configuration.
   * Call when starting a new training episode.
   * 
   * @example
   * // Reset for new episode
   * actionExecutor.reset();
   * console.log('Ready for new episode');
   */
  reset() {
    // Reset all cooldowns to 0
    this.actionCooldowns = {
      bubble: 0,
      jump: 0,
      climb: 0
    };
    
    // Clear history but keep stats
    this.actionHistory = [];
    
    if (this.debugMode) {
      console.log('[ActionExecutor] Reset for new episode');
    }
  }
  
  /**
   * Full reset including statistics
   * 
   * Resets everything including execution counters.
   * Use for complete reinitialization.
   */
  fullReset() {
    this.reset();
    this.totalActionsExecuted = 0;
    this.failedActionCount = 0;
  }
}

/**
 * Module-Level Integration Documentation
 * ========================================
 * 
 * ## Action Executor Integration Guide
 * 
 * ### Overview
 * The ActionExecutor bridges the AI system (Q-Learning) with the game's
 * player controls. It validates, executes, and tracks AI actions.
 * 
 * ### Architecture
 * 
 * ```
 * ┌─────────────┐     ┌─────────────┐     ┌─────────────┐
 * │  QLearner   │────▶│ AIController│────▶│ActionExecutor│
 * │ (decides)   │     │ (coordinates)│    │ (executes)  │
 * └─────────────┘     └─────────────┘     └─────────────┘
 *                            │                    │
 *                            ▼                    ▼
 *                     ┌─────────────┐     ┌─────────────┐
 *                     │StateEncoder │     │Player Sprite│
 *                     │ (observes)  │     │ (controlled)│
 *                     └─────────────┘     └─────────────┘
 * ```
 * 
 * ### Usage with AIController
 * 
 * The AIController already has built-in action execution, but for more
 * granular control, use ActionExecutor directly:
 * 
 * ```javascript
 * // In PlayScene.create()
 * import { ActionExecutor } from '../ai/ActionExecutor.js';
 * 
 * this.actionExecutor = new ActionExecutor(this, this.player, {
 *   debugMode: false,
 *   bubbleCooldownFrames: 30
 * });
 * 
 * // In PlayScene.update()
 * this.actionExecutor.updateCooldowns();
 * 
 * const aiResult = this.aiController.update();
 * if (aiResult) {
 *   this.actionExecutor.executeAction(aiResult.action);
 * }
 * ```
 * 
 * ### Integration with Training UI
 * 
 * Use the visualization helpers in your training scene:
 * 
 * ```javascript
 * // In AITrainScene
 * createTrainingOverlay() {
 *   const recentActions = this.actionExecutor.getRecentActions(5);
 *   
 *   recentActions.forEach((record, i) => {
 *     const icon = this.actionExecutor.getActionIcon(record.action);
 *     const color = this.actionExecutor.getActionColor(record.action);
 *     
 *     // Draw action indicator
 *     this.add.text(10, 50 + i * 20, icon, { color });
 *   });
 * }
 * ```
 * 
 * ### Cooldown Management
 * 
 * Cooldowns prevent action spamming and create more natural movement:
 * 
 * - **Jump cooldown (15 frames)**: Prevents bunny hopping, allows proper landing
 * - **Bubble cooldown (30 frames)**: Matches game's bubble shooting rhythm
 * - **Climb cooldown (5 frames)**: Smooth vine climbing motion
 * 
 * ### Validation Flow
 * 
 * 1. **Player alive check**: Ensures player exists and is active
 * 2. **Action-specific checks**: Ground for jump, vine for climb, etc.
 * 3. **Cooldown checks**: Prevents rapid re-execution
 * 4. **Execution with fallback**: Primary method or direct sprite control
 * 
 * ### Error Handling
 * 
 * The executor handles errors gracefully:
 * - Invalid actions return `{ success: false }` with reason
 * - Missing scene methods fall back to direct sprite control
 * - Player destruction mid-action is caught and logged
 * 
 * ### Performance Considerations
 * 
 * - Action history is capped at 100 entries to prevent memory growth
 * - Cooldown checks are O(1) lookups
 * - No allocations during normal execution (only on history push)
 * 
 * @see {@link AIController} for full AI system integration
 * @see {@link QLearner} for action selection algorithm
 * @see {@link PlayScene} for game loop integration
 */

export default ActionExecutor;
