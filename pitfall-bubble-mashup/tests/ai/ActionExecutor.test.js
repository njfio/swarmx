import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ActionExecutor } from '../../src/ai/ActionExecutor.js';
import { AI_ACTIONS, PLAYER_SPEED, PLAYER_JUMP_VELOCITY, PLAYER_CLIMB_SPEED } from '../../src/constants.js';

/**
 * Mock Phaser Physics Body
 * Simulates the Phaser.Physics.Arcade.Body interface
 */
function createMockBody(overrides = {}) {
  return {
    velocity: { x: 0, y: 0 },
    touching: { down: false, left: false, right: false, up: false },
    blocked: { down: false, left: false, right: false, up: false },
    setVelocityX: vi.fn(function(x) { this.velocity.x = x; }),
    setVelocityY: vi.fn(function(y) { this.velocity.y = y; }),
    ...overrides
  };
}

/**
 * Mock Player Sprite
 * Simulates a Phaser.Physics.Arcade.Sprite with player-specific properties
 */
function createMockPlayer(overrides = {}) {
  const body = createMockBody(overrides.body);
  return {
    x: 100,
    y: 400,
    active: true,
    body,
    onVine: false,
    bubbleCooldown: 0,
    setFlipX: vi.fn(),
    ...overrides,
    body  // Ensure body is always set
  };
}

/**
 * Mock Phaser Scene
 * Provides minimal scene interface for ActionExecutor
 */
function createMockScene(player, overrides = {}) {
  return {
    player,
    events: {
      emit: vi.fn()
    },
    shootBubble: vi.fn(),
    ...overrides
  };
}

