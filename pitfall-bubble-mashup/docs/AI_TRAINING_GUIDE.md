# AI Training Mode Guide

## Overview

The AI Training Mode allows the Q-Learning agent to play the game autonomously while learning from its experiences. The AI improves over hundreds of episodes by maximizing rewards and minimizing penalties.

## Starting AI Training

### From Main Menu
1. Launch the game
2. Select **"AI Train"** from the main menu
3. The game starts with AI controlling the player
4. Training statistics display in the top-right corner

### What You'll See
- AI controlling the player character automatically
- Statistics panel showing:
  ```
  AI: 100 eps | Explore: 25.3% | Reward: 145.2
  ```
  - **eps**: Total episodes (games) completed
  - **Explore**: Chance of random action (starts at 100%, decays over time)
  - **Reward**: Average reward per episode (higher is better)

## How Training Works

### Episode Structure
Each training episode:
1. **Start**: Player spawns at position (100, 400)
2. **Duration**: Maximum 30 seconds or until player dies
3. **End**: Triggers when player dies or timer expires
4. **Reset**: Scene restarts for next episode

### Q-Learning Process

```
┌─────────────────────────────────────────────────────────────┐
│                    Training Loop                             │
├─────────────────────────────────────────────────────────────┤
│  1. Observe State → 2. Choose Action → 3. Execute Action    │
│         ↑                                    ↓              │
│  6. Update Q-Table ← 5. Calculate Reward ← 4. Get Result   │
└─────────────────────────────────────────────────────────────┘
```

**Step-by-Step:**
1. **Observe**: AI sees player position, enemies, items, hazards
2. **Choose**: Pick action (explore randomly OR use best known)
3. **Execute**: Perform action (move, jump, bubble, etc.)
4. **Result**: Game processes action, updates physics
5. **Reward**: Calculate reward/penalty for this step
6. **Learn**: Update Q-Table with new knowledge

### Reward System

| Event | Reward | Purpose |
|-------|--------|---------|
| Score points | +0.01 per point | Encourage point collection |
| Defeat enemy | +50 | Major reward for core mechanic |
| Collect item | +20 | Encourage exploration |
| Move right | +0.1 | Encourage forward progress |
| Use vine | +5 | Encourage using mechanics |
| Take damage | -100 | Strong penalty |
| Die | -200 | Very strong penalty |
| Each frame | -0.1 | Prevent camping |
| Stuck >1s | -1/frame | Prevent infinite loops |

### Exploration vs Exploitation

The AI balances two strategies:

**Exploration** (random actions):
- Early training: 100% exploration
- Helps discover new strategies
- Prevents getting stuck in local optima

**Exploitation** (best known actions):
- Later training: 90%+ exploitation
- Uses learned Q-Values
- Optimizes known good strategies

**Transition:**
- Exploration rate decays by 0.5% each episode
- After 100 episodes: ~60% exploitation
- After 200 episodes: ~37% exploration
- Minimum: 1% exploration (always some randomness)

## Training Progression

### Phase 1: Random Exploration (Episodes 1-50)
- AI mostly takes random actions
- Q-Table starts empty
- Average reward: Low/negative
- **What you see**: Erratic movement, frequent deaths

### Phase 2: Early Learning (Episodes 50-150)
- AI discovers basic patterns
- Learns to avoid immediate dangers
- Starts collecting nearby items
- **What you see**: Less random, occasional smart moves

### Phase 3: Strategy Development (Episodes 150-300)
- Clear behavioral patterns emerge
- AI actively hunts enemies for bubbles
- Better platform navigation
- **What you see**: Purposeful movement, enemy targeting

### Phase 4: Optimization (Episodes 300+)
- Fine-tuning learned strategies
- Exploitation dominates
- Consistent high scores
- **What you see**: Efficient gameplay, high scores

## Interpreting Statistics

### Exploration Rate
```
100% → 50% → 25% → 10% → 1% (minimum)
  │      │      │      │      │
  ↓      ↓      ↓      ↓      ↓
 Pure   Mixed  Mostly  Mostly Pure
Random  Phase  Learn  Exploit Optimal
```

