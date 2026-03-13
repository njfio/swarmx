# Contributing to Ninja Gaiden Roguelike

Thank you for your interest in contributing to Ninja Gaiden Roguelike! This document provides guidelines and instructions for contributing to this project.

## Table of Contents

- [Code of Conduct](#code-of-conduct)
- [Getting Started](#getting-started)
- [Development Workflow](#development-workflow)
- [Coding Standards](#coding-standards)
- [Architecture Guidelines](#architecture-guidelines)
- [Testing](#testing)
- [Pull Request Process](#pull-request-process)
- [Areas for Contribution](#areas-for-contribution)

## Code of Conduct

This project adheres to a Code of Conduct that all contributors are expected to follow. Please read [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) before contributing.

Key principles:
- Be respectful and inclusive
- Focus on constructive feedback
- Help create a positive environment for all contributors

## Getting Started

### Prerequisites

Before you begin, ensure you have:

- **Node.js** (v18 or higher)
- **npm** or **yarn**
- **Git**
- A modern code editor (VS Code recommended)
- Basic knowledge of:
  - TypeScript
  - Phaser 3 game framework
  - Game development concepts

### Setting Up Development Environment

1. **Fork and Clone the Repository**

```bash
# Fork the repository on GitHub, then:
git clone https://github.com/YOUR-USERNAME/ninja-gaiden-roguelike.git
cd ninja-gaiden-roguelike
```

2. **Install Dependencies**

```bash
npm install
```

3. **Start Development Server**

```bash
npm run dev
```

The game will be available at `http://localhost:3000`

4. **Verify Setup**

- Open the game in your browser
- Check that the game loads without errors
- Verify hot-reload is working by making a small change

## Development Workflow

### Branch Strategy

We use a simplified Git workflow:

```
main (stable release)
  ↑
develop (integration branch)
  ↑
feature/your-feature (your work)
```

1. Create a feature branch from `develop`:
```bash
git checkout develop
git pull origin develop
git checkout -b feature/your-feature-name
```

2. Make your changes, commit frequently
3. Push and create a Pull Request to `develop`

### Commit Message Guidelines

Follow conventional commits format:

```
type(scope): description

[optional body]

[optional footer]
```

**Types:**
- `feat`: New feature
- `fix`: Bug fix
- `docs`: Documentation changes
- `style`: Code style changes (formatting, semicolons, etc.)
- `refactor`: Code refactoring
- `test`: Adding or updating tests
- `chore`: Maintenance tasks

**Examples:**
```
feat(combat): add aerial attack combo system
fix(dungeon): resolve room overlap generation bug
docs(readme): update installation instructions
ai(learning): improve reward shaping for combat
```

## Coding Standards

### TypeScript Guidelines

1. **Use strict TypeScript mode**
   - All code must pass TypeScript compilation with no errors
   - Avoid `any` type; use proper typing

2. **Naming Conventions**

```typescript
// Classes: PascalCase
class EnemyController {}

// Interfaces: PascalCase with 'I' prefix optional
interface GameState {}
interface IGameConfig {}

// Functions/Methods: camelCase
function calculateDamage() {}

// Constants: UPPER_SNAKE_CASE
const MAX_HEALTH = 100;

// Private members: prefix with underscore or use private keyword
private _health: number;
private health: number;
```

3. **File Organization**

```typescript
// File structure order:
// 1. Imports (external, then internal)
// 2. Types/Interfaces
// 3. Constants
// 4. Class/Function definition
// 5. Exports
```

4. **Documentation**

All public APIs must have JSDoc comments:

```typescript
/**
 * Calculates damage based on attacker stats and combo multiplier
 * 
 * @param baseDamage - The base damage value
 * @param comboCount - Current combo hit count
 * @param multiplier - Additional damage multiplier
 * @returns The final calculated damage
 */
function calculateDamage(
  baseDamage: number,
  comboCount: number,
  multiplier: number = 1.0
): number {
  // Implementation
}
```

### Code Style

We use ESLint for code style enforcement. Run:

```bash
npm run lint
```

**Key Style Rules:**
- Use 2 spaces for indentation
- Use single quotes for strings
- Always use semicolons
- Trailing commas in multiline structures
- Max line length: 100 characters

## Architecture Guidelines

### Scene-Based Architecture

When adding new scenes:

1. Create scene file in `src/scenes/`
2. Extend `Phaser.Scene`
3. Register in `src/main.ts`
4. Follow the scene lifecycle (preload, create, update)

```typescript
export class MyScene extends Phaser.Scene {
  constructor() {
    super({ key: 'MyScene' });
  }

  init(data: SceneData): void {
    // Initialize scene with data
  }

  preload(): void {
    // Load scene-specific assets
  }

  create(): void {
    // Create game objects
  }

  update(time: number, delta: number): void {
    // Update loop
  }

  shutdown(): void {
    // Cleanup when scene ends
  }
}
```

### Entity System

When creating new entities:

1. Extend the base `Entity` class (if exists)
2. Implement required interfaces
3. Use composition for behaviors

```typescript
export class Enemy extends Phaser.Physics.Arcade.Sprite {
  private health: number;
  private damage: number;
  private stateMachine: StateMachine;

  constructor(scene: Phaser.Scene, x: number, y: number, config: EnemyConfig) {
    super(scene, x, y, config.texture);
    
    // Initialize physics
    scene.physics.add.existing(this);
    
    // Set properties from config
    this.health = config.health;
    this.damage = config.damage;
    
    // Setup state machine
    this.stateMachine = new StateMachine(this);
  }
}
```

### AI System

When modifying the AI system:

1. State representation is critical - ensure features are normalized
2. Reward shaping affects learning significantly - document changes
3. Test AI changes over multiple episodes (50+)
4. Ensure model persistence still works

```typescript
// Example: Adding a new state feature
export class StateEncoder {
  encode(gameState: GameState): number[] {
    return [
      // Existing features...
      gameState.playerHealth / 100, // Normalized to 0-1
      
      // New feature - must be normalized
      gameState.wallSliding ? 1 : 0,
    ];
  }
}
```

## Testing

### Running Tests

```bash
# Run all tests
npm test

# Run tests with UI
npm run test:ui

# Run specific test file
npm test -- dungeon.test.ts
```

### Writing Tests

Tests use Vitest. Place tests in `tests/` directory:

```typescript
import { describe, it, expect } from 'vitest';
import { DungeonGenerator } from '../src/systems/DungeonGenerator';

describe('DungeonGenerator', () => {
  it('should generate minimum required rooms', () => {
    const generator = new DungeonGenerator();
    const dungeon = generator.generate(1);
    
    expect(dungeon.rooms.length).toBeGreaterThanOrEqual(5);
  });

  it('should have valid room connections', () => {
    const generator = new DungeonGenerator();
    const dungeon = generator.generate(1);
    
    dungeon.rooms.forEach(room => {
      expect(room.connections.length).toBeGreaterThan(0);
    });
  });
});
```

### Test Coverage Goals

- Core systems: 80%+ coverage
- Combat calculations: 90%+ coverage
- AI reward system: 85%+ coverage
- Dungeon generation: 80%+ coverage

## Pull Request Process

### Before Submitting

1. **Ensure your code works**
   - Run `npm run dev` and test manually
   - Run `npm test` - all tests pass
   - Run `npm run lint` - no errors
   - Run `npm run build` - builds successfully

2. **Update documentation**
   - Update README if adding features
   - Update API docs if changing interfaces
   - Add JSDoc comments to new code

3. **Write clear commit messages**

### PR Template

When creating a PR, include:

```markdown
## Description
Brief description of changes

## Type of Change
- [ ] Bug fix
- [ ] New feature
- [ ] Breaking change
- [ ] Documentation update

## Testing
- [ ] Tested locally
- [ ] Added/updated tests
- [ ] All tests pass

## Screenshots (if applicable)
[Add screenshots for visual changes]

## Checklist
- [ ] Code follows project style
- [ ] Self-reviewed code
- [ ] Documentation updated
- [ ] No new warnings
```

### Review Process

1. At least one maintainer review required
2. All CI checks must pass
3. No merge conflicts
4. Squash merge to develop branch

## Areas for Contribution

### High Priority

1. **AI System Improvements**
   - Double DQN implementation
   - Prioritized experience replay
   - Better state representation
   - Reward shaping tuning

2. **Combat System**
   - New attack types
   - Weapon variety
   - Better hitbox system
   - Combo extensions

3. **Dungeon Generation**
   - More room templates
   - Traps and hazards
   - Secret rooms
   - Better connectivity

### Medium Priority

4. **Enemy AI**
   - Pathfinding (A*)
   - Group behaviors
   - More enemy types
   - Boss improvements

5. **Visual Polish**
   - Screen shake
   - Better particles
   - Animation improvements
   - UI enhancements

6. **Audio System**
   - Dynamic music
   - Sound effects
   - Audio manager

### Good First Issues

Look for issues labeled `good-first-issue`:
- Documentation improvements
- Bug fixes
- Small feature additions
- Code cleanup

## Questions?

- Open an issue for questions
- Join discussions in existing issues
- Check the [docs/](docs/) folder for more information

## License

By contributing, you agree that your contributions will be licensed under the same license as the project (MIT License).

---

Thank you for contributing to Ninja Gaiden Roguelike! 🥷🎮