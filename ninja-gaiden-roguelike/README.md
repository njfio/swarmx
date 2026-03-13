# Ninja Gaiden Roguelike - AI Dungeon Crawler

A procedurally generated dungeon crawler mashup of Ninja Gaiden and roguelike games, built with PhaserJS. Features an AI agent that learns to play the game using reinforcement learning.

## 🎮 Game Overview

Experience classic Ninja Gaiden-style combat in a procedurally generated roguelike dungeon. Each playthrough offers a unique dungeon layout with multiple room types, challenging enemies, and powerful bosses. Toggle between human and AI control to watch the neural network learn and improve its gameplay over time.

### Key Features

- **Procedural Dungeon Generation**: BSP algorithm creates unique dungeons each run
- **Ninja Gaiden Combat**: Sword strikes, shuriken projectiles, wall-jumps, and aerial attacks
- **Combo System**: Chain attacks for devastating 3+ hit combinations
- **Reinforcement Learning AI**: Custom Q-Learning neural network that learns to play
- **Multiple Enemy Types**: Grunts, ranged attackers, flying enemies, and challenging bosses
- **Progressive Difficulty**: Each level increases in challenge with tougher enemies
- **Power-up System**: Collect health, damage boosts, speed upgrades, and weapon enhancements
- **Zero External Assets**: All graphics generated procedurally at runtime

## 🚀 Quick Start

### Prerequisites

- Node.js 18+ 
- npm or yarn
- Modern web browser (Chrome 90+, Firefox 88+, Safari 14+, Edge 90+)

### Installation

```bash
# Clone the repository
cd ninja-gaiden-roguelike

# Install dependencies
npm install

# Start development server
npm run dev

# Build for production
npm run build

# Run tests
npm run test
```

### Running the Game

1. Open your browser to `http://localhost:5173` (or the port shown in terminal)
2. Click "Start Game" for human-controlled play
3. Click "AI Mode" to watch the AI learn and play
4. Press `M` to toggle between human and AI control during gameplay

## 🎯 How to Play

### Controls (Human Mode)

| Action | Keyboard | Gamepad |
|--------|----------|---------|
| Move Left | A / Left Arrow | Left Stick / D-Pad Left |
| Move Right | D / Right Arrow | Right Stick / D-Pad Right |
| Jump | W / Space / Up Arrow | A / X Button |
| Attack (Sword) | J / Z | X / Square Button |
| Throw Shuriken | K / X | B / Circle Button |
| Dodge/Roll | L / Shift | LB / L1 |
| Wall Jump | Jump while touching wall | Jump while touching wall |
| Toggle AI | M | Start + Select |

### Combat Mechanics

- **Sword Combo**: Press attack repeatedly for 3-hit combos
- **Aerial Attack**: Attack while jumping for downward strike
- **Wall Jump**: Jump off walls to reach higher areas
- **Shuriken**: Ranged projectile attack (limited ammo)
- **Invincibility Frames**: Brief invulnerability during dodge roll

### Dungeon Navigation

- Explore rooms connected by corridors
- Clear combat rooms of enemies to progress
- Find treasure rooms for power-ups
- Locate the exit room (stairs/portal) to advance levels
- Boss rooms contain challenging encounters with unique enemies

## 🤖 AI System

The game includes a reinforcement learning AI that learns to play through experience.

### How the AI Works

1. **State Observation**: AI observes player position, health, enemies, items, and room state
2. **Decision Making**: Neural network selects actions (move, jump, attack, special)
3. **Learning**: AI receives rewards/penalties based on performance
4. **Experience Replay**: Stores and learns from past experiences
5. **Model Persistence**: AI knowledge saved between sessions

### AI Controls

- **Toggle AI/Human**: Press `M` during gameplay
- **View AI Dashboard**: Access from main menu to see learning metrics
- **Reset AI**: Clear learned weights and start fresh
- **Adjust Parameters**: Modify learning rate, exploration, etc.

### AI Metrics Displayed

- Average score over last 100 games
- Survival time trends
- Win rate (levels completed)
- Action distribution
- Reward accumulation
- Exploration vs exploitation ratio

## 🏗️ Architecture

### Project Structure

