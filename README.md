# Roguelike Dungeon Crawler AI

A procedurally generated roguelike dungeon crawler game with an AI agent that learns and improves using Q-learning reinforcement learning.

## Features

### Game Features
- **Procedural Dungeon Generation**: Binary Space Partitioning (BSP) algorithm creates unique random dungeons
- **Tile-based Movement**: WASD or arrow keys for manual control
- **Combat System**: Bump-to-attack mechanic with damage calculation
- **Multiple Enemy Types**: Rats, Skeletons, and Demons with unique stats
- **Collectible Items**: Health potions restore player health
- **Level Progression**: Descend stairs to deeper levels with increased difficulty
- **Visual Health Bars**: Health displayed for player and all enemies
- **Score Tracking**: Points for defeating enemies and collecting items

### AI Features
- **Q-Learning Agent**: Autonomous AI using reinforcement learning
- **State Discretization**: Converts continuous game state to discrete states
- **Epsilon-Greedy Exploration**: Balances exploration vs exploitation
- **Persistent Learning**: Q-table saved to localStorage across sessions
- **Toggle Control**: Switch between AI and manual play anytime
- **Learning Statistics**: View episodes, epsilon, and average reward

## How to Play

1. Open `index.html` in a modern web browser
2. The AI will start playing automatically
3. Click "Toggle AI" to switch to manual control (WASD/Arrows)
4. Watch the AI improve over multiple episodes!
5. Click "Reset AI" to clear learned knowledge and start fresh

## Controls

### Manual Mode
- **W / ↑**: Move up
- **A / ←**: Move left
- **S / ↓**: Move down
- **D / →**: Move right

### AI Mode
- AI controls the player automatically
- Watch decisions in real-time
- AI learns from rewards/penalties

## Technical Details

### Architecture
- **Phaser 3**: Game framework for rendering and physics
- **BSP Algorithm**: Binary Space Partitioning for dungeon generation
- **Q-Learning**: Reinforcement learning for AI agent
- **Procedural Sprites**: All graphics generated via Canvas API

### AI Learning
- **State Space**: Health, enemy distance/angle, item distance/angle, stairs distance, enemies nearby, combat status
- **Action Space**: Move up, down, left, right, or wait
- **Rewards**: +10 for kills, +5 for items, +50 for stairs, -0.1 per step, -100 for death
- **Persistence**: Q-table saved to localStorage after each episode

### File Structure
```
/
├── index.html              # Main HTML file with UI
├── js/
│   ├── game.js            # Phaser game configuration
│   ├── scenes/
│   │   ├── BootScene.js   # Asset generation and loading
│   │   ├── GameScene.js   # Core gameplay logic
│   │   └── UIScene.js     # UI overlay scene
│   ├── entities/
│   │   ├── Player.js      # Player class
│   │   ├── Enemy.js       # Enemy class
│   │   └── Item.js        # Collectible item class
│   ├── systems/
│   │   ├── DungeonGenerator.js  # BSP dungeon generation
│   │   ├── CombatSystem.js      # Combat resolution
│   │   └── QLearningAI.js       # Q-learning AI agent
│   └── utils/
│       ├── Constants.js         # Game configuration
│       └── SpriteGenerator.js   # Procedural sprite creation
└── README.md              # This file
```

## Browser Support

- Chrome 90+
- Firefox 88+
- Edge 90+

## Development

No build process required. Simply serve the files via a local web server:

```bash
# Python 3
python -m http.server

# Node.js
npx http-server
```

Then open http://localhost:8000 in your browser.

## License

MIT License - Feel free to use and modify!