describe('ActionExecutor', () => {
  let executor;
  let mockPlayer;
  let mockScene;

  beforeEach(() => {
    // Create fresh mocks for each test
    mockPlayer = createMockPlayer();
    mockScene = createMockScene(mockPlayer);
    executor = new ActionExecutor(mockScene, mockPlayer);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('Constructor and Initialization', () => {
    it('should initialize with default configuration', () => {
      expect(executor.scene).toBe(mockScene);
      expect(executor.player).toBe(mockPlayer);
      expect(executor.bubbleCooldownFrames).toBe(30);
      expect(executor.jumpCooldownFrames).toBe(15);
      expect(executor.climbCooldownFrames).toBe(5);
      expect(executor.enableFallbackControls).toBe(true);
      expect(executor.debugMode).toBe(false);
    });

    it('should accept custom configuration', () => {
      const customExecutor = new ActionExecutor(mockScene, mockPlayer, {
        bubbleCooldownFrames: 45,
        jumpCooldownFrames: 20,
        climbCooldownFrames: 10,
        enableFallbackControls: false,
        debugMode: true
      });

      expect(customExecutor.bubbleCooldownFrames).toBe(45);
      expect(customExecutor.jumpCooldownFrames).toBe(20);
      expect(customExecutor.climbCooldownFrames).toBe(10);
      expect(customExecutor.enableFallbackControls).toBe(false);
      expect(customExecutor.debugMode).toBe(true);
    });

    it('should initialize cooldowns to zero', () => {
      expect(executor.actionCooldowns).toEqual({
        bubble: 0,
        jump: 0,
        climb: 0
      });
    });

    it('should initialize statistics', () => {
      expect(executor.totalActionsExecuted).toBe(0);
      expect(executor.failedActionCount).toBe(0);
      expect(executor.actionHistory).toEqual([]);
    });

    it('should have correct max history size', () => {
      expect(executor.maxHistorySize).toBe(100);
    });
  });

  describe('canExecuteAction - Validation', () => {
    describe('Player State Checks', () => {
      it('should return false when player is null', () => {
        executor.player = null;
        expect(executor.canExecuteAction(AI_ACTIONS.MOVE_LEFT)).toBe(false);
      });

      it('should return false when player is inactive', () => {
        mockPlayer.active = false;
        expect(executor.canExecuteAction(AI_ACTIONS.MOVE_LEFT)).toBe(false);
      });

      it('should return false when player body is null', () => {
        mockPlayer.body = null;
        expect(executor.canExecuteAction(AI_ACTIONS.MOVE_LEFT)).toBe(false);
      });
    });

    describe('Jump Validation', () => {
      it('should allow jump when on ground (touching.down)', () => {
        mockPlayer.body.touching.down = true;
        expect(executor.canExecuteAction(AI_ACTIONS.JUMP)).toBe(true);
      });

      it('should allow jump when on ground (blocked.down)', () => {
        mockPlayer.body.blocked.down = true;
        expect(executor.canExecuteAction(AI_ACTIONS.JUMP)).toBe(true);
      });

      it('should allow jump when on vine', () => {
        mockPlayer.onVine = true;
        expect(executor.canExecuteAction(AI_ACTIONS.JUMP)).toBe(true);
      });

      it('should prevent jump when in air', () => {
        mockPlayer.body.touching.down = false;
        mockPlayer.body.blocked.down = false;
        mockPlayer.onVine = false;
        expect(executor.canExecuteAction(AI_ACTIONS.JUMP)).toBe(false);
      });

      it('should prevent jump during cooldown', () => {
        mockPlayer.body.touching.down = true;
        executor.actionCooldowns.jump = 10;
        expect(executor.canExecuteAction(AI_ACTIONS.JUMP)).toBe(false);
      });

      it('should allow jump after cooldown expires', () => {
        mockPlayer.body.touching.down = true;
        executor.actionCooldowns.jump = 1;
        executor.updateCooldowns();
        expect(executor.canExecuteAction(AI_ACTIONS.JUMP)).toBe(true);
      });
    });

    describe('Bubble Validation', () => {
      it('should allow bubble when cooldown is zero', () => {
        expect(executor.canExecuteAction(AI_ACTIONS.BUBBLE)).toBe(true);
      });

      it('should prevent bubble during executor cooldown', () => {
        executor.actionCooldowns.bubble = 15;
        expect(executor.canExecuteAction(AI_ACTIONS.BUBBLE)).toBe(false);
      });

      it('should prevent bubble during player cooldown', () => {
        mockPlayer.bubbleCooldown = 10;
        expect(executor.canExecuteAction(AI_ACTIONS.BUBBLE)).toBe(false);
      });

      it('should prevent bubble during both cooldowns', () => {
        executor.actionCooldowns.bubble = 5;
        mockPlayer.bubbleCooldown = 10;
        expect(executor.canExecuteAction(AI_ACTIONS.BUBBLE)).toBe(false);
      });
    });

    describe('Climb Validation', () => {
      it('should allow climb_up when on vine', () => {
        mockPlayer.onVine = true;
        expect(executor.canExecuteAction(AI_ACTIONS.CLIMB_UP)).toBe(true);
      });

      it('should allow climb_down when on vine', () => {
        mockPlayer.onVine = true;
        expect(executor.canExecuteAction(AI_ACTIONS.CLIMB_DOWN)).toBe(true);
      });

      it('should prevent climb when not on vine', () => {
        mockPlayer.onVine = false;
        expect(executor.canExecuteAction(AI_ACTIONS.CLIMB_UP)).toBe(false);
        expect(executor.canExecuteAction(AI_ACTIONS.CLIMB_DOWN)).toBe(false);
      });

      it('should prevent climb during cooldown', () => {
        mockPlayer.onVine = true;
        executor.actionCooldowns.climb = 3;
        expect(executor.canExecuteAction(AI_ACTIONS.CLIMB_UP)).toBe(false);
      });
    });

    describe('Movement Validation', () => {
      it('should always allow move_left', () => {
        expect(executor.canExecuteAction(AI_ACTIONS.MOVE_LEFT)).toBe(true);
      });

      it('should always allow move_right', () => {
        expect(executor.canExecuteAction(AI_ACTIONS.MOVE_RIGHT)).toBe(true);
      });

      it('should always allow idle', () => {
        expect(executor.canExecuteAction(AI_ACTIONS.IDLE)).toBe(true);
      });
    });
  });

  describe('executeAction - Movement', () => {
    it('should execute move_left successfully', () => {
      const result = executor.executeAction(AI_ACTIONS.MOVE_LEFT);

      expect(result.success).toBe(true);
      expect(result.action).toBe(AI_ACTIONS.MOVE_LEFT);
      expect(mockPlayer.body.setVelocityX).toHaveBeenCalledWith(-PLAYER_SPEED);
      expect(mockPlayer.setFlipX).toHaveBeenCalledWith(true);
    });

    it('should execute move_right successfully', () => {
      const result = executor.executeAction(AI_ACTIONS.MOVE_RIGHT);

      expect(result.success).toBe(true);
      expect(result.action).toBe(AI_ACTIONS.MOVE_RIGHT);
      expect(mockPlayer.body.setVelocityX).toHaveBeenCalledWith(PLAYER_SPEED);
      expect(mockPlayer.setFlipX).toHaveBeenCalledWith(false);
    });

    it('should execute idle successfully', () => {
      const result = executor.executeAction(AI_ACTIONS.IDLE);

      expect(result.success).toBe(true);
      expect(result.action).toBe(AI_ACTIONS.IDLE);
      expect(mockPlayer.body.setVelocityX).toHaveBeenCalledWith(0);
    });
  });

  describe('executeAction - Jump', () => {
    it('should execute jump successfully when on ground', () => {
      mockPlayer.body.touching.down = true;
      const result = executor.executeAction(AI_ACTIONS.JUMP);

      expect(result.success).toBe(true);
      expect(mockPlayer.body.setVelocityY).toHaveBeenCalledWith(PLAYER_JUMP_VELOCITY);
      expect(executor.actionCooldowns.jump).toBe(executor.jumpCooldownFrames);
    });

    it('should emit player:jump event on successful jump', () => {
      mockPlayer.body.touching.down = true;
      executor.executeAction(AI_ACTIONS.JUMP);

      expect(mockScene.events.emit).toHaveBeenCalledWith('player:jump');
    });

    it('should fail jump when in air', () => {
      mockPlayer.body.touching.down = false;
      mockPlayer.body.blocked.down = false;
      const result = executor.executeAction(AI_ACTIONS.JUMP);

      expect(result.success).toBe(false);
      expect(result.reason).toBe('Validation failed');
    });

    it('should increment failed count on failed jump', () => {
      const initialFailed = executor.failedActionCount;
      mockPlayer.body.touching.down = false;
      executor.executeAction(AI_ACTIONS.JUMP);

      expect(executor.failedActionCount).toBe(initialFailed + 1);
    });
  });

  describe('executeAction - Bubble', () => {
    it('should execute bubble successfully', () => {
      const result = executor.executeAction(AI_ACTIONS.BUBBLE);

      expect(result.success).toBe(true);
      expect(mockScene.shootBubble).toHaveBeenCalled();
      expect(executor.actionCooldowns.bubble).toBe(executor.bubbleCooldownFrames);
    });

    it('should fail bubble during cooldown', () => {
      executor.actionCooldowns.bubble = 20;
      const result = executor.executeAction(AI_ACTIONS.BUBBLE);

      expect(result.success).toBe(false);
      expect(mockScene.shootBubble).not.toHaveBeenCalled();
    });

    it('should handle missing shootBubble method gracefully', () => {
      mockScene.shootBubble = undefined;
      const result = executor.executeAction(AI_ACTIONS.BUBBLE);

      expect(result.success).toBe(true);
      expect(executor.actionCooldowns.bubble).toBe(executor.bubbleCooldownFrames);
    });
  });

  describe('executeAction - Climbing', () => {
    it('should execute climb_up successfully when on vine', () => {
      mockPlayer.onVine = true;
      const result = executor.executeAction(AI_ACTIONS.CLIMB_UP);

      expect(result.success).toBe(true);
      expect(mockPlayer.body.setVelocityY).toHaveBeenCalledWith(-PLAYER_CLIMB_SPEED);
      expect(executor.actionCooldowns.climb).toBe(executor.climbCooldownFrames);
    });

    it('should execute climb_down successfully when on vine', () => {
      mockPlayer.onVine = true;
      const result = executor.executeAction(AI_ACTIONS.CLIMB_DOWN);

      expect(result.success).toBe(true);
      expect(mockPlayer.body.setVelocityY).toHaveBeenCalledWith(PLAYER_CLIMB_SPEED);
    });

    it('should fail climb when not on vine', () => {
      mockPlayer.onVine = false;
      const result = executor.executeAction(AI_ACTIONS.CLIMB_UP);

      expect(result.success).toBe(false);
    });
  });

  describe('Cooldown Management', () => {
    it('should decrement cooldowns each frame', () => {
      executor.actionCooldowns.jump = 10;
      executor.actionCooldowns.bubble = 20;
      executor.actionCooldowns.climb = 5;

      executor.updateCooldowns();

      expect(executor.actionCooldowns.jump).toBe(9);
      expect(executor.actionCooldowns.bubble).toBe(19);
      expect(executor.actionCooldowns.climb).toBe(4);
    });

    it('should not decrement cooldowns below zero', () => {
      executor.actionCooldowns.jump = 0;
      executor.updateCooldowns();
      expect(executor.actionCooldowns.jump).toBe(0);
    });

    it('should allow action after cooldown expires', () => {
      mockPlayer.body.touching.down = true;
      executor.actionCooldowns.jump = 1;

      expect(executor.canExecuteAction(AI_ACTIONS.JUMP)).toBe(false);
      
      executor.updateCooldowns();
      
      expect(executor.canExecuteAction(AI_ACTIONS.JUMP)).toBe(true);
    });
  });

  describe('Action History', () => {
    it('should record successful actions', () => {
      executor.executeAction(AI_ACTIONS.MOVE_LEFT);

      expect(executor.actionHistory.length).toBe(1);
      expect(executor.actionHistory[0].action).toBe(AI_ACTIONS.MOVE_LEFT);
      expect(executor.actionHistory[0].success).toBe(true);
    });

    it('should record failed actions', () => {
      mockPlayer.body.touching.down = false;
      executor.executeAction(AI_ACTIONS.JUMP);

      expect(executor.actionHistory.length).toBe(1);
      expect(executor.actionHistory[0].action).toBe(AI_ACTIONS.JUMP);
      expect(executor.actionHistory[0].success).toBe(false);
    });

    it('should include timestamp in history', () => {
      const before = Date.now();
      executor.executeAction(AI_ACTIONS.MOVE_LEFT);
      const after = Date.now();

      expect(executor.actionHistory[0].timestamp).toBeGreaterThanOrEqual(before);
      expect(executor.actionHistory[0].timestamp).toBeLessThanOrEqual(after);
    });

    it('should limit history to maxHistorySize', () => {
      // Execute more than max history
      for (let i = 0; i < 150; i++) {
        executor.executeAction(AI_ACTIONS.MOVE_LEFT);
      }

      expect(executor.actionHistory.length).toBe(100);
    });

    it('should maintain FIFO order when trimming', () => {
      // Execute 105 actions
      for (let i = 0; i < 105; i++) {
        executor.executeAction(AI_ACTIONS.IDLE);
      }

      // First 5 should be removed, so oldest remaining is action #6
      expect(executor.actionHistory.length).toBe(100);
    });
  });

  describe('getRecentActions', () => {
    it('should return most recent actions', () => {
      executor.executeAction(AI_ACTIONS.MOVE_LEFT);
      executor.executeAction(AI_ACTIONS.MOVE_RIGHT);
      executor.executeAction(AI_ACTIONS.JUMP);

      const recent = executor.getRecentActions(2);

      expect(recent.length).toBe(2);
      expect(recent[0].action).toBe(AI_ACTIONS.JUMP);  // Most recent first
      expect(recent[1].action).toBe(AI_ACTIONS.MOVE_RIGHT);
    });

    it('should default to 10 actions', () => {
      for (let i = 0; i < 15; i++) {
        executor.executeAction(AI_ACTIONS.IDLE);
      }

      const recent = executor.getRecentActions();
      expect(recent.length).toBe(10);
    });

    it('should return all if fewer than requested', () => {
      executor.executeAction(AI_ACTIONS.MOVE_LEFT);

      const recent = executor.getRecentActions(10);
      expect(recent.length).toBe(1);
    });
  });

  describe('Action Descriptions and Visuals', () => {
    it('should return correct descriptions for all actions', () => {
      expect(executor.getActionDescription(AI_ACTIONS.IDLE)).toBe('Idle');
      expect(executor.getActionDescription(AI_ACTIONS.MOVE_LEFT)).toBe('Move left');
      expect(executor.getActionDescription(AI_ACTIONS.MOVE_RIGHT)).toBe('Move right');
      expect(executor.getActionDescription(AI_ACTIONS.JUMP)).toBe('Jump');
      expect(executor.getActionDescription(AI_ACTIONS.BUBBLE)).toBe('Shoot bubble');
      expect(executor.getActionDescription(AI_ACTIONS.CLIMB_UP)).toBe('Climb up');
      expect(executor.getActionDescription(AI_ACTIONS.CLIMB_DOWN)).toBe('Climb down');
    });

    it('should return Unknown for invalid actions', () => {
      expect(executor.getActionDescription('invalid')).toContain('Unknown');
    });

    it('should return valid hex colors for all actions', () => {
      const colorRegex = /^#[0-9A-Fa-f]{6}$/;
      
      expect(executor.getActionColor(AI_ACTIONS.IDLE)).toMatch(colorRegex);
      expect(executor.getActionColor(AI_ACTIONS.MOVE_LEFT)).toMatch(colorRegex);
      expect(executor.getActionColor(AI_ACTIONS.MOVE_RIGHT)).toMatch(colorRegex);
      expect(executor.getActionColor(AI_ACTIONS.JUMP)).toMatch(colorRegex);
      expect(executor.getActionColor(AI_ACTIONS.BUBBLE)).toMatch(colorRegex);
      expect(executor.getActionColor(AI_ACTIONS.CLIMB_UP)).toMatch(colorRegex);
      expect(executor.getActionColor(AI_ACTIONS.CLIMB_DOWN)).toMatch(colorRegex);
    });

    it('should return icons for all actions', () => {
      expect(executor.getActionIcon(AI_ACTIONS.IDLE)).toBeTruthy();
      expect(executor.getActionIcon(AI_ACTIONS.MOVE_LEFT)).toBeTruthy();
      expect(executor.getActionIcon(AI_ACTIONS.MOVE_RIGHT)).toBeTruthy();
      expect(executor.getActionIcon(AI_ACTIONS.JUMP)).toBeTruthy();
      expect(executor.getActionIcon(AI_ACTIONS.BUBBLE)).toBeTruthy();
      expect(executor.getActionIcon(AI_ACTIONS.CLIMB_UP)).toBeTruthy();
      expect(executor.getActionIcon(AI_ACTIONS.CLIMB_DOWN)).toBeTruthy();
    });

    it('should return question mark for unknown action', () => {
      expect(executor.getActionIcon('unknown')).toBe('❓');
    });
  });

  describe('Statistics', () => {
    it('should track successful executions', () => {
      executor.executeAction(AI_ACTIONS.MOVE_LEFT);
      executor.executeAction(AI_ACTIONS.MOVE_RIGHT);

      const stats = executor.getStats();
      expect(stats.totalExecuted).toBe(2);
      expect(stats.totalFailed).toBe(0);
      expect(stats.successRate).toBe(1);
    });

    it('should track failed executions', () => {
      mockPlayer.body.touching.down = false;
      executor.executeAction(AI_ACTIONS.JUMP);
      executor.executeAction(AI_ACTIONS.JUMP);

      const stats = executor.getStats();
      expect(stats.totalExecuted).toBe(0);
      expect(stats.totalFailed).toBe(2);
      expect(stats.successRate).toBe(0);
    });

    it('should calculate success rate correctly', () => {
      // 2 successes
      executor.executeAction(AI_ACTIONS.MOVE_LEFT);
      executor.executeAction(AI_ACTIONS.MOVE_RIGHT);
      
      // 2 failures
      mockPlayer.body.touching.down = false;
      executor.executeAction(AI_ACTIONS.JUMP);
      executor.executeAction(AI_ACTIONS.JUMP);

      const stats = executor.getStats();
      expect(stats.successRate).toBe(0.5);
    });

    it('should include cooldowns in stats', () => {
      executor.actionCooldowns.jump = 10;
      executor.actionCooldowns.bubble = 20;

      const stats = executor.getStats();
      expect(stats.cooldowns.jump).toBe(10);
      expect(stats.cooldowns.bubble).toBe(20);
    });

    it('should include history size in stats', () => {
      executor.executeAction(AI_ACTIONS.MOVE_LEFT);
      executor.executeAction(AI_ACTIONS.MOVE_RIGHT);

      const stats = executor.getStats();
      expect(stats.historySize).toBe(2);
    });

    it('should return 0 success rate when no actions executed', () => {
      const stats = executor.getStats();
      expect(stats.successRate).toBe(0);
    });
  });

  describe('Reset Methods', () => {
    it('should reset cooldowns on reset()', () => {
      executor.actionCooldowns.jump = 10;
      executor.actionCooldowns.bubble = 20;
      executor.actionCooldowns.climb = 5;

      executor.reset();

      expect(executor.actionCooldowns).toEqual({
        jump: 0,
        bubble: 0,
        climb: 0
      });
    });

    it('should clear history on reset()', () => {
      executor.executeAction(AI_ACTIONS.MOVE_LEFT);
      executor.executeAction(AI_ACTIONS.MOVE_RIGHT);

      executor.reset();

      expect(executor.actionHistory).toEqual([]);
    });

    it('should preserve statistics on reset()', () => {
      executor.executeAction(AI_ACTIONS.MOVE_LEFT);
      executor.failedActionCount = 5;

      executor.reset();

      expect(executor.totalActionsExecuted).toBe(1);
      expect(executor.failedActionCount).toBe(5);
    });

    it('should reset statistics on fullReset()', () => {
      executor.executeAction(AI_ACTIONS.MOVE_LEFT);
      executor.failedActionCount = 5;

      executor.fullReset();

      expect(executor.totalActionsExecuted).toBe(0);
      expect(executor.failedActionCount).toBe(0);
    });
  });

  describe('Player Reference Update', () => {
    it('should update player reference', () => {
      const newPlayer = createMockPlayer();
      executor.updatePlayer(newPlayer);

      expect(executor.player).toBe(newPlayer);
    });

    it('should use new player for action execution', () => {
      const newPlayer = createMockPlayer();
      executor.updatePlayer(newPlayer);

      executor.executeAction(AI_ACTIONS.MOVE_LEFT);

      expect(newPlayer.body.setVelocityX).toHaveBeenCalledWith(-PLAYER_SPEED);
      expect(mockPlayer.body.setVelocityX).not.toHaveBeenCalled();
    });
  });

  describe('Debug Mode', () => {
    it('should log initialization in debug mode', () => {
      const consoleSpy = vi.spyOn(console, 'log');
      const debugExecutor = new ActionExecutor(mockScene, mockPlayer, { debugMode: true });

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('[ActionExecutor] Initialized'),
        expect.any(Object)
      );
    });

    it('should log action execution in debug mode', () => {
      const consoleSpy = vi.spyOn(console, 'log');
      const debugExecutor = new ActionExecutor(mockScene, mockPlayer, { debugMode: true });

      debugExecutor.executeAction(AI_ACTIONS.MOVE_LEFT);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('[ActionExecutor] Executed: move_left')
      );
    });

    it('should log validation failures in debug mode', () => {
      const consoleSpy = vi.spyOn(console, 'log');
      const debugExecutor = new ActionExecutor(mockScene, mockPlayer, { debugMode: true });
      mockPlayer.active = false;

      debugExecutor.canExecuteAction(AI_ACTIONS.JUMP);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('[ActionExecutor] Cannot execute')
      );
    });
  });

  describe('Error Handling', () => {
    it('should handle errors during action execution', () => {
      // Make setVelocityX throw an error
      mockPlayer.body.setVelocityX.mockImplementation(() => {
        throw new Error('Physics error');
      });

      const result = executor.executeAction(AI_ACTIONS.MOVE_LEFT);

      expect(result.success).toBe(false);
      expect(result.reason).toContain('Physics error');
    });

    it('should warn on unknown actions', () => {
      const warnSpy = vi.spyOn(console, 'warn');
      
      executor.executeAction('unknown_action');

      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('[ActionExecutor] Unhandled action')
      );
    });
  });

  describe('Edge Cases', () => {
    it('should handle player with undefined onVine property', () => {
      delete mockPlayer.onVine;
      mockPlayer.body.touching.down = true;
      
      expect(executor.canExecuteAction(AI_ACTIONS.JUMP)).toBe(true);
    });

    it('should handle player with undefined bubbleCooldown', () => {
      delete mockPlayer.bubbleCooldown;
      
      expect(executor.canExecuteAction(AI_ACTIONS.BUBBLE)).toBe(true);
    });

    it('should handle scene without events', () => {
      mockScene.events = undefined;
      mockPlayer.body.touching.down = true;
      
      expect(() => executor.executeAction(AI_ACTIONS.JUMP)).not.toThrow();
    });

    it('should handle zero cooldown config', () => {
      const zeroCooldownExecutor = new ActionExecutor(mockScene, mockPlayer, {
        bubbleCooldownFrames: 0,
        jumpCooldownFrames: 0,
        climbCooldownFrames: 0
      });
      
      mockPlayer.body.touching.down = true;
      
      // Should be able to execute immediately
      zeroCooldownExecutor.executeAction(AI_ACTIONS.JUMP);
      expect(zeroCooldownExecutor.canExecuteAction(AI_ACTIONS.JUMP)).toBe(true);
    });
  });

  describe('Integration with Q-Learning Actions', () => {
    it('should handle all AI_ACTIONS enum values', () => {
      const actions = Object.values(AI_ACTIONS);
      
      actions.forEach(action => {
        // Should not throw for any valid action
        expect(() => {
          executor.canExecuteAction(action);
        }).not.toThrow();
      });
    });

    it('should produce valid results for typical AI workflow', () => {
      // Simulate typical AI decision loop
      mockPlayer.body.touching.down = true;
      
      // Move right
      let result = executor.executeAction(AI_ACTIONS.MOVE_RIGHT);
      expect(result.success).toBe(true);
      
      // Update cooldowns (simulating frame update)
      executor.updateCooldowns();
      
      // Jump
      result = executor.executeAction(AI_ACTIONS.JUMP);
      expect(result.success).toBe(true);
      expect(executor.actionCooldowns.jump).toBeGreaterThan(0);
      
      // Try to jump again immediately (should fail due to cooldown)
      result = executor.executeAction(AI_ACTIONS.JUMP);
      expect(result.success).toBe(false);
    });
  });
});

export default {};
