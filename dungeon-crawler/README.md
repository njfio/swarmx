# Dungeon Crawler - AI-Powered Roguelike

A procedurally generated dungeon crawler game built with PhaserJS and TypeScript, featuring a reinforcement learning AI agent that learns to play and improve over time.

## Features

### Gameplay
- **Procedural Dungeon Generation**: BSP algorithm creates unique dungeon layouts
- **Player Combat**: Melee (sword) and ranged (shuriken) attacks
- **Multiple Enemy Types**: Slimes, Skeletons, Demons, and Bosses with distinct AI behaviors
- **Item System**: Health potions, shuriken packs, power-ups, and more
- **Floor Progression**: 10 dungeon levels with increasing difficulty
- **Minimap**: Real-time dungeon exploration tracking

### AI System
- **Q-Learning Agent**: Tabular reinforcement learning implementation
- **Experience Replay**: 10,000 transition buffer for training
- **Epsilon-Greedy Exploration**: Decaying exploration rate
- **Model Persistence**: Save/load trained models to localStorage
- **Training Visualization**: Watch the AI learn in real-time

### Graphics
- **Programmatic Assets**: All sprites generated via PhaserJS Graphics API
- **Dark Dungeon Aesthetic**: Dynamic lighting based on player proximity
- **Particle Effects**: Combat feedback and item collection effects
- **Smooth Animations**: Tile-based movement at 60 FPS

## Getting Started

### Prerequisites
- Node.js 18+
- npm or yarn

### Installation

```bash
# Clone the repository
git clone <repository-url>
cd dungeon-crawler

# Install dependencies
npm install

# Start development server
npm run dev
```

### Build for Production

```bash
npm run build
```

## Testing

The project includes comprehensive test coverage with vitest:

```bash
# Run all tests
npm run test

# Run tests in watch mode
npm run test:watch

# Generate coverage report
npm run test:coverage
```

### Test Coverage
- **90 tests** covering core systems
- Unit tests for utilities (MathUtils, EventBus)
- Entity type validation
- Integration tests for:
  - Player movement and combat
  - Item pickup system
  - AI training mechanics
  - Event system
  - Collision detection

## Controls

| Key | Action |
|-----|--------|
| WASD / Arrow Keys | Move player |
| Space | Melee attack |
| K | Throw shuriken |
| E | Interact (future) |
| M | Toggle minimap |
| ESC | Pause menu |

## AI Training

### Running AI Training
1. Launch the game
2. Select "AI Training Mode" from the menu
3. Watch the AI learn through episodes
4. Adjust training speed (1x, 2x, 5x, 10x)
5. Save/load trained models

### AI State Space (10 dimensions)
- Player health (normalized)
- Player position (normalized)
- Nearest enemy distance and health
- Nearest item distance
- Current floor level
- Shuriken count
- Enemies alive
- Stairs visibility

### AI Actions (10 actions)
- Move: Up, Down, Left, Right
- Attack: Melee, Shuriken (4 directions)
- Use item: Health potion

## Project Structure

```
src/
├── config/          # Game constants and AI hyperparameters
├── scenes/          # Phaser scenes (Boot, Menu, Game, Training, UI)
├── types/           # TypeScript interfaces and enums
├── utils/           # Utility functions (Math, EventBus, Storage)
├── main.ts          # Entry point
tests/
├── MathUtils.test.ts    # Math utility tests
├── EventBus.test.ts     # Event system tests
├── Entities.test.ts     # Entity type tests
└── Integration.test.ts  # Integration tests
```

## Configuration

### Game Constants (`src/config/game.config.ts`)
- Player stats (health, speed, damage)
- Enemy configurations per type
- Item effects and spawn rates
- Dungeon generation parameters
- Difficulty scaling per floor

### AI Hyperparameters
- Learning rate: 0.001
- Discount factor: 0.99
- Exploration decay: 0.995
- Batch size: 32
- Memory size: 10,000

## Tech Stack

- **PhaserJS 3.60**: Game framework
- **TypeScript 5.9**: Type safety
- **Vite**: Build tool
- **Vitest**: Testing framework

## License

ISC
