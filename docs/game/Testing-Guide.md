# Testing Guide

## Table of Contents

1. [Testing Overview](#1-testing-overview)
2. [Test Setup](#2-test-setup)
3. [Running Tests](#3-running-tests)
4. [Test Categories](#4-test-categories)
5. [Writing Tests](#5-writing-tests)
6. [Coverage](#6-coverage)
7. [CI/CD Integration](#7-cicd-integration)

---

## 1. Testing Overview

### Testing Philosophy

The game follows a comprehensive testing strategy:

- **Unit Tests**: Test individual functions and classes in isolation
- **Integration Tests**: Test interactions between components
- **Performance Tests**: Verify performance targets are met
- **AI Behavior Tests**: Validate AI learning and decision-making

### Test Structure

```
dashboard/src/game/
├── __tests__/
│   ├── NeuralNetwork.test.ts      # AI system tests
│   ├── GameState.test.ts          # Game state tests
│   ├── Physics.test.ts            # Physics engine tests
│   └── integration/
│       └── GameAI.test.ts         # Full game + AI tests
├── NeuralNetwork.ts
└── ...
```

---

## 2. Test Setup

### Prerequisites

```bash
# Install dependencies
npm install

# Install test dependencies (included in package.json)
# - vitest
# - @vitest/coverage-v8
# - @testing-library/react
# - @testing-library/jest-dom
# - jsdom
```

### Configuration

The project uses Vitest for testing. Configuration is in `vitest.config.ts`:

```typescript
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      exclude: ['node_modules/', 'src/test/']
    }
  }
});
```

### Test Setup File

```typescript
// src/test/setup.ts
import '@testing-library/jest-dom';
import { vi } from 'vitest';

// Mock localStorage
const localStorageMock = {
  getItem: vi.fn(),
  setItem: vi.fn(),
  removeItem: vi.fn(),
  clear: vi.fn()
};
global.localStorage = localStorageMock;

// Mock requestAnimationFrame
global.requestAnimationFrame = (cb: FrameRequestCallback) => {
  return setTimeout(cb, 16);
};
```

---

## 3. Running Tests

### Available Commands

| Command | Description |
|---------|-------------|
| `npm test` | Run tests in watch mode |
| `npm run test:run` | Run tests once |
| `npm run test:coverage` | Run tests with coverage |
| `npm run test:ui` | Open Vitest UI |
| `npm run test:watch` | Run tests in watch mode |

### Running Specific Tests

```bash
# Run NeuralNetwork tests only
npm test -- NeuralNetwork

# Run with verbose output
npm test -- --reporter=verbose

# Run specific test file
npm test -- src/game/__tests__/NeuralNetwork.test.ts

# Run tests matching pattern
npm test -- -t "should forward"
```

### Watch Mode

Watch mode automatically reruns tests when files change:

```bash
npm test
```

Press `h` to see available commands:
- `a` - Run all tests
- `f` - Run only failed tests
- `p` - Filter by filename
- `t` - Filter by test name

---

## 4. Test Categories

### 4.1 Neural Network Tests

Located in `__tests__/NeuralNetwork.test.ts`

| Test Group | Coverage |
|------------|----------|
| Constructor | Architecture initialization, weight initialization |
| Forward Pass | Output shape, input padding/truncation, NaN prevention |
| Training | Weight updates, gradient flow, stability |
| Batch Training | Q-learning, loss calculation |
| Soft Update | Target network updates |
| Weight Management | Copy, clone, serialization |
| Mutation | Genetic algorithm support |
| Hyperparameters | Learning rate, gamma settings |

### 4.2 Game State Tests (Planned)

| Test Group | Coverage |
|------------|----------|
| State Initialization | Default values, configuration |
| State Updates | Score, distance, heat calculations |
| State Transitions | Playing → Game Over → Restart |
| State Validation | Boundary checks, NaN prevention |

### 4.3 Physics Tests (Planned)

| Test Group | Coverage |
|------------|----------|
| Velocity Updates | Acceleration, friction, air resistance |
| Collision Detection | Bounding boxes, terrain intersection |
| Ground Detection | Touching/blocked states |
| Jump Mechanics | Velocity, cooldown |
| Tilt Mechanics | Angular velocity, angle limits |

### 4.4 Integration Tests (Planned)

| Test Group | Coverage |
|------------|----------|
| Game + AI | Full game loop with AI decisions |
| State + Rendering | State updates trigger renders |
| Input + Physics | Input affects physics correctly |
| Training Loop | Experience collection and training |

---

## 5. Writing Tests

### Test Structure

```typescript
import { describe, it, expect, beforeEach, vi } from 'vitest';

describe('ComponentName', () => {
  // Setup
  let component: ComponentType;

  beforeEach(() => {
    component = new ComponentType();
  });

  describe('methodName', () => {
    it('should behave correctly under normal conditions', () => {
      // Arrange
      const input = createInput();
      
      // Act
      const result = component.methodName(input);
      
      // Assert
      expect(result).toBe(expectedValue);
    });

    it('should handle edge cases', () => {
      // Test edge cases
    });

    it('should throw on invalid input', () => {
      expect(() => component.methodName(invalidInput))
        .toThrow('Expected error message');
    });
  });
});
```

### Best Practices

1. **One Assertion Per Test**: Each test should verify one behavior
2. **Descriptive Names**: Test names should describe the expected behavior
3. **Arrange-Act-Assert**: Structure tests clearly
4. **Isolated Tests**: Tests should not depend on each other
5. **Mock External Dependencies**: Use mocks for I/O, timers, etc.

### Testing Neural Network

```typescript
describe('NeuralNetwork', () => {
  it('should produce deterministic output for same input', () => {
    const network = new NeuralNetwork(10, 5, 3);
    const input = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0];
    
    const output1 = network.forward(input);
    const output2 = network.forward(input);
    
    expect(output1).toEqual(output2);
  });

  it('should reduce loss after training', () => {
    const network = new NeuralNetwork(10, 5, 1);
    const input = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
    const target = [1.0];
    
    const lossBefore = Math.pow(target[0] - network.forward(input)[0], 2);
    
    for (let i = 0; i < 100; i++) {
      network.train(input, target);
    }
    
    const lossAfter = Math.pow(target[0] - network.forward(input)[0], 2);
    
    expect(lossAfter).toBeLessThan(lossBefore);
  });
});
```

### Testing Game Physics

```typescript
describe('MotorcyclePhysics', () => {
  it('should accelerate when throttle applied', () => {
    const physics = new MotorcyclePhysics();
    physics.accelerate(1.0);
    
    expect(physics.velocity.x).toBeGreaterThan(0);
  });

  it('should not exceed max speed', () => {
    const physics = new MotorcyclePhysics();
    
    for (let i = 0; i < 1000; i++) {
      physics.accelerate(1.0);
      physics.update(0.016);
    }
    
    expect(physics.velocity.x).toBeLessThanOrEqual(MAX_SPEED);
  });

  it('should apply gravity when airborne', () => {
    const physics = new MotorcyclePhysics();
    physics.grounded = false;
    const initialY = physics.position.y;
    
    physics.update(0.1);
    
    expect(physics.velocity.y).toBeGreaterThan(0);
    expect(physics.position.y).toBeGreaterThan(initialY);
  });
});
```

### Mocking Phaser

```typescript
import { vi } from 'vitest';

// Mock Phaser
vi.mock('phaser', () => ({
  Scene: class MockScene {
    add = {
      graphics: vi.fn(() => ({
        fillStyle: vi.fn().mockReturnThis(),
        fillRect: vi.fn().mockReturnThis(),
        fillCircle: vi.fn().mockReturnThis()
      }))
    };
    physics = {
      world: {
        gravity: { y: 0 },
        enable: vi.fn()
      }
    };
    cameras = {
      main: {
        startFollow: vi.fn(),
        setBounds: vi.fn()
      }
    };
  }
}));
```

---

## 6. Coverage

### Coverage Targets

| Component | Target | Current |
|-----------|--------|---------|
| NeuralNetwork | 90% | ~85% |
| ExperienceReplay | 95% | ~90% |
| AIMetricsTracker | 90% | ~85% |
| Game Scene | 80% | Not tested |
| Physics | 85% | Not tested |
| UI Components | 70% | Not tested |

### Running Coverage

```bash
npm run test:coverage
```

### Coverage Report

Coverage reports are generated in `coverage/`:

```
coverage/
├── index.html          # Interactive HTML report
├── coverage-final.json # JSON data
└── lcov.info          # LCOV format for CI
```

### Interpreting Coverage

| Metric | Description | Target |
|--------|-------------|--------|
| Statements | % of code statements executed | >80% |
| Branches | % of if/else branches taken | >75% |
| Functions | % of functions called | >85% |
| Lines | % of lines executed | >80% |

---

## 7. CI/CD Integration

### GitHub Actions

```yaml
# .github/workflows/test.yml
name: Tests

on: [push, pull_request]

jobs:
  test:
    runs-on: ubuntu-latest
    
    steps:
      - uses: actions/checkout@v3
      
      - name: Setup Node.js
        uses: actions/setup-node@v3
        with:
          node-version: '18'
          cache: 'npm'
          cache-dependency-path: dashboard/package-lock.json
      
      - name: Install dependencies
        run: cd dashboard && npm ci
      
      - name: Run tests
        run: cd dashboard && npm run test:run
      
      - name: Run coverage
        run: cd dashboard && npm run test:coverage
      
      - name: Upload coverage
        uses: codecov/codecov-action@v3
        with:
          directory: dashboard/coverage
```

### Pre-commit Hooks

```bash
# .husky/pre-commit
#!/bin/sh
. "$(dirname "$0")/_/husky.sh"

cd dashboard
npm run test:run
npm run lint
```

### Quality Gates

| Gate | Requirement |
|------|-------------|
| All tests pass | 0 failures |
| Coverage threshold | >80% lines |
| No console errors | 0 errors |
| Lint clean | 0 warnings |

---

## Appendix: Test Utilities

### Custom Matchers

```typescript
// src/test/matchers.ts
import { expect } from 'vitest';

expect.extend({
  toBeWithinRange(received: number, floor: number, ceiling: number) {
    const pass = received >= floor && received <= ceiling;
    return {
      pass,
      message: () => `expected ${received} to be within range ${floor} - ${ceiling}`
    };
  },
  
  toHaveNoNaNValues(received: number[]) {
    const pass = received.every(n => !isNaN(n));
    return {
      pass,
      message: () => `expected array to have no NaN values, found at indices: ${
        received.map((n, i) => isNaN(n) ? i : -1).filter(i => i >= 0)
      }`
    };
  }
});

// Type declarations
declare module 'vitest' {
  interface Assertion<T = any> {
    toBeWithinRange(floor: number, ceiling: number): void;
    toHaveNoNaNValues(): void;
  }
}
```

### Test Fixtures

```typescript
// src/test/fixtures.ts
export const createMockGameState = () => ({
  score: 0,
  distance: 0,
  speed: 0,
  heat: 0,
  grounded: true,
  gameOver: false,
  aiEnabled: false
});

export const createMockMotorcycleState = () => ({
  x: 100,
  y: 500,
  velocityX: 0,
  velocityY: 0,
  angle: 0,
  angularVelocity: 0,
  heat: 0,
  grounded: true,
  onVine: false
});

export const createMockExperience = (overrides = {}) => ({
  state: new Array(128).fill(0),
  action: 0,
  reward: 1,
  nextState: new Array(128).fill(0),
  done: false,
  ...overrides
});
```

---

*Last Updated: 2026-03-09*
*Version: 1.0.0*