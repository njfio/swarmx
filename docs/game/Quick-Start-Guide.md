# Quick Start Guide

## Table of Contents

1. [Prerequisites](#1-prerequisites)
2. [Installation](#2-installation)
3. [Running the Game](#3-running-the-game)
4. [Basic Controls](#4-basic-controls)
5. [Training the AI](#5-training-the-ai)
6. [Monitoring AI Progress](#6-monitoring-ai-progress)
7. [Common Tasks](#7-common-tasks)
8. [Next Steps](#8-next-steps)

---

## 1. Prerequisites

### Required Software

| Software | Version | Purpose |
|----------|---------|---------|
| Node.js | 18+ | JavaScript runtime |
| npm | 9+ | Package manager |
| Git | 2.30+ | Version control |

### Recommended

| Software | Purpose |
|----------|---------|
| Chrome/Firefox | Browser with DevTools |
| VS Code | Code editor |

---

## 2. Installation

### Clone the Repository

```bash
git clone https://github.com/njfio/swarmx.git
cd swarmx
```

### Install Dashboard Dependencies

```bash
cd dashboard
npm install
```

---

## 3. Running the Game

### Start Development Server

```bash
cd dashboard
npm run dev
```

The game will be available at `http://localhost:5173`

### Build for Production

```bash
npm run build
```

Output will be in the `dist/` directory.

---

## 4. Basic Controls

### Keyboard Controls

| Key | Action |
|-----|--------|
| `→` / `D` | Accelerate |
| `←` / `A` | Brake |
| `↑` / `W` | Tilt Backward |
| `↓` / `S` | Tilt Forward |
| `Space` | Jump |
| `P` | Toggle AI Control |
| `R` | Reset AI |
| `S` | Save AI Weights |
| `L` | Load AI Weights |
| `Esc` | Pause Game |

### Gameplay Tips

1. **Jump Timing**: Press Space when approaching ramps for maximum air
2. **Landing Control**: Use Tilt Forward/Backward to control landing angle
3. **Heat Management**: Avoid staying at max speed to prevent overheating
4. **Gap Navigation**: Use vines to swing over wide gaps

---

## 5. Training the AI

### Enabling AI Mode

1. Start the game
2. Press `P` to enable AI control
3. The AI will start making decisions based on the game state

### How Training Works

The AI learns through reinforcement learning:

1. **Observation**: AI sees game state (position, velocity, terrain, hazards)
2. **Decision**: Neural network outputs action Q-values
3. **Action**: AI executes the highest Q-value action
4. **Reward**: AI receives feedback (positive for progress, negative for crashes)
5. **Learning**: AI updates network weights based on experience

### Training Timeline

| Phase | Duration | What Happens |
|-------|----------|--------------|
| Exploration | First 100 games | AI tries random actions (30% exploration) |
| Learning | Games 100-500 | AI balances exploration/exploitation |
| Optimization | Games 500+ | AI mostly exploits learned knowledge |

### Expected Learning Curve

```
Score
  ^
  |                        *****
  |                   ****
  |              ****
  |         ****
  |    ****
  | ****
  +------------------------> Games
     100   300   500   700
```

---

## 6. Monitoring AI Progress

### In-Game Statistics

The game displays real-time AI statistics:

- **Generation**: Current training generation
- **Best Score**: Highest score achieved
- **Last Score**: Most recent game score
- **Average Score**: Rolling average of recent scores
- **Games Played**: Total games completed
- **Exploration Rate**: Current exploration probability

### Understanding Metrics

| Metric | Good Value | Description |
|--------|------------|-------------|
| Exploration Rate | 0.05-0.15 | Lower = more exploitation |
| Average Score | Increasing | Should trend upward |
| Survival Rate | > 0.5 | Games reaching 500m |
| Improvement Rate | Positive | Score improvement trend |
| Convergence Score | > 0.7 | Training stability |

### Action Distribution

The AI tracks which actions it takes:

```
Action Distribution:
Accelerate:  ████████████ 35%
Brake:       ███ 8%
Tilt Fwd:    ██████ 15%
Tilt Back:   ██████ 15%
Jump:        ███████ 18%
Noop:        ███ 9%
```

**Healthy distribution** shows variety (no single action dominates)

---

## 7. Common Tasks

### Save AI Progress

Press `S` or use the console:

```javascript
// In browser console
game.aiController.saveWeights();
```

Weights are saved to `localStorage`.

### Load Saved AI

Press `L` or:

```javascript
game.aiController.loadWeights();
```

### Reset AI to Start Fresh

Press `R` or:

```javascript
game.aiController.reset();
```

### Export Weights

```javascript
const weights = game.mainNetwork.exportWeights();
console.log(weights); // Copy this JSON string
```

### Import Weights

```javascript
const weightsJson = `{"version":1,...}`; // Paste JSON string
game.mainNetwork.importWeights(weightsJson);
```

### View Training Statistics

```javascript
const stats = game.metricsTracker.getStats();
console.log(stats);
```

### Adjust Learning Parameters

```javascript
// Change learning rate
game.mainNetwork.setLearningRate(0.01);

// Change discount factor
game.mainNetwork.setGamma(0.99);

// Change exploration rate
game.aiController.setExplorationRate(0.2);
```

---

## 8. Next Steps

### For Players

1. **Master Manual Play**: Learn the physics and hazards
2. **Watch AI Learn**: Enable AI and observe its improvement
3. **Experiment**: Try different AI parameters
4. **Share Weights**: Export and share trained AI weights

### For Developers

1. **Read Documentation**:
   - [Full Game Documentation](Pitfall-Excitebike-AI-Game.md)
   - [API Reference](API-Reference.md)

2. **Explore Source Code**:
   - `dashboard/src/game/PitfallExcitebikeScene.ts` - Game logic
   - `dashboard/src/game/NeuralNetwork.ts` - AI implementation
   - `dashboard/src/game/types/index.ts` - Type definitions

3. **Extend the Game**:
   - Add new hazard types
   - Implement new AI architectures
   - Create difficulty levels
   - Add multiplayer support

### Further Reading

| Resource | Topic |
|----------|-------|
| [Phaser.js Docs](https://phaser.io/learn) | Game framework |
| [Deep RL Tutorial](https://spinningup.openai.com/) | Reinforcement learning |
| [DQN Paper](https://www.nature.com/articles/nature14236) | Original DQN research |

---

## Troubleshooting

### Game Won't Start

1. Check browser console for errors
2. Ensure all dependencies installed: `npm install`
3. Clear browser cache and reload

### Low Performance

1. Close other browser tabs
2. Reduce max hazards/treasures in config
3. Check browser hardware acceleration is enabled

### AI Not Learning

1. Ensure training is running (check training steps)
2. Try increasing exploration rate
3. Check reward signal (should be non-zero)
4. Verify state representation is normalized

### Weights Not Saving

1. Check localStorage is enabled
2. Clear old localStorage data
3. Try exporting/importing manually

---

*Last Updated: 2026-03-09*
*Version: 1.0.0*