```
ninja-gaiden-roguelike/
├── src/
│   ├── main.ts                 # Entry point and Phaser configuration
│   ├── config/
│   │   ├── game.config.ts      # Core game settings
│   │   ├── ai.config.ts        # AI hyperparameters
│   │   └── dungeon.config.ts   # Dungeon generation parameters
│   ├── scenes/
│   │   ├── BootScene.ts        # Asset generation
│   │   ├── PreloadScene.ts     # Loading screen
│   │   ├── MenuScene.ts        # Main menu
│   │   ├── GameScene.ts        # Core gameplay
│   │   ├── GameOverScene.ts    # End game screen
│   │   └── AIDashboardScene.ts # AI metrics visualization
│   ├── entities/
│   │   ├── Entity.ts           # Base entity class
│   │   ├── Player.ts           # Player character
│   │   ├── enemies/
│   │   │   ├── Enemy.ts        # Base enemy class
│   │   │   ├── GruntEnemy.ts   # Basic melee enemy
│   │   │   ├── RangedEnemy.ts  # Projectile enemy
│   │   │   ├── FlyingEnemy.ts  # Aerial enemy
│   │   │   └── BossEnemy.ts    # Boss with phases
│   │   └── items/
│   │       ├── Item.ts         # Base item class
│   │       ├── HealthPickup.ts
│   │       ├── PowerUp.ts
│   │       └── WeaponUpgrade.ts
│   ├── systems/
│   │   ├── DungeonGenerator.ts # BSP dungeon generation
│   │   ├── CombatSystem.ts     # Hitbox/hurtbox management
│   │   ├── ComboSystem.ts      # Combo tracking
│   │   ├── PhysicsSystem.ts    # Custom physics helpers
│   │   └── AudioManager.ts     # Sound management
│   ├── ai/
│   │   ├── AIController.ts     # Main AI orchestrator
│   │   ├── StateEncoder.ts     # Game state to features
│   │   ├── QNetwork.ts         # Neural network (TF.js)
│   │   ├── ExperienceReplay.ts # Experience buffer
│   │   ├── RewardSystem.ts     # Reward calculation
│   │   └── ModelPersistence.ts # Save/load to IndexedDB
│   ├── graphics/
│   │   ├── SpriteGenerator.ts  # Procedural sprite creation
│   │   ├── TilesetGenerator.ts # Tilemap tile generation
│   │   ├── ParticleFactory.ts  # Particle effects
│   │   └── colors.ts           # Color palette constants
│   ├── ui/
│   │   ├── HUD.ts              # Health, score, combo display
│   │   ├── Minimap.ts          # Dungeon minimap
│   │   ├── MenuUI.ts           # Menu components
│   │   └── AIDashboard.ts      # AI learning metrics
│   └── utils/
│       ├── Vector2.ts          # 2D vector math
│       ├── MathUtils.ts        # Helper functions
│       ├── EventEmitter.ts     # Custom event system
│       └── Constants.ts        # Game constants
├── tests/
│   ├── dungeon.test.ts
│   ├── combat.test.ts
│   └── ai.test.ts
├── public/
│   └── index.html
├── package.json
├── tsconfig.json
└── vite.config.ts
```

### Key Systems

#### Dungeon Generation (BSP Algorithm)

The Binary Space Partition algorithm divides the dungeon space recursively:
1. Split space into two regions (horizontal or vertical)
2. Continue splitting until minimum room size reached
3. Create rooms within each partition
4. Connect rooms with corridors
5. Place enemies and items based on room type

#### Combat System

- **Hitbox/Hurtbox**: Separate collision areas for attacks and damage
- **State Machine**: Player and enemy states (idle, attack, hurt, etc.)
- **Combo Tracking**: Window-based combo detection with timing
- **Damage Calculation**: Base damage modified by power-ups and combos

#### AI Learning System

- **Q-Learning**: Value-based reinforcement learning
- **Neural Network**: TensorFlow.js model for Q-value approximation
- **Experience Replay**: Buffer of state-action-reward-next state tuples
- **Reward Shaping**: Dense rewards for damage dealt, items collected, survival

## ⚙️ Configuration

### Game Configuration (`src/config/game.config.ts`)

