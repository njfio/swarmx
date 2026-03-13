# Changelog

All notable changes to the Ninja Gaiden Roguelike project.

## [1.1.0] - 2024-01-16

### Added

#### Documentation
- **Comprehensive README.md** - Complete rewrite with badges, architecture diagrams, and detailed sections
- **CONTRIBUTING.md** - Full contribution guidelines including coding standards, workflow, and PR process
- **CODE_OF_CONDUCT.md** - Community guidelines based on Contributor Covenant
- **LICENSE** - MIT License file
- **docs/AI_SYSTEM.md** - Detailed AI learning system documentation covering:
  - Deep Q-Learning algorithm explanation
  - State representation (22 features) with feature descriptions
  - Action space (14 discrete actions) breakdown
  - Reward function design and rationale
  - Neural network architecture details
  - Training process and hyperparameters
  - Exploration vs exploitation strategy
  - Model persistence system
  - Performance metrics and tuning guide

#### Code Documentation
- Enhanced AIController.ts with comprehensive JSDoc comments
- Added inline comments explaining algorithm choices
- Documented state tracking variables and their purposes
- Added explanations for training timing and persistence logic

### Changed
- README.md now includes performance targets, browser support, and configuration examples
- API.md reference updated with better formatting
- Improved project structure documentation

## [1.0.0] - 2024-01-15

### Added

#### Core Systems
- Phaser 3 game engine with arcade physics
- Scene management (Boot, Preload, Menu, Game, GameOver, AI Dashboard)
- Procedural asset generation (no external files needed)
- Responsive design (800x600 to 1920x1080)

#### Dungeon Generation
- BSP (Binary Space Partition) algorithm
- 5 room types: Start, Combat, Treasure, Boss, Exit
- L-shaped corridor connections
- Dynamic enemy and item spawning

#### Player Systems
- Movement with acceleration
- Jumping (standard and wall jump)
- Wall sliding mechanics
- Sword attacks with 3-hit combo system
- Shuriken projectiles
- Health (100 HP) and lives (3)

#### Enemy AI
- Grunt enemy (melee, patrols and charges)
- Ranged enemy (projectiles, maintains distance)
- Flying enemy (aerial swooping attacks)
- Boss enemy (multi-phase patterns)
- State machine AI (Patrol → Chase → Attack)

#### Combat System
- Hitbox/hurtbox collision detection
- Damage calculation with combo multiplier
- Knockback physics
- Particle effects (hit sparks, explosions)
- Invincibility frames

#### AI Learning System
- Q-Learning with custom neural network
- 22-dimensional state space
- 14 discrete actions
- Experience replay buffer (10,000 capacity)
- Dense reward shaping
- Model persistence to localStorage
- Real-time learning dashboard

#### UI/HUD
- Health bar with color coding
- Score counter with combo multiplier
- Lives and level display
- Minimap with room layout
- AI mode indicator
- AI metrics dashboard

### Technical
- TypeScript with strict mode
- Vite build system
- Modular architecture
- 60 FPS target performance

## [0.9.0] - 2024-01-10

### Added
- Initial project setup
- Basic Phaser 3 configuration
- Player character with movement
- Simple dungeon layout

### Changed
- Migrated from JavaScript to TypeScript

## [0.8.0] - 2024-01-05

### Added
- Project scaffolding
- Vite build configuration
- Package dependencies

---

## Known Issues

### Version 1.0.0

1. **Dungeon Generation**
   - Rare room overlap on small maps
   - Occasional unreachable areas (very rare)

2. **AI Learning**
   - Takes 50+ episodes to show improvement
   - May discover suboptimal strategies

3. **Browser Compatibility**
   - Safari audio requires user interaction
   - Mobile touch controls are basic

4. **Performance**
   - Many particles can cause frame drops
   - Large dungeons take longer to generate

## Security

- No external network requests during gameplay
- localStorage only for high scores and AI model
- No eval() or dynamic code execution
