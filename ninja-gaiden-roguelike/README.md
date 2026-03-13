# Ninja Gaiden Roguelike - AI Dungeon Crawler

A roguelike dungeon crawler mashup inspired by Ninja Gaiden, built with PhaserJS, featuring procedurally generated dungeons, Ninja Gaiden-style combat, and an AI that learns and improves through reinforcement learning.

## 🎮 Game Features

- **Procedural Dungeon Generation**: Each playthrough features a unique dungeon layout
- **Ninja Gaiden Combat**: Wall-jumping, aerial attacks, combo system, and shuriken projectiles
- **Multiple Enemy Types**: Grunt, Ranged, Flying enemies with a Boss enemy
- **AI Learning System**: Watch an AI learn to play the game through reinforcement learning
- **Pixel Art Graphics**: All sprites generated procedurally (no external assets needed)

## 🚀 Quick Start

### Prerequisites

- Node.js 18+ 
- npm or yarn
- Modern web browser (Chrome 90+, Firefox 88+, Safari 14+, Edge 90+)

### Installation

```bash
# Clone the repository
git clone <repository-url>
cd ninja-gaiden-roguelike

# Install dependencies
npm install

# Start development server
npm run dev
```

The game will be available at `http://localhost:3000`

### Build for Production

```bash
npm run build
```

Output will be in the `dist/` directory.

## 🎯 Controls

| Key | Action |
|-----|--------|
| `←` `→` | Move left/right |
| `↑` / `Space` | Jump |
| `Z` | Melee attack |
| `X` | Throw shuriken |
| `A` | Toggle AI control |
| `Enter` | Confirm/Restart |
| `ESC` | Back to menu |

## 📁 Project Structure

```
ninja-gaiden-roguelike/
├── src/
│   ├── main.ts                 # Entry point, Phaser configuration
│   ├── config/
│   │   └── game.config.ts      # Game constants and settings
│   ├── scenes/
│   │   ├── BootScene.ts        # Asset generation (first scene)
│   │   ├── PreloadScene.ts     # Loading screen
│   │   ├── MenuScene.ts        # Main menu
│   │   ├── GameScene.ts        # Core gameplay
│   │   ├── GameOverScene.ts    # Game over/restart screen
│   │   └── AIDashboardScene.ts # AI metrics visualization
│   ├── graphics/
│   │   ├── SpriteGenerator.ts  # Procedural sprite creation
│   │   └── TilesetGenerator.ts # Tilemap tile generation
│   └── ai/                     # AI learning system (coming soon)
├── index.html                  # HTML entry point
├── package.json                # Dependencies and scripts
├── tsconfig.json               # TypeScript configuration
└── vite.config.ts              # Vite bundler configuration
```

## 🏗️ Architecture

### Scene Flow

```
BootScene → PreloadScene → MenuScene → GameScene
                                          ↓
                                    GameOverScene
                                          ↓
                                    MenuScene (loop)
                                    
              MenuScene → AIDashboardScene → MenuScene
```

### Core Systems

1. **Asset Generation** (`SpriteGenerator`, `TilesetGenerator`)
   - All graphics created procedurally using Canvas API
   - No external image files required
   - Consistent pixel art aesthetic

2. **Dungeon Generation** (Coming in `DungeonGenerator`)
   - Binary Space Partition (BSP) algorithm
   - Room types: Start, Combat, Treasure, Boss, Exit
   - Corridor connections between rooms

3. **Combat System** (Implemented in `GameScene`)
   - Hitbox/hurtbox collision detection
   - Combo tracking
   - Knockback and invincibility frames

4. **AI Learning System** (Planned)
   - Q-Learning with neural network
   - State representation from game state
   - Reward shaping for learning
   - Model persistence via IndexedDB

## 🛠️ Development

### Available Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start development server with hot reload |
| `npm run build` | Build for production |
| `npm run preview` | Preview production build locally |
| `npm run lint` | Run ESLint |
| `npm test` | Run tests with Vitest |

### Configuration

Game settings can be adjusted in `src/config/game.config.ts`:

```typescript
// Example: Adjust player movement speed
PLAYER_SPEED: 200,        // pixels per second
PLAYER_JUMP_FORCE: -400,  // upward velocity
```

### Adding New Enemies

1. Add sprite generation in `SpriteGenerator.ts`
2. Create spawn entry in `GameScene.spawnEnemies()`
3. Configure health, damage, and behavior

### Adding New Items

1. Add sprite generation in `SpriteGenerator.ts`
2. Create spawn entry in `GameScene.spawnItems()`
3. Handle collection in `GameScene.handleItemCollection()`

## 🤖 AI System (Planned)

The AI learning system will use:

- **Q-Learning** with experience replay
- **Neural Network** via TensorFlow.js
- **State Features**: Player position, health, nearest enemy, nearest item
- **Actions**: Move left/right, jump, attack, throw shuriken
- **Rewards**: Score increases, damage dealt, rooms cleared, survival time

### AI Dashboard

View real-time AI learning metrics:
- Score history over games
- Exploration rate decay
- Action distribution
- Win rate improvement

## 🎨 Graphics

All sprites are generated programmatically using Phaser's Graphics API:

- **Player**: 16x24 pixels with animations (idle, run, jump, attack, death)
- **Enemies**: Various sizes with unique designs
- **Tiles**: 16x16 pixel tiles for dungeon walls, floors, platforms
- **Particles**: Effects for attacks, pickups, and deaths

## 🔧 Technical Details

### Tech Stack

- **Game Engine**: Phaser 3.60+
- **Language**: TypeScript 5.3+
- **Build Tool**: Vite 5.0+
- **AI/ML**: TensorFlow.js 4.17+ (planned)
- **Testing**: Vitest

### Performance Targets

- 60 FPS on modern browsers
- Initial load < 5 seconds
- Memory usage < 512MB
- AI inference < 16ms per frame

### Browser Support

| Browser | Minimum Version |
|---------|----------------|
| Chrome | 90+ |
| Firefox | 88+ |
| Safari | 14+ |
| Edge | 90+ |

## 🐛 Known Issues

- AI system not yet implemented (placeholder behavior in GameScene)
- Dungeon generation is simplified (single room with platforms)
- No audio/sound effects yet
- Boss enemy not fully implemented

## 📝 License

[MIT License](LICENSE)

## 🤝 Contributing

Contributions are welcome! Please read the contributing guidelines before submitting PRs.

## 📚 Resources

- [Phaser 3 Documentation](https://phaser.io/docs)
- [TensorFlow.js Guide](https://www.tensorflow.org/js/guide)
- [Reinforcement Learning Introduction](https://www.ibm.com/topics/reinforcement-learning)
