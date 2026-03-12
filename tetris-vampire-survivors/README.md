# Tetris x Vampire Survivors - AI Learning Edition

A Phaser.js game combining Tetris and Vampire Survivors mechanics with a Deep Q-Network (DQN) AI that learns and improves through reinforcement learning.

## Features

### Core Gameplay
- **Tetris Mechanics**: Standard 7-bag tetromino randomizer, wall kicks, lock delay, ghost piece
- **Vampire Survivors Mechanics**: Enemy waves, XP orbs, leveling, upgrades, boss encounters
- **Combat Integration**: Line clears deal AoE damage to enemies; each piece type has a unique weapon effect

### AI System
- **Deep Q-Network (DQN)**: Pure JavaScript neural network implementation
- **Experience Replay**: 50K transition buffer for stable training
- **Target Network**: Periodic updates for training stability
- **Epsilon-Greedy Exploration**: Decay from 1.0 to 0.01

### Game Modes
1. **Train AI**: High-speed training with visual feedback
2. **Watch AI**: Observe trained AI at normal speed
3. **Play**: Human control mode

## Project Structure

```
tetris-vampire-survivors/
├── index.html              # Entry point
├── package.json            # Dependencies
├── vite.config.js          # Build configuration
├── test-balance.js         # Balance testing runner
├── src/
│   ├── css/
│   │   └── style.css       # UI styling
│   └── js/
│       ├── main.js         # Game initialization
│       ├── config.js       # All configurable parameters
│       ├── game/
│       │   ├── GameScene.js      # Main Phaser scene
│       │   ├── TetrisBoard.js    # Grid and piece management
│       │   ├── EnemyManager.js   # Enemy spawning and waves
│       │   └── UpgradeSystem.js  # Level-up choices
│       ├── ai/
│       │   ├── AIAgent.js        # Main AI controller
│       │   ├── DQN.js            # Deep Q-Learning algorithm
│       │   ├── NeuralNetwork.js  # Custom NN implementation
│       │   ├── ReplayBuffer.js   # Experience storage
│       │   ├── StateEncoder.js   # Game state → observation vector
│       │   └── RewardCalculator.js # Reward shaping
│       ├── ui/
│       │   └── MenuScene.js      # Mode selection menu
│       └── testing/
│           ├── GameBalanceTester.js   # Balance analysis tools
│           └── BalanceTestRunner.js   # Test utilities
```

## Installation

```bash
cd tetris-vampire-survivors
npm install
npm run dev
```

## Commands

```bash
npm run dev          # Start development server
npm run build        # Production build
npm run test         # Run unit tests
npm run test:balance # Run balance analysis
```

## AI System Architecture

### State Representation (231 features)
- **Grid**: 200 binary values (10×20 cells)
- **Current Piece**: One-hot type (7) + rotation (4) + position (4)
- **Next/Hold Pieces**: One-hot encoding (14)
- **Derived Features**: Column heights (10), holes (1), bumpiness (1)
- **Enemies**: Nearest 10 enemies position/health/type (40)
- **Player State**: Health, XP, level (3)
- **Game Stats**: Score, wave, lines, combo (4)

### Action Space (8 actions)
1. NONE
2. MOVE_LEFT
3. MOVE_RIGHT
4. ROTATE_CW
5. ROTATE_CCW
6. SOFT_DROP
7. HARD_DROP
8. HOLD

### Reward Shaping
- Line clears: +1.0 per line, +0.5 bonus per additional line
- Tetris (4 lines): +2.0 bonus
- Enemy kill: +0.5
- Boss kill: +5.0
- Level up: +2.0
- Survival: +0.01 per frame
- Damage taken: -0.1 per HP
- Death: -10.0

## Game Balance Testing

The project includes comprehensive balance testing utilities:

```bash
npm run test:balance
```

Tests evaluate:
- **Scoring Balance**: Line clear rewards, combo multipliers
- **Difficulty Curve**: Wave progression, enemy scaling
- **Upgrade Balance**: Power variance across upgrades
- **Weapon Balance**: DPS comparison, effectiveness
- **AI Potential**: State space size, learnability
- **Game Duration**: Average game length analysis

## Game Balance Testing