```typescript
export const GAME_CONFIG = {
  width: 800,
  height: 600,
  pixelArt: true,
  physics: {
    gravity: { y: 800 },
    debug: false
  }
};
```

### Dungeon Configuration (`src/config/dungeon.config.ts`)

```typescript
export const DUNGEON_CONFIG = {
  minRooms: 5,
  maxRooms: 12,
  roomMinSize: 6,
  roomMaxSize: 12,
  levelMultiplier: 1.2  // Difficulty increase per level
};
```

### AI Configuration (`src/config/ai.config.ts`)

```typescript
export const AI_CONFIG = {
  learningRate: 0.001,
  discountFactor: 0.95,
  explorationRate: 1.0,
  explorationDecay: 0.995,
  minExploration: 0.01,
  hiddenLayers: [64, 32],
  trainingInterval: 4,
  batchSize: 32,
  memorySize: 10000
};
```

## 📚 Documentation

- [Architecture Overview](docs/ARCHITECTURE.md) - System design and component interactions
- [Implementation Summary](docs/IMPLEMENTATION_SUMMARY.md) - Technical decisions and what was built
- [Contributing Guide](CONTRIBUTING.md) - How to contribute to the project
- [Troubleshooting](docs/TROUBLESHOOTING.md) - Common issues and solutions
- [Changelog](CHANGELOG.md) - Version history and changes

## 🧪 Testing

```bash
# Run all tests
npm run test

# Run specific test file
npm run test -- dungeon

# Run with coverage
npm run test:coverage

# Watch mode
npm run test:watch
```

### Test Categories

- **Dungeon Tests**: Generation validity, connectivity, room placement
- **Combat Tests**: Hitbox detection, damage calculation, combo tracking
- **AI Tests**: State encoding, action selection, reward calculation
- **Entity Tests**: Player mechanics, enemy behaviors, item effects

## 🔧 Development

### Adding New Enemy Types

1. Create class extending `Enemy` in `src/entities/enemies/`
2. Implement required methods: `update()`, `takeDamage()`, `attack()`
3. Add sprite generation in `SpriteGenerator.ts`
4. Register in enemy spawn system

### Adding New Power-ups

1. Create class extending `Item` in `src/entities/items/`
2. Implement `applyEffect()` method
3. Add sprite and particle effects
4. Register in item spawn system

### Modifying AI Behavior

1. Adjust hyperparameters in `ai.config.ts`
2. Modify reward function in `RewardSystem.ts`
3. Change state representation in `StateEncoder.ts`
4. Adjust network architecture in `QNetwork.ts`

## 📊 Performance

### Target Specifications

- **Frame Rate**: 60 FPS on modern browsers
- **Load Time**: Under 5 seconds initial load
- **Memory**: Under 512MB usage
- **AI Inference**: Under 16ms per decision (60Hz)

### Optimization Techniques

- Object pooling for enemies and projectiles
- Spatial partitioning for collision detection
- Sprite batching for rendering
- TensorFlow.js WebGL backend for AI
- Lazy loading for room generation

## 🐛 Troubleshooting

### Common Issues

**Game won't start**
- Check browser console for errors
- Ensure WebGL is supported and enabled
- Clear browser cache and reload

**Low frame rate**
- Reduce particle effects in settings
- Lower dungeon size in config
- Disable AI dashboard when not needed

**AI not learning**
- Check exploration rate isn't too low
- Verify reward function is working
- Ensure experience replay buffer is filling

**Audio not playing**
- Click/interact with page first (browser policy)
- Check browser audio permissions
- Try different browser

## 📝 License

MIT License - See LICENSE file for details

## 🤝 Contributing

1. Fork the repository
2. Create feature branch (`git checkout -b feature/amazing-feature`)
3. Commit changes (`git commit -m 'Add amazing feature'`)
4. Push to branch (`git push origin feature/amazing-feature`)
5. Open Pull Request

### Code Style

- TypeScript with strict mode
- ESLint for linting
- Prettier for formatting
- JSDoc comments for public APIs

## 🙏 Acknowledgments

- Phaser.js game framework
- TensorFlow.js for ML capabilities
- Ninja Gaiden series for combat inspiration
- Roguelike genre for dungeon generation concepts
