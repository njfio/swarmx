# Action Executor Documentation

## Overview

The `ActionExecutor` is the bridge between the AI system's decision-making (Q-Learning) and the actual game controls. It translates abstract AI actions into concrete game inputs while managing validation, cooldowns, and providing visualization helpers for training UI.

## Architecture

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              AI System Flow                                  │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  ┌─────────────┐    ┌─────────────┐    ┌─────────────┐    ┌─────────────┐  │
│  │   Game      │───▶│   State     │───▶│   Q-        │───▶│   AI        │  │
│  │   State     │    │   Encoder   │    │   Learner   │    │   Action    │  │
│  └─────────────┘    └─────────────┘    └─────────────┘    └──────┬──────┘  │
│                                                                  │          │
│                                                                  ▼          │
│  ┌─────────────┐    ┌─────────────┐    ┌─────────────┐    ┌─────────────┐  │
│  │   Player    │◀───│   Physics   │◀───│   Action    │◀───│   Validate  │  │
│  │   Sprite    │    │   Engine    │    │   Executor  │    │   Action    │  │
│  └─────────────┘    └─────────────┘    └─────────────┘    └─────────────┘  │
│                                                                              │
└─────────────────────────────────────────────────────────────────────────────┘
```

## Key Responsibilities

1. **Action Validation**: Ensures actions are only executed when valid
2. **Cooldown Management**: Prevents action spamming (jump, bubble)
3. **Physics Application**: Translates actions to velocity changes
4. **Fallback Support**: Uses direct sprite control when scene methods unavailable
5. **Execution Tracking**: Records action history for debugging
6. **Visualization Helpers**: Provides colors/icons for training UI

## API Reference

### Constructor

```javascript
const executor = new ActionExecutor(scene, player, config)
```

**Parameters:**
| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `scene` | Phaser.Scene | (required) | The Phaser scene containing game state |
| `player` | Phaser.Physics.Arcade.Sprite | (required) | The player sprite to control |
| `config` | Object | `{}` | Optional configuration overrides |

**Configuration Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `bubbleCooldownFrames` | number | 30 | Frames between bubble shots (0.5s at 60fps) |
| `jumpCooldownFrames` | number | 15 | Frames between jumps (0.25s at 60fps) |
| `climbCooldownFrames` | number | 5 | Frames between climb actions |
| `enableFallbackControls` | boolean | true | Allow fallback to direct sprite control |
| `debugMode` | boolean | false | Enable verbose logging |

### Methods

#### `executeAction(action)`

Execute an AI action on the player.

**Parameters:**
- `action` (string): The AI action from `AI_ACTIONS` enum

**Returns:**
```javascript
{
  success: boolean,      // Whether action was executed
  action: string,        // The attempted action
  description: string,   // Human-readable description
  reason?: string        // Failure reason (if success is false)
}
```

**Example:**
```javascript
const result = executor.executeAction('move_left');
if (result.success) {
  console.log(`Executed: ${result.description}`);
} else {
  console.log(`Failed: ${result.reason}`);
}
```

#### `canExecuteAction(action)`

Check if an action can currently be executed.

**Parameters:**
- `action` (string): The AI action to validate

**Returns:** boolean - True if action can be executed

**Validation Checks:**
1. Player exists and is active
2. Action-specific requirements:
   - `jump`: On ground or vine, cooldown expired
   - `bubble`: Cooldown expired
   - `climb_up/down`: On vine, cooldown expired
3. Cooldown timer expired

**Example:**
```javascript
if (executor.canExecuteAction('jump')) {
  executor.executeAction('jump');
}
```

#### `updateCooldowns()`

Decrement cooldown timers. Call once per frame in scene update.

**Example:**
```javascript
// In PlayScene.update()
update(time, delta) {
  this.actionExecutor.updateCooldowns();
  // ... rest of update logic
}
```

#### `getActionDescription(action)`

Get human-readable description of an action.

**Returns:** string - Description (e.g., "Move left", "Jump")

#### `getActionColor(action)`

Get hex color for action visualization.

**Returns:** string - Hex color (e.g., "#4A90D9")

#### `getActionIcon(action)`

Get emoji icon for action visualization.

**Returns:** string - Emoji (e.g., "⬅️", "⬆️")

#### `getStats()`

Get execution statistics.

**Returns:**
```javascript
{
  totalExecuted: number,    // Successful executions
  totalFailed: number,      // Failed attempts
  successRate: number,      // Percentage (0-1)
  cooldowns: Object,        // Current cooldown states
  historySize: number       // Current history buffer size
}
```

#### `getRecentActions(count)`

Get recent action history for visualization.

**Parameters:**
- `count` (number, optional): Number of actions to return (default: 10)

**Returns:** Array of `{ action, timestamp, success }`

#### `reset()`

Reset executor for new episode. Clears cooldowns and history.

#### `fullReset()`

Full reset including statistics counters.

#### `updatePlayer(newPlayer)`

Update player reference (useful after respawn).

**Parameters:**
- `newPlayer` (Phaser.Physics.Arcade.Sprite): New player sprite

## Integration Guide

### Basic Integration

```javascript
// In PlayScene.js
import { ActionExecutor } from '../ai/ActionExecutor.js';

export class PlayScene extends Phaser.Scene {
  create() {
    // ... player creation ...
    
    this.actionExecutor = new ActionExecutor(this, this.player, {
      debugMode: false
    });
  }
  
