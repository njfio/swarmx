# Performance Monitoring System - Architecture

## Approach

**Chosen Strategy: Singleton PerformanceManager with Observer-based Overlay**

The performance monitoring system uses a singleton `PerformanceManager` class that tracks frame timing, system budgets, and quality levels. The `PerformanceOverlay` UI component observes the manager and displays metrics.

**Rationale:**
- **Singleton pattern** ensures consistent metrics across all game systems
- **Observer pattern** decouples metrics collection from display
- **Phaser.Graphics** for efficient rendering of graphs and visual elements
- **Event-driven updates** minimize per-frame overhead

## Module Structure

```
src/
├── utils/
│   ├── performance-manager.ts    # Core metrics collection and quality scaling
│   └── index.ts                  # Re-exports
├── ui/
│   └── performance-overlay.ts    # Visual overlay component
├── scenes/
│   └── ui.ts                     # UIScene integration
└── __tests__/
    └── performance-overlay.test.ts
```

## Data Flow

```
┌─────────────────────────────────────────────────────────────────┐
│                        GAME LOOP                                │
│                                                                 │
│  GameScene.update()                                             │
│       │                                                         │
│       ├─► UIScene.beginSystemTiming('physics')                  │
│       │       │                                                 │
│       │       └─► PerformanceManager.beginSystem('physics')     │
│       │               │                                         │
│       │               └─► Store start timestamp                 │
│       │                                                         │
│       ├─► [Physics code executes]                               │
│       │                                                         │
│       ├─► UIScene.endSystemTiming('physics')                    │
│       │       │                                                 │
│       │       └─► PerformanceManager.endSystem('physics')       │
│       │               │                                         │
│       │               ├─► Calculate elapsed time                │
│       │               ├─► Update budget current/average         │
│       │               └─► Set overBudget flag                   │
│       │                                                         │
│       ├─► [AI code executes]                                    │
│       │                                                         │
│       ├─► [Rendering code executes]                             │
│       │                                                         │
│       └─► PerformanceManager.endFrame()                         │
│               │                                                 │
│               ├─► Calculate frame time                          │
│               ├─► Update FPS (smoothed)                         │
│               ├─► Check quality adjustment                      │
│               └─► Reset system budgets                          │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────┐
│                     OVERLAY UPDATE                              │
│                                                                 │
│  UIScene.update()                                               │
│       │                                                         │
│       └─► PerformanceOverlay.update()                           │
│               │                                                 │
│               ├─► Check updateInterval (100ms)                  │
│               │                                                 │
│               └─► PerformanceManager.getMetrics()               │
│                       │                                         │
│                       ├─► Update FPS text + color               │
│                       ├─► Update frame time text                │
│                       ├─► Update quality text + color           │
│                       ├─► Update memory text + color            │
│                       ├─► Update system budget texts            │
│                       └─► Update FPS graph                      │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

## API Contracts

### PerformanceManager (src/utils/performance-manager.ts)

```typescript
export class PerformanceManager {
  constructor(config?: Partial<PerformanceConfig>);

  // Frame timing
  beginFrame(): void;
  endFrame(): void;

  // System timing
  beginSystem(name: string): void;
  endSystem(name: string): void;

  // Quality control
  setQualityLevel(level: QualityLevel): void;
  reduceQuality(): void;
  restoreQuality(): void;

  // Getters
  get fps(): number;
  get frameTime(): number;
  get settings(): QualitySettings;
  get quality(): QualityLevel;
  get budgets(): SystemBudget[];
  get shouldReduceQuality(): boolean;
  get canRestoreQuality(): boolean;
  get recommendedDungeonSize(): number;
  get maxEntities(): number;

  // Methods
  getMetrics(): PerformanceMetrics;
  isSystemOverBudget(name: string): boolean;
  getRemainingBudget(name: string): number;
  shouldSkipSystem(name: string): boolean;
  setOnQualityChange(callback: (level: QualityLevel, settings: QualitySettings) => void): void;
  reset(): void;
}

// Singleton instance
export const performanceManager: PerformanceManager;

// Initialization
export function initializePerformanceMonitoring(
  onQualityChange?: (level: QualityLevel, settings: QualitySettings) => void
): PerformanceManager;

// Decorators
export function trackPerformance(systemName: string): MethodDecorator;
export function withPerformanceTracking<T extends (...args: any[]) => any>(
  fn: T, systemName: string
): T;
```

### PerformanceOverlay (src/ui/performance-overlay.ts)

```typescript
export class PerformanceOverlay {
  constructor(scene: Phaser.Scene, config?: Partial<typeof OVERLAY_CONFIG>);

  update(): void;
  toggle(): void;
  setVisible(visible: boolean): void;
  beginSystem(name: string): void;
  endSystem(name: string): void;
  getMetrics(): PerformanceMetrics;
  getSummary(): string;
  setPosition(x: number, y: number): void;
  reset(): void;
  destroy(): void;

  readonly visible: boolean;
}
```

## File Boundaries

### Agent: @ui-system
- `src/ui/performance-overlay.ts` - [created] - Overlay component with all visual elements

### Agent: @core-systems  
- `src/utils/performance-manager.ts` - [already exists] - Singleton performance manager
- `src/scenes/ui.ts` - [modified] - Integration with overlay

## Shared Types

All types are defined in `src/utils/performance-manager.ts`:

```typescript
export enum QualityLevel { HIGH, MEDIUM, LOW, MINIMUM }

export interface QualitySettings {
  maxEntities: number;
  maxParticles: number;
  enableShadows: boolean;
  enablePostProcessing: boolean;
  viewDistance: number;
  updateFrequency: number;
  aiUpdateRate: number;
  physicsSubsteps: number;
  dungeonSize: number;
}

export interface SystemBudget {
  name: string;
  target: number;
  current: number;
  average: number;
  overBudget: boolean;
}

export interface PerformanceMetrics {
  fps: number;
  frameTime: number;
  averageFrameTime: number;
  qualityLevel: QualityLevel;
  systemBudgets: SystemBudget[];
  totalActiveObjects: number;
  memoryUsage: number;
}

export interface PerformanceConfig {
  targetFPS: number;
  qualityCheckInterval: number;
  qualityReductionThreshold: number;
  qualityRestorationThreshold: number;
  historySize: number;
}
```

## Integration Points

### With GameScene
```typescript
// In GameScene.update()
const uiScene = this.scene.get('UIScene') as UIScene;

uiScene.beginSystemTiming('physics');
// ... physics code
uiScene.endSystemTiming('physics');
```

### With UIScene
```typescript
// In UIScene.create()
this.performanceOverlay = new PerformanceOverlay(this, {
  x: this.cameras.main.width - 230,
  y: 10
});

// In UIScene.update()
if (this.showPerformanceOverlay) {
  this.performanceOverlay.update();
}
```

### With Input System
```typescript
// In UIScene.setupInput()
this.input.keyboard!.on('keydown-F4', () => {
  this.showPerformanceOverlay = !this.showPerformanceOverlay;
  this.performanceOverlay.setVisible(this.showPerformanceOverlay);
});
```

## Risks

### Medium Severity

1. **Performance Overlay Overhead**
   - *Risk:* Overlay updates may impact FPS
   - *Mitigation:* 100ms update interval, skip when hidden
   - *Status:* Mitigated

2. **Memory API Availability**
   - *Risk:* `performance.memory` only available in Chrome/Edge
   - *Mitigation:* Graceful fallback to 0 when unavailable
   - *Status:* Mitigated
