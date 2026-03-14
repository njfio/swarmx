# Ninja Dungeon RL

A roguelike dungeon crawler inspired by Ninja Gaiden with procedural generation and reinforcement learning AI agent.

## Overview

Ninja Dungeon RL is a browser-based game built with Phaser.js that features:

- **Procedural dungeon generation** using BSP (Binary Space Partition) algorithms
- **Ninja Gaiden-inspired gameplay** with wall-jumping, combos, and fast-paced combat
- **Deep Q-Network (DQN) AI agent** that learns to play the game using TensorFlow.js
- **Real-time training visualization** showing reward graphs, loss metrics, and exploration rates
- **Multiple dungeon themes** (Cave, Temple, Fortress) with pixel-art graphics
- **3 enemy types** with distinct AI behaviors (Soldier, Archer, Boss)

## Prerequisites

- **Node.js** 18.x or later
- **npm** 9.x or later
- A modern web browser (Chrome 90+, Firefox 88+, Safari 14+, Edge 90+)

## Installation

1. **Clone the repository** (if applicable) or ensure you're in the project directory:
   ```bash
   cd ninja-dungeon-rl
   ```

2. **Install dependencies**:
   ```bash
   npm install
   ```

   This will install:
   - Phaser.js (game engine)
   - TensorFlow.js (AI/ML framework)
   - TypeScript and build tools

## Building

### Development Build (with hot reload)
```bash
npm run build:dev
```
This creates an unminified build with source maps for debugging.

### Production Build (optimized)
```bash
npm run build
```
This creates a minified, optimized build for deployment.

### Type Checking
```bash
npm run typecheck
```
Runs TypeScript compiler to check for type errors without generating output.

### Linting
```bash
npm run lint
```
Checks code style and potential issues with ESLint.

## Running

### Development Server
```bash
npm start
```
This starts a development server at `http://localhost:8080` with:
- Hot module replacement (HMR)
- Live reloading
- Error overlay
- Source maps

The browser will automatically open to the game.

### Production Preview
After building, you can serve the production build:
```bash
npx serve dist
```

## Controls

### Keyboard
| Action | Keys |
|--------|------|
| Move Left | `←` or `A` |
| Move Right | `→` or `D` |
| Jump | `↑`, `W`, or `Space` |
| Attack | `J` or `Z` |
| Special | `K` or `X` |
| Use Item | `I` or `C` |
| Pause | `Escape` or `P` |
| Toggle Map | `M` or `Tab` |

### Gamepad
- **D-Pad/Stick**: Movement
- **A Button**: Jump
- **X Button**: Attack
- **Y Button**: Special
- **B Button**: Use Item
- **Start**: Pause
- **Select**: Toggle Map

## Game Features

### Dungeon Generation
- Random procedural layouts using BSP algorithm
- Configurable dimensions (40x40 to 100x100 tiles)
- Multiple room types (Start, Normal, Treasure, Boss, Secret)
- Guaranteed path to exit with optional loops

### Player Mechanics
- Wall-jumping and wall-sliding
- 3-hit combo system
- Coyote time (grace period for jumping after leaving platform)
- Health and inventory system
- Invincibility frames after damage

### Enemy AI
- **Soldier**: Melee patrol and chase behavior
- **Archer**: Ranged attacks with retreat patterns
- **Boss**: Aggressive with special attacks

### AI Training Mode
- DQN agent with experience replay
- Real-time training visualization
- Configurable hyperparameters
- Model save/load functionality

## Project Structure

```
src/
├── main.ts           # Application entry point
├── index.html        # HTML template
├── core/             # Core game systems
│   └── config.ts     # Game constants and configuration
├── scenes/           # Phaser.js scenes
│   ├── boot.ts       # Asset loading and initialization
│   ├── menu.ts       # Main menu
│   ├── game.ts       # Core gameplay
│   ├── training.ts   # AI training visualization
│   └── ui.ts         # HUD overlay
├── dungeon/          # Dungeon generation
│   └── generator.ts  # BSP dungeon generator
├── ai/               # AI agent
│   └── agent.ts      # DQN implementation
├── assets/           # Asset generation
│   └── sprites.ts    # Procedural sprite generation
└── types/            # TypeScript type definitions
    ├── index.ts      # Core shared types
    ├── entities.ts   # Player and enemy types
    ├── dungeon.ts    # Dungeon-related types
    ├── ai.ts         # AI agent types
    └── input.ts      # Input handling types
```

## Scripts Reference

| Script | Description |
|--------|-------------|
| `npm start` | Start development server with HMR |
| `npm run build` | Create production build |
| `npm run build:dev` | Create development build |
| `npm test` | Run test suite |
| `npm run test:watch` | Run tests in watch mode |
| `npm run test:coverage` | Run tests with coverage report |
| `npm run lint` | Check code style |
| `npm run lint:fix` | Auto-fix code style issues |
| `npm run typecheck` | Type check without building |
| `npm run clean` | Remove build artifacts |
| `npm run validate` | Run typecheck, lint, and tests |

## Configuration

### Game Settings (in `src/core/config.ts`)
- Tile size, gravity, player speed
- Enemy stats and behaviors
- Item drop rates and effects
- AI hyperparameters

### Webpack Configuration
The build system is configured for:
- TypeScript compilation with strict mode
- Code splitting (Phaser, TensorFlow.js, vendors)
- Source maps for debugging
- Asset optimization

### TypeScript Configuration
- ES2020 target with DOM support
- Path aliases for clean imports
- Strict type checking enabled

## Performance Notes

- **Target**: 60 FPS on mid-range devices (2018+ hardware)
- **AI Inference**: <5ms per frame
- **Dungeon Generation**: <100ms for 100x100 tiles
- **Memory**: <256MB including AI model

## Browser Compatibility

| Browser | Minimum Version |
|---------|----------------|
| Chrome | 90+ |
| Firefox | 88+ |
| Safari | 14+ |
| Edge | 90+ |

## Troubleshooting

### WebGL Not Available
If TensorFlow.js can't use WebGL, it will fall back to CPU. This is slower but functional.

### Performance Issues
- Reduce dungeon size in settings
- Disable AI training visualization
- Close other browser tabs

### Save Data
Game progress is stored in localStorage. Clear browser data to reset.

## License

MIT License - see LICENSE file for details.

## Credits

- Built with [Phaser.js](https://phaser.io/)
- AI powered by [TensorFlow.js](https://www.tensorflow.org/js)
- Pixel art generated procedurally with Canvas API
