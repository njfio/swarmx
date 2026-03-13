# Contributing to Ninja Gaiden Roguelike

Thank you for your interest in contributing to this project! This guide will help you get started.

## Table of Contents

- [Code of Conduct](#code-of-conduct)
- [Getting Started](#getting-started)
- [Development Setup](#development-setup)
- [Project Structure](#project-structure)
- [Coding Standards](#coding-standards)
- [Making Changes](#making-changes)
- [Testing](#testing)
- [Submitting Changes](#submitting-changes)

## Code of Conduct

- Be respectful and constructive in discussions
- Focus on the technical aspects of contributions
- Help others learn and grow
- Report bugs clearly with reproduction steps

## Getting Started

### Prerequisites

- Node.js 18+ (LTS recommended)
- npm or yarn
- Git
- Modern code editor (VS Code recommended)

### Fork and Clone

1. Fork the repository on GitHub
2. Clone your fork locally:
```bash
git clone https://github.com/YOUR_USERNAME/ninja-gaiden-roguelike.git
cd ninja-gaiden-roguelike
```

3. Add upstream remote:
```bash
git remote add upstream https://github.com/ORIGINAL/ninja-gaiden-roguelike.git
```

## Development Setup

```bash
# Install dependencies
npm install

# Start development server with hot reload
npm run dev

# Run tests
npm run test

# Build for production
npm run build

# Preview production build
npm run preview
```

## Project Structure

```
src/
├── ai/              # AI learning system
├── config/          # Configuration files
├── scenes/          # Phaser scenes
├── systems/         # Game systems (combat, dungeon, etc.)
├── entities/        # Game entities (player, enemies, items)
├── graphics/        # Procedural graphics generation
├── ui/              # UI components
└── utils/           # Utility functions
```

## Coding Standards

### TypeScript Guidelines

1. **Use strict TypeScript**: All code must pass type checking
2. **Explicit return types**: Add return types to public methods
3. **Interface-first**: Define interfaces before implementations
4. **No `any`**: Avoid using `any` type; use `unknown` if necessary

```typescript
// Good
public calculateDamage(base: number, multiplier: number): number {
  return base * multiplier;
}

// Bad
public calculateDamage(base, multiplier) {
  return base * multiplier;
}
```

### Naming Conventions

| Type | Convention | Example |
|------|-----------|---------|
| Classes | PascalCase | `PlayerController` |
| Interfaces | PascalCase with I prefix (optional) | `GameState` or `IGameState` |
| Methods | camelCase | `calculateReward()` |
| Constants | UPPER_SNAKE_CASE | `MAX_HEALTH` |
| Private members | camelCase with underscore prefix | `_internalState` |
| Files | PascalCase for classes, camelCase for utilities | `Player.ts`, `mathUtils.ts` |

### Code Organization

1. **Imports first**: Group imports by type (external, internal, types)
2. **Class order**: 
   - Static properties
   - Private properties
   - Constructor
   - Public methods
   - Private methods
3. **Related code together**: Keep related functions near each other

```typescript
// Imports
import Phaser from 'phaser';
import { GAME_CONFIG } from '../config/game.config';
import type { GameState } from '../config/ai.config';

export class ExampleClass {
  // Static
  private static readonly MAX_VALUE = 100;
  
  // Properties
  private _value: number = 0;
  public isActive: boolean = true;
  
  // Constructor
  constructor(initialValue: number) {
    this._value = initialValue;
  }
  
  // Public methods
  public getValue(): number {
    return this._value;
  }
  
  // Private methods
  private validateValue(value: number): boolean {
    return value >= 0 && value <= ExampleClass.MAX_VALUE;
  }
}
```

### Comments and Documentation

1. **JSDoc for public APIs**: All public methods should have JSDoc comments
2. **Inline comments**: Explain *why*, not *what*
3. **TODO comments**: Use `TODO:` prefix for future improvements

```typescript
/**
 * Calculates the reward for the AI agent based on game events
 * @param events - Game events that occurred this frame
 * @returns The calculated reward value
 */
public calculateReward(events: GameEvents): number {
  let reward = 0;
  
  // Reward for killing enemies (encourages combat)
  if (events.enemiesKilled > 0) {
    reward += REWARDS.ENEMY_KILL * events.enemiesKilled;
  }
  
  // TODO: Add bonus for perfect combos
  
  return reward;
}
```

## Making Changes

### Branch Naming

Use descriptive branch names:
- `feature/add-new-enemy-type`
- `bugfix/fix-dungeon-generation`
- `refactor/improve-ai-training`
- `docs/update-readme`

### Commit Messages

Follow conventional commits:
```
type(scope): description

[optional body]

[optional footer]
```

Types:
- `feat`: New feature
- `fix`: Bug fix
- `refactor`: Code refactoring
- `docs`: Documentation
- `test`: Adding tests
- `chore`: Maintenance

Examples:
```
feat(combat): add aerial combo attacks

- Added new jump attack animations
- Implemented combo chain detection
- Updated hitbox calculations

Closes #42
```

```
fix(dungeon): prevent room overlap in generation

Rooms now check minimum distance before placement.
```

### Adding New Features

#### New Enemy Type

1. Create enemy class in `src/entities/enemies/`:
```typescript
export class NewEnemy extends Enemy {
  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y, 'new_enemy');
    this.setupStats();
  }
  
  protected setupStats(): void {
    this.health = 30;
    this.damage = 15;
    this.speed = 100;
  }
  
  protected updateAI(): void {
    // Implement enemy behavior
  }
}
```

2. Add sprite generation in `SpriteGenerator.ts`
3. Register in enemy spawn system
4. Add to documentation

#### New Power-up

1. Create item class in `src/entities/items/`:
```typescript
export class NewPowerUp extends Item {
  protected applyEffect(player: Player): void {
    // Apply power-up effect
  }
}
```

2. Add sprite and particle effects
3. Register in item spawn system
4. Update HUD if needed

#### Modifying AI Behavior

1. **Reward function**: Edit `src/ai/RewardSystem.ts`
2. **State representation**: Edit `src/ai/StateEncoder.ts`
3. **Network architecture**: Edit `src/ai/QNetwork.ts`
4. **Action space**: Edit `src/config/ai.config.ts`

## Testing

### Running Tests

```bash
# Run all tests
npm run test

# Run with coverage
npm run test:coverage

# Watch mode
npm run test:watch
```

### Writing Tests

Tests should be placed in the `tests/` directory with `.test.ts` extension:

```typescript
import { describe, it, expect } from 'vitest';
import { DungeonGenerator } from '../src/systems/DungeonGenerator';

describe('DungeonGenerator', () => {
  it('should generate minimum required rooms', () => {
    const generator = new DungeonGenerator();
    const dungeon = generator.generate(1);
    
    expect(dungeon.rooms.length).toBeGreaterThanOrEqual(5);
  });
  
  it('should have start and exit rooms', () => {
    const generator = new DungeonGenerator();
    const dungeon = generator.generate(1);
    
    const hasStart = dungeon.rooms.some(r => r.type === 'start');
    const hasExit = dungeon.rooms.some(r => r.type === 'exit');
    
    expect(hasStart).toBe(true);
    expect(hasExit).toBe(true);
  });
});
```

### Test Categories

- **Unit tests**: Test individual functions/classes
- **Integration tests**: Test system interactions
- **AI tests**: Test learning convergence

## Submitting Changes

### Pull Request Process

1. Update your fork with latest upstream changes:
```bash
git fetch upstream
git rebase upstream/main
```

2. Push your changes:
```bash
git push origin feature/your-feature
```

3. Create Pull Request with:
   - Clear title describing the change
   - Description of what was changed and why
   - Screenshots/videos for visual changes
   - Reference to related issues

4. Wait for review and address feedback

### PR Checklist

- [ ] Code follows project style guidelines
- [ ] Self-review completed
- [ ] Comments added for complex logic
- [ ] Documentation updated
- [ ] Tests added/updated
- [ ] No new TypeScript errors
- [ ] Game runs without errors
- [ ] AI system still functions correctly

## Areas for Contribution

### High Priority

- [ ] Add more enemy types with unique behaviors
- [ ] Implement additional attack combos
- [ ] Improve AI reward function
- [ ] Add sound effects and music
- [ ] Create more dungeon room templates

### Medium Priority

- [ ] Add mobile touch controls
- [ ] Implement gamepad vibration
- [ ] Add particle effect variety
- [ ] Create tutorial system
- [ ] Add achievement system

### Low Priority

- [ ] Add replay system
- [ ] Create level editor
- [ ] Add multiplayer support
- [ ] Implement custom shaders

## Getting Help

- Open an issue for bugs
- Start a discussion for questions
- Join community chat (if available)

## Recognition

Contributors will be acknowledged in:
- README.md contributors section
- In-game credits
- Release notes

Thank you for contributing!