  update(time, delta) {
    // Update cooldowns
    this.actionExecutor.updateCooldowns();
    
    // Get AI decision
    if (this.aiEnabled) {
      const aiResult = this.aiController.update();
      if (aiResult) {
        this.actionExecutor.executeAction(aiResult.action);
      }
    }
  }
}
```

### Integration with AIController

The `AIController` already has built-in action execution. To use `ActionExecutor` instead:

```javascript
// Modify AIController.js
import { ActionExecutor } from './ActionExecutor.js';

// In AIController constructor
this.actionExecutor = new ActionExecutor(scene, null);

// In AIController.enable()
enable(training = false) {
  this.actionExecutor.updatePlayer(this.scene.player);
  // ... rest of enable logic
}

// Replace executeAction method with:
executeAction(action) {
  return this.actionExecutor.executeAction(action);
}
```

### Training UI Integration

```javascript
// In AITrainScene.js
createTrainingOverlay() {
  // Display recent actions
  const recent = this.actionExecutor.getRecentActions(5);
  
  recent.forEach((record, i) => {
    const icon = this.actionExecutor.getActionIcon(record.action);
    const color = this.actionExecutor.getActionColor(record.action);
    const desc = this.actionExecutor.getActionDescription(record.action);
    
    // Create text with icon
    this.add.text(10, 100 + i * 25, `${icon} ${desc}`, {
      color: color,
      fontSize: '14px'
    });
  });
  
  // Display stats
  const stats = this.actionExecutor.getStats();
  this.add.text(10, 250, 
    `Success Rate: ${(stats.successRate * 100).toFixed(1)}%\n` +
    `Total Actions: ${stats.totalExecuted}`,
    { color: '#ffffff' }
  );
}
```

### Debug Overlay Example

```javascript
// Create visual debug overlay
createDebugOverlay() {
  this.debugGraphics = this.add.graphics();
}

updateDebugOverlay() {
  this.debugGraphics.clear();
  
  // Show current action
  const recent = this.actionExecutor.getRecentActions(1);
  if (recent.length > 0) {
    const action = recent[0].action;
    const color = Phaser.Display.Color.HexStringToColor(
      this.actionExecutor.getActionColor(action)
    );
    
    // Draw indicator above player
    this.debugGraphics.fillStyle(color.color, 0.8);
    this.debugGraphics.fillCircle(this.player.x, this.player.y - 40, 8);
  }
  
  // Show cooldown bars
  const stats = this.actionExecutor.getStats();
  const cooldowns = stats.cooldowns;
  
  // Bubble cooldown bar
  this.debugGraphics.fillStyle(0x9B59B6, 0.5);
  this.debugGraphics.fillRect(10, 550, cooldowns.bubble * 2, 10);
  
  // Jump cooldown bar
  this.debugGraphics.fillStyle(0xF5A623, 0.5);
  this.debugGraphics.fillRect(10, 565, cooldowns.jump * 4, 10);
}
```

## Cooldown System

### Why Cooldowns?

1. **Natural Movement**: Prevents robotic rapid-fire actions
2. **Game Balance**: Matches intended game mechanics
3. **AI Learning**: Encourages strategic action timing

### Cooldown Values

| Action | Frames | Seconds (@ 60fps) | Rationale |
|--------|--------|-------------------|-----------|
| Jump | 15 | 0.25 | Allows landing before re-jump |
| Bubble | 30 | 0.5 | Matches game's bubble rhythm |
| Climb | 5 | 0.083 | Smooth vine movement |

### Custom Cooldowns

```javascript
const executor = new ActionExecutor(scene, player, {
  bubbleCooldownFrames: 45,  // Slower shooting
  jumpCooldownFrames: 20,     // Slower jumping
});
```

## Validation Flow

```
executeAction('jump')
        │
        ▼
┌───────────────────┐
│ Player alive?     │──No──▶ Return { success: false }
└───────┬───────────┘
        │ Yes
        ▼
┌───────────────────┐
│ On ground/vine?   │──No──▶ Return { success: false }
└───────┬───────────┘
        │ Yes
        ▼
┌───────────────────┐
│ Jump cooldown OK? │──No──▶ Return { success: false }
└───────┬───────────┘
        │ Yes
        ▼
┌───────────────────┐
│ Apply velocity    │
│ Set cooldown      │
│ Record history    │
└───────┬───────────┘
        │
        ▼
Return { success: true }
```

## Error Handling

The executor handles errors gracefully:

1. **Player destroyed mid-action**: Caught by try-catch, returns failure
2. **Missing scene methods**: Falls back to direct sprite control
3. **Invalid actions**: Returns `{ success: false }` with reason

## Performance Considerations

- **Action history capped**: 100 entries max to prevent memory growth
- **O(1) cooldown checks**: Hash map lookups
- **No allocations in hot path**: Only on history push
- **Lightweight validation**: Simple boolean checks

## Troubleshooting

### Actions not executing

**Check:**
1. Player is alive (`player.active === true`)
2. Action preconditions met (on ground for jump, on vine for climb)
3. Cooldown expired
4. Scene has required methods (`shootBubble`)

**Enable debug mode:**
```javascript
const executor = new ActionExecutor(scene, player, {
  debugMode: true
});
```

### Cooldowns not working

**Ensure `updateCooldowns()` is called every frame:**
```javascript
update(time, delta) {
  this.actionExecutor.updateCooldowns();  // Must be called!
  // ...
}
```

### Bubble not shooting

**Check scene has `shootBubble` method:**
```javascript
// In PlayScene
shootBubble() {
  // Create bubble projectile
}
```

## See Also

- [AIController](../ai/AIController.js) - Main AI system interface
- [QLearner](../ai/QLearner.js) - Q-Learning algorithm
- [StateEncoder](../ai/StateEncoder.js) - Game state encoding
- [AI Training Guide](AI_TRAINING_GUIDE.md) - Training mode documentation
