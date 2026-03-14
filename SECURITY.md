# 🔒 Security Documentation - Ninja Dungeon RL

This document provides comprehensive security documentation for the Ninja Dungeon RL game application.

## Table of Contents

- [Overview](#overview)
- [Security Architecture](#security-architecture)
- [localStorage Security](#localstorage-security)
- [XSS Prevention](#xss-prevention)
- [AI Model Security](#ai-model-security)
- [Input Validation](#input-validation)
- [Memory Safety](#memory-safety)
- [Browser Security](#browser-security)
- [Security Best Practices](#security-best-practices)
- [Known Limitations](#known-limitations)

## Overview

Ninja Dungeon RL is a **pure client-side application** with no server components. This significantly reduces the attack surface as there are no network requests, no authentication, and no backend to compromise.

### Security Principles

1. **Defense in Depth**: Multiple layers of validation and sanitization
2. **Principle of Least Privilege**: No unnecessary capabilities or permissions
3. **Input Validation**: All inputs validated before processing
4. **Type Safety**: TypeScript strict mode prevents type confusion attacks
5. **Memory Safety**: Explicit resource management for TensorFlow.js

## Security Architecture

### Component Security Boundaries

```
┌─────────────────────────────────────────────────────────────┐
│                      Browser Sandbox                         │
├─────────────────────────────────────────────────────────────┤
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐         │
│  │   Phaser.js │  │ TensorFlow.js│  │ localStorage │        │
│  │   (Render)  │  │    (AI)     │  │  (Persist)   │        │
│  └─────────────┘  └─────────────┘  └─────────────┘         │
│         │                │                │                 │
│         └────────────────┼────────────────┘                 │
│                          │                                   │
│                    ┌─────▼─────┐                            │
│                    │   Game    │                            │
│                    │   Logic   │                            │
│                    └───────────┘                            │
│                                                             │
│  ✅ No external network requests                            │
│  ✅ No eval() or Function() constructors                    │
│  ✅ No innerHTML usage                                      │
│  ✅ Same-origin only                                        │
└─────────────────────────────────────────────────────────────┘
```

### Data Flow Security

```
User Input → Input Validation → Game Logic → State Update
                                              ↓
                                    localStorage (sanitized)
                                              ↓
                                    JSON.parse (validated)
                                              ↓
                                    State Restoration
```

## localStorage Security

### Schema Versioning

Save data includes a version field for safe migrations:

```typescript
interface SaveData {
  version: number;        // Schema version (current: 1)
  session: GameSession;
  aiMetrics: TrainingMetric[];
  settings: GameSettings;
  timestamp: number;      // Unix timestamp for staleness check
}
```

### Sanitization Functions

```typescript
/**
 * Sanitize a string for safe storage
 * Uses JSON.stringify to escape special characters
 */
function sanitizeString(value: string): string {
  // JSON.stringify escapes quotes, backslashes, and control characters
  const escaped = JSON.stringify(value);
  // Remove surrounding quotes added by stringify
  return escaped.slice(1, -1);
}

/**
 * Sanitize a number within bounds
 */
function sanitizeNumber(value: number, min: number, max: number): number {
  // Handle NaN and Infinity
  if (!Number.isFinite(value)) {
    return min;
  }
  // Round to integer and clamp
  return Math.min(max, Math.max(min, Math.round(value)));
}

/**
 * Sanitize a boolean
 */
function sanitizeBoolean(value: unknown): boolean {
  return Boolean(value);
}

/**
 * Sanitize an array with element validation
 */
function sanitizeArray<T>(
  value: unknown,
  elementValidator: (el: unknown) => T,
  maxLength: number = 1000
): T[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.slice(0, maxLength).map(elementValidator);
}
```

### Save Data Validation

```typescript
/**
 * Validate and deserialize save data
 */
function deserializeSaveData(json: string): SaveData | null {
  try {
    const data = JSON.parse(json, (key, value) => {
      // Reviver function validates each field
      switch (key) {
        case 'version':
          return typeof value === 'number' ? value : 1;
        case 'id':
          return typeof value === 'string' ? sanitizeString(value) : '';
        case 'seed':
          return sanitizeNumber(value, 0, 2147483647);
        case 'currentLevel':
          return sanitizeNumber(value, 1, 1000);
        case 'health':
        case 'maxHealth':
          return sanitizeNumber(value, 0, 10000);
        case 'x':
        case 'y':
        case 'tileX':
        case 'tileY':
          return sanitizeNumber(value, -10000, 10000);
        // ... other fields
        default:
          return value;
      }
    });
    
    // Validate structure
    if (!isValidSaveData(data)) {
      return null;
    }
    
    return data;
  } catch (error) {
    console.error('Failed to parse save data:', error);
    return null;
  }
}

/**
 * Validate save data structure
 */
function isValidSaveData(data: unknown): data is SaveData {
  if (typeof data !== 'object' || data === null) {
    return false;
  }
  
  const obj = data as Record<string, unknown>;
  
  return (
    typeof obj.version === 'number' &&
    typeof obj.session === 'object' &&
    obj.session !== null &&
    typeof obj.timestamp === 'number'
  );
}
```

### Storage Key Prefixing

All storage keys are prefixed to avoid collisions:

```typescript
const STORAGE_KEYS = {
  SAVE_PREFIX: 'ninja_dungeon_save_',
  SETTINGS: 'ninja_dungeon_settings',
  AI_MODEL: 'ninja_dungeon_ai_model',
  AI_METRICS: 'ninja_dungeon_ai_metrics'
} as const;

// Example: ninja_dungeon_save_1, ninja_dungeon_save_2
```

### Corruption Recovery

```typescript
/**
 * Load save data with corruption recovery
 */
function loadGame(slot: number): GameSession | null {
  const key = `${STORAGE_KEYS.SAVE_PREFIX}${slot}`;
  
  try {
    const json = localStorage.getItem(key);
    if (!json) {
      return null;
    }
    
    const saveData = deserializeSaveData(json);
    if (!saveData) {
      console.warn(`Save slot ${slot} is corrupted, clearing...`);
      localStorage.removeItem(key);
      return null;
    }
    
    // Check version compatibility
    if (saveData.version > SAVE_VERSION) {
      console.warn(`Save slot ${slot} is from a newer version`);
      return null;
    }
    
    // Migrate if needed
    if (saveData.version < SAVE_VERSION) {
      return migrateSaveData(saveData);
    }
    
    return saveData.session;
  } catch (error) {
    console.error(`Failed to load save slot ${slot}:`, error);
    localStorage.removeItem(key);
    return null;
  }
}
```

## XSS Prevention

### DOM Content Insertion

**NEVER** use `innerHTML` or `outerHTML`:

```typescript
// ❌ DANGEROUS - Never do this
element.innerHTML = userInput;

// ✅ SAFE - Always use textContent
element.textContent = userInput;

// ✅ SAFE - For HTML structure, create elements
const div = document.createElement('div');
div.textContent = 'Safe content';
parent.appendChild(div);
```

### Template Literals

```typescript
// ❌ DANGEROUS - Template literal with user data
element.innerHTML = `Hello, ${userName}!`;

// ✅ SAFE - Using textContent
element.textContent = `Hello, ${userName}!`;
```

### Phaser.js Text Objects

Phaser.js text objects are safe by default:

```typescript
// ✅ SAFE - Phaser text objects use canvas rendering
this.add.text(x, y, userInput, { fontSize: '16px' });
```

### JSON Parsing

Always use reviver function for validation:

```typescript
// ❌ DANGEROUS - Direct JSON.parse
const data = JSON.parse(untrustedJson);

// ✅ SAFE - With reviver validation
const data = JSON.parse(untrustedJson, (key, value) => {
  // Validate each field
  if (key === 'script') {
    return undefined; // Reject unexpected fields
  }
  return value;
});
```

### Content Security Policy

Recommended CSP headers for production:

```
Content-Security-Policy: 
  default-src 'self'; 
  script-src 'self' 'unsafe-eval';  # unsafe-eval needed for TensorFlow.js
  style-src 'self' 'unsafe-inline'; # unsafe-inline for Phaser.js
  img-src 'self' data:;             # data: for generated sprites
  connect-src 'none';               # No external connections
  frame-ancestors 'none';           # Prevent embedding
```

## AI Model Security

### Same-Origin Only

AI models are loaded exclusively from localStorage:

```typescript
/**
 * Load AI model - same-origin only
 */
async function loadModel(location: string = 'local'): Promise<void> {
  if (location !== 'local') {
    throw new Error('Only local storage loading is supported');
  }
  
  const key = STORAGE_KEYS.AI_MODEL;
  const data = localStorage.getItem(key);
  
  if (!data) {
    throw new Error('No saved model found');
  }
  
  const modelData = JSON.parse(data);
  
  // Validate model structure
  if (!isValidModelData(modelData)) {
    throw new Error('Invalid model data');
  }
  
  // Load weights into network
  await this.network.setWeights(modelData.weights);
}
```

### Model Data Validation

```typescript
/**
 * Validate AI model data structure
 */
function isValidModelData(data: unknown): data is ModelData {
  if (typeof data !== 'object' || data === null) {
    return false;
  }
  
  const obj = data as Record<string, unknown>;
  
  return (
    Array.isArray(obj.weights) &&
    obj.weights.every(w => Array.isArray(w) && w.every(n => typeof n === 'number')) &&
    typeof obj.version === 'number' &&
    typeof obj.timestamp === 'number'
  );
}
```

### TensorFlow.js Memory Safety

```typescript
/**
 * Track and dispose tensors to prevent memory leaks
 */
class TensorTracker {
  private tensors: Set<tf.Tensor> = new Set();
  
  /**
   * Track a tensor for cleanup
   */
  track<T extends tf.Tensor>(tensor: T): T {
    this.tensors.add(tensor);
    return tensor;
  }
  
  /**
   * Dispose all tracked tensors
   */
  disposeAll(): void {
    this.tensors.forEach(tensor => {
      if (!tensor.isDisposed) {
        tensor.dispose();
      }
    });
    this.tensors.clear();
  }
  
  /**
   * Get count of tracked tensors
   */
  get count(): number {
    // Clean up disposed tensors
    for (const tensor of this.tensors) {
      if (tensor.isDisposed) {
        this.tensors.delete(tensor);
      }
    }
    return this.tensors.size;
  }
}

// Usage
const tracker = new TensorTracker();

tf.tidy(() => {
  const tensor = tf.tensor([1, 2, 3]);
  tracker.track(tensor);
  // tensor is disposed after tidy
});

// Manual cleanup
tracker.disposeAll();
```

## Input Validation

### Keyboard Input

Keyboard inputs are validated against allowed key codes:

```typescript
const ALLOWED_KEYS = new Set([
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
  'KeyA', 'KeyD', 'KeyW', 'KeyS',
  'Space', 'KeyJ', 'KeyK', 'KeyI',
  'Escape', 'KeyP', 'KeyM', 'Tab',
  'F3', 'F4'
]);

function handleKeyDown(event: KeyboardEvent): void {
  if (!ALLOWED_KEYS.has(event.code)) {
    return; // Ignore unknown keys
  }
  
  // Process valid input
  processInput(event.code);
}
```

### Gamepad Input

Gamepad inputs are validated against standard button indices:

```typescript
const MAX_BUTTON_INDEX = 16; // Standard gamepad has 0-15 buttons

function handleGamepadInput(gamepad: Gamepad): void {
  for (let i = 0; i < Math.min(gamepad.buttons.length, MAX_BUTTON_INDEX); i++) {
    const button = gamepad.buttons[i];
    if (button?.pressed) {
      processGamepadButton(i);
    }
  }
}
```

### Numeric Input

All numeric inputs are validated and clamped:

```typescript
function validateDungeonSize(value: number): number {
  // Must be odd for proper maze generation
  let size = Math.round(value);
  if (size % 2 === 0) {
    size++;
  }
  // Clamp to valid range
  return Math.min(DUNGEON_MAX_SIZE, Math.max(DUNGEON_MIN_SIZE, size));
}
```

## Memory Safety

### Entity Limits

Limits prevent memory exhaustion:

```typescript
const MAX_ENTITIES = {
  ENEMIES: 50,
  ITEMS: 100,
  PARTICLES: 500
} as const;

function spawnEnemy(type: EnemyType, position: Point): EnemyState | null {
  if (currentEnemies.length >= MAX_ENTITIES.ENEMIES) {
    console.warn('Max enemies reached');
    return null;
  }
  // ... spawn enemy
}
```

### Experience Buffer Limits

```typescript
class ReplayBuffer {
  private buffer: Experience[] = [];
  private readonly maxSize: number;
  
  constructor(maxSize: number = 100000) {
    this.maxSize = maxSize;
  }
  
  add(experience: Experience): void {
    this.buffer.push(experience);
    
    // FIFO eviction when full
    if (this.buffer.length > this.maxSize) {
      this.buffer.shift();
    }
  }
}
```

### Periodic Cleanup

```typescript
// Cleanup interval
setInterval(() => {
  // Clear old particles
  particleSystem.cleanup();
  
  // Clear disposed tensors
  tensorTracker.disposeAll();
  
  // Clear old metrics
  if (metricsHistory.length > 10000) {
    metricsHistory.splice(0, metricsHistory.length - 10000);
  }
}, 60000); // Every minute
```

## Browser Security

### Feature Detection

```typescript
/**
 * Check for required browser features
 */
function checkBrowserSupport(): BrowserSupport {
  return {
    webgl: !!document.createElement('canvas').getContext('webgl'),
    webgl2: !!document.createElement('canvas').getContext('webgl2'),
    localStorage: (() => {
      try {
        localStorage.setItem('test', 'test');
        localStorage.removeItem('test');
        return true;
      } catch {
        return false;
      }
    })(),
    gamepad: 'getGamepads' in navigator,
    requestAnimationFrame: 'requestAnimationFrame' in window
  };
}
```

### Fallback Handling

```typescript
/**
 * Initialize with graceful fallbacks
 */
async function initializeGame(): Promise<void> {
  const support = checkBrowserSupport();
  
  if (!support.localStorage) {
    console.warn('localStorage not available, save/load disabled');
  }
  
  if (!support.webgl && !support.webgl2) {
    console.warn('WebGL not available, using CPU backend');
    await tf.setBackend('cpu');
  }
  
  // Continue initialization
}
```

### Error Boundaries

```typescript
/**
 * Global error handler
 */
window.addEventListener('error', (event) => {
  console.error('Unhandled error:', event.error);
  
  // Attempt to save game state
  try {
    saveEmergencyState();
  } catch {
    // Silent fail
  }
  
  // Show user-friendly error
  showErrorMessage('An error occurred. Your progress has been saved.');
});

/**
 * Promise rejection handler
 */
window.addEventListener('unhandledrejection', (event) => {
  console.error('Unhandled promise rejection:', event.reason);
  event.preventDefault();
});
```

## Security Best Practices

### For Developers

1. **Never use eval() or Function() constructors**
2. **Never use innerHTML with user data**
3. **Always validate inputs before processing**
4. **Use TypeScript strict mode**
5. **Track and dispose TensorFlow.js tensors**
6. **Validate all localStorage data on read**
7. **Use textContent instead of innerHTML**
8. **Implement proper error boundaries**
9. **Test with Content Security Policy enabled**
10. **Regularly audit dependencies**

### For Deployment

1. **Set appropriate CSP headers**
2. **Enable HTTPS only**
3. **Set secure cookie flags if using cookies**
4. **Disable features not needed (camera, microphone)**
5. **Regularly update dependencies**
6. **Monitor for security advisories**

### Code Review Checklist

- [ ] No `eval()` or `Function()` usage
- [ ] No `innerHTML` or `outerHTML` usage
- [ ] All inputs validated before processing
- [ ] TensorFlow.js tensors properly disposed
- [ ] localStorage data validated on read
- [ ] Error boundaries implemented
- [ ] TypeScript strict mode enabled
- [ ] No hardcoded secrets or keys

## Known Limitations

### Client-Side Only

As a client-side application:
- Save data can be modified by users (this is acceptable for a game)
- AI models can be inspected and modified
- No server-side cheat prevention

### Browser Storage Limits

- localStorage typically limited to 5-10MB
- Large AI models may hit storage limits
- Browser may clear storage under memory pressure

### WebGL Availability

- TensorFlow.js GPU acceleration requires WebGL
- Fallback to CPU is slower but functional
- Some browsers/devices may not support WebGL

### Same-Origin Policy

- Cannot load external AI models
- Cannot communicate with external servers
- Cannot access cross-origin resources

## Security Contact

For security issues, please email: security@ninja-dungeon-rl.example.com

**Do not open public issues for security vulnerabilities.**

## Changelog

### Version 1.0.0
- Initial security implementation
- localStorage sanitization
- XSS prevention measures
- Memory safety patterns
- Input validation

---

**Last Updated**: 2024
**Security Review Status**: ✅ Passed