The project includes comprehensive balance testing utilities for analyzing and tuning game parameters.

### Quick Start

```bash
npm run test:balance
```

### What Gets Tested

| Test | Description | Key Metrics |
|------|-------------|-------------|
| **Scoring Balance** | Line clear rewards, combo multipliers | Tetris multiplier, score rates |
| **Difficulty Curve** | Wave progression, enemy scaling | Total scaling, spike detection |
| **Upgrade Balance** | Power variance across upgrades | Power scores, variance |
| **Weapon Balance** | DPS comparison, effectiveness | DPS ratio, efficiency |
| **AI Potential** | State space size, learnability | Observation size, reward ratios |
| **Game Duration** | Average game length analysis | Duration, waves survived |

### Balance Score Interpretation

| Score | Rating | Action |
|-------|--------|--------|
| 90-100 | Excellent | No changes needed |
| 70-89 | Good | Minor tuning recommended |
| 50-69 | Fair | Address flagged issues |
| 30-49 | Poor | Significant rebalancing |
| 0-29 | Critical | Major overhaul required |

### Available Classes

- **GameBalanceTester**: Main orchestrator for all balance tests
- **MetricsCollector**: Statistical analysis of game metrics
- **GameSimulator**: Fast game simulations without rendering
- **BalanceTestRunner**: CLI and browser test runner
- **BalanceTuner**: Interactive configuration tuning helper

### Full Documentation

See [docs/GAME_BALANCE_TESTING.md](docs/GAME_BALANCE_TESTING.md) for:
- Complete API reference for all classes
- Configuration options and thresholds
- Balance analysis algorithms
- Customization and extension guide
- Troubleshooting tips

## Balance Tuning

The `BalanceTuner` class helps apply test recommendations to improve game balance.

### Using BalanceTuner

```javascript
import { GameBalanceTester, BalanceTuner } from './src/js/testing/BalanceTestRunner.js';

// Run tests
const tester = new GameBalanceTester();
const results = await tester.runFullTestSuite();

// Create tuner and get suggestions
const tuner = new BalanceTuner();
const suggestions = tuner.suggestChanges(results);

// Review suggestions
suggestions.forEach(s => {
  console.log(`${s.parameter}: ${s.currentValue} → ${s.suggestedValue}`);
  console.log(`  Reason: ${s.reason}`);
});

// Apply a suggestion
tuner.applySuggestion(suggestions[0]);

// Reset if needed
tuner.reset();
```

### Example Suggestions

| Test Result | Suggested Change | Effect |
|-------------|------------------|--------|
| Low tetris multiplier | Increase `SCORE_TETRIS` | More incentive for 4-line clears |
| Slow difficulty scaling | Increase `ENEMIES_PER_WAVE_INCREASE` | Faster enemy growth |
| High state space | Increase `AI.HIDDEN_LAYERS` | More NN capacity |

## Configuration

All game parameters are centralized in `src/js/config.js`:

```javascript
// Key parameters to tune:
CONFIG.LINE_CLEAR.SCORES      // [0, 100, 300, 500, 800]
CONFIG.WAVES.DIFFICULTY_SCALE // 1.2 (per wave multiplier)
CONFIG.AI.LEARNING_RATE       // 0.001
CONFIG.AI.EPSILON_DECAY       // 0.995
```

## Controls

### Human Play Mode
- **←→**: Move piece
- **↑**: Rotate clockwise
- **Z**: Rotate counter-clockwise
- **↓**: Soft drop
- **Space**: Hard drop
- **C**: Hold piece

## Weapon Effects by Piece Type

| Piece | Weapon    | Effect                              |
|-------|-----------|-------------------------------------|
| I     | Laser     | Full-width horizontal beam          |
| O     | Shield    | Temporary damage absorption         |
| T     | Explosion | Large area-of-effect damage         |
| S     | Poison    | Damage-over-time in area            |
| Z     | Fire      | Line projectile with burn           |
| J     | Ice       | Area slow effect                    |
| L     | Lightning | Chain lightning to multiple enemies |

## Performance Targets

- 60 FPS during normal play
- AI inference < 100ms per decision
- Support for 150+ enemies on screen
- Training acceleration up to 20x speed

## License

MIT