### Average Reward
- **Negative**: AI struggling (normal early on)
- **0-50**: Basic survival, minimal scoring
- **50-100**: Consistent item collection
- **100-200**: Active enemy hunting
- **200+**: Optimized strategy

### Q-Table Size
- Grows as AI encounters new states
- Larger = more situations learned
- Typical: 200-500 states after 100 episodes

## Auto-Save System

The AI model automatically saves every 10 episodes to browser localStorage.

### Save Contents
- Q-Table (all learned state-action values)
- Episode count
- Exploration rate
- Episode reward history
- Training statistics

### Loading Saved Model
When you start AI Train mode:
1. System checks for saved model
2. If found: Loads and continues training
3. If not found: Starts fresh

### Manual Controls
From browser console:
```javascript
// Save model immediately
game.scene.scenes[1].aiController.saveModel();

// Load model
game.scene.scenes[1].aiController.loadModel();

// Reset training
game.scene.scenes[1].aiController.reset();

// Export model as file
game.scene.scenes[1].aiController.exportModel();
```

## Watch AI Play Mode

After training, watch the AI play:
1. Select **"Watch AI Play"** from menu
2. AI plays with learned strategies (low exploration)
3. Observe what strategies it learned

### What to Look For
- Does it collect items efficiently?
- Does it trap and defeat enemies?
- Does it use vines for navigation?
- Does it avoid hazards?

## Training Tips

### For Faster Learning
1. Let it run uninterrupted
2. More episodes = better learning
3. Don't reset too often

### For Better Strategies
1. Train for 500+ episodes
2. Watch for strategy shifts
3. Check Q-Table size growth

### Troubleshooting

**AI seems stuck/repetitive:**
- Normal early in training
- Exploration rate may be too low
- Try resetting and retraining

**Scores not improving:**
- May need more episodes
- Check exploration rate (shouldn't be 0%)
- Reward system may need tuning

**Model won't save:**
- Check browser localStorage quota
- Clear old data if needed
- Use export/import for backup

## Performance Metrics

### Expected Results

| Episodes | Avg Reward | Exploration | Q-Table Size |
|----------|------------|-------------|--------------|
| 10 | -50 | 95% | ~20 |
| 50 | 0 | 78% | ~100 |
| 100 | 50 | 60% | ~250 |
| 200 | 100 | 37% | ~400 |
| 500 | 150 | 8% | ~500 |
| 1000 | 200 | 1% | ~600 |

### Improvement Calculation
```
Improvement = (Last Quarter Avg - First Quarter Avg) / First Quarter Avg * 100%
```

Example: If first 25 episodes average -20 and last 25 average 100:
```
Improvement = (100 - (-20)) / |-20| * 100% = 600% improvement
```

## Technical Details

### State Representation
The AI observes 8 key features:
1. **Zone**: Player position (9 zones: 3x3 grid)
2. **Threat**: Nearest enemy proximity (0-3)
3. **Opportunity**: Nearest item proximity (0-2)
4. **Moving**: Horizontal velocity > 10 px/s
5. **Jumping**: Vertical velocity < -50 px/s
6. **Falling**: Vertical velocity > 50 px/s
7. **OnGround**: Touching platform/floor
8. **CanBubble**: Bubble cooldown ready

### Action Space
7 possible actions:
- `idle`: Do nothing
- `move_left`: Move left at 200 px/s
- `move_right`: Move right at 200 px/s
- `jump`: Jump (if on ground)
- `bubble`: Shoot bubble (if cooldown ready)
- `climb_up`: Climb vine up (if on vine)
- `climb_down`: Climb vine down (if on vine)

### Q-Value Update
```
Q(s,a) = Q(s,a) + α * [R + γ * max(Q(s',a')) - Q(s,a)]
```
Where:
- α (alpha) = 0.1 (learning rate)
- γ (gamma) = 0.95 (discount factor)
- R = immediate reward
- s' = next state
- a' = next action
