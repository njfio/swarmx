# Performance Monitoring and FPS Counter - Specification

## Overview

The Performance Monitoring system provides real-time metrics visualization for the Ninja Dungeon RL game, enabling players and developers to monitor frame rate, system timing, memory usage, and quality scaling status.

## Acceptance Criteria

1. **MUST** display real-time FPS counter with color-coded thresholds (green ≥55, yellow 30-54, red <30)
2. **MUST** show frame time in milliseconds with target of <16.67ms for 60 FPS
3. **MUST** display system timing breakdown for physics, AI, rendering, and other systems
4. **MUST** show current quality level (HIGH/MED/LOW/MIN) with auto-scaling indicator
5. **MUST** display memory usage in MB with warning thresholds
6. **MUST** provide FPS history graph showing last 60 seconds of data
7. **MUST** toggle visibility with F4 keyboard shortcut
8. **SHOULD** integrate with existing PerformanceManager singleton
9. **SHOULD** provide programmatic API for metrics access
10. **SHOULD** support configurable position and sizing

## User Interface

### Performance Overlay Layout

```
┌─────────────────────────────────────────┐
│ ⚡ PERFORMANCE                          │
├─────────────────────────────────────────┤
│ FPS: 60                                 │
│ Frame: 16.67ms                          │
│ Quality: HIGH                           │
│ Memory: 45.2MB                          │
│                                         │
│ SYSTEM TIMING                           │
│ Physics: 1.2/2.0ms ✓                   │
│ AI: 2.1/3.0ms ✓                        │
│ Render: 6.5/8.0ms ✓                    │
│ Other: 1.8/3.0ms ✓                     │
│                                         │
│ FPS HISTORY                             │
│ ┌───────────────────────────────────┐   │
│ │  ~~▃▅▆▇█▇▆▅▃~~▃▅▆▇█▇▆▅▃~~      │   │
│ │  ────────────────────────────────│   │
│ │                                  │   │
│ └───────────────────────────────────┘   │
│ 60                                    0 │
└─────────────────────────────────────────┘
```

### Keyboard Shortcuts

| Key | Action |
|-----|--------|
| F3 | Toggle debug overlay |
| F4 | Toggle performance overlay |
| F5 | Toggle legacy FPS counter |
| M | Toggle minimap |

### Color Coding

| Metric | Good (Green) | Warning (Yellow) | Bad (Red) |
|--------|--------------|------------------|-----------|
| FPS | ≥55 | 30-54 | <30 |
| Frame Time | <16ms | 16-33ms | >33ms |
| System Budget | <80% | 80-100% | >100% |
| Memory | <150MB | 150-200MB | >200MB |

## API Contracts

### PerformanceOverlay Class

```typescript
class PerformanceOverlay {
  constructor(scene: Phaser.Scene, config?: Partial<OverlayConfig>);

  // Core methods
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

interface OverlayConfig {
  x: number;
  y: number;
  width: number;
  padding: number;
  lineHeight: number;
  graphHeight: number;
  graphWidth: number;
  backgroundAlpha: number;
  borderRadius: number;
}
```

### UIScene Integration

```typescript
class UIScene extends Phaser.Scene {
  beginSystemTiming(systemName: string): void;
  endSystemTiming(systemName: string): void;
  getPerformanceMetrics(): PerformanceMetrics;
  getPerformanceSummary(): string;
}
```

### Helper Functions

```typescript
getFPSColor(fps: number): string;
getQualityColor(level: QualityLevel): string;
formatMemory(bytes: number): string;
isSystemOverBudget(name: string): boolean;
getRemainingBudget(name: string): number;
```

### Configuration Constants

```typescript
const OVERLAY_CONFIG: OverlayConfig;
const COLORS: ColorScheme;
const QUALITY_NAMES: Record<QualityLevel, string>;
const QUALITY_COLORS: Record<QualityLevel, string>;
```

## Data Design

### PerformanceMetrics

```typescript
interface PerformanceMetrics {
  fps: number;
  frameTime: number;
  averageFrameTime: number;
  qualityLevel: QualityLevel;
  systemBudgets: SystemBudget[];
  totalActiveObjects: number;
  memoryUsage: number;
}

enum QualityLevel {
  HIGH = 'HIGH',
  MEDIUM = 'MEDIUM',
  LOW = 'LOW',
  MINIMUM = 'MINIMUM'
}

interface SystemBudget {
  name: string;
  target: number;
  current: number;
  average: number;
  overBudget: boolean;
}
```

### System Budgets

| System | Target | Description |
|--------|--------|-------------|
| physics | 2ms | Collision, gravity, movement |
| ai | 3ms | Inference, reward calculation |
| rendering | 8ms | Tiles, entities, UI |
| other | 3ms | Input, events, audio |

## Configuration

### Quality Levels

| Setting | HIGH | MEDIUM | LOW | MINIMUM |
|---------|------|--------|-----|---------|
| Target FPS | 60 | 45 | 30 | Stable |
| Max Entities | 50 | 35 | 25 | 15 |
| Max Particles | 500 | 250 | 100 | 50 |
| Shadows | ✓ | ✓ | ✗ | ✗ |
| Post-Processing | ✓ | ✗ | ✗ | ✗ |
| View Distance | 12 | 10 | 8 | 6 |

### Quality Scaling Logic

- FPS drops below 45 → Reduce quality one level
- FPS stays above 55 → Restore quality one level
- Check every 60 frames

## Edge Cases

| Scenario | Expected Behavior |
|----------|-------------------|
| Browser doesn't support `performance.memory` | Show "N/A" for memory |
| FPS drops to 0 | Display red warning, log error |
| System timing exceeds 100ms | Cap display at 99.99ms |
| Overlay positioned off-screen | Auto-adjust to visible area |
| Multiple rapid F4 presses | Debounce with 100ms cooldown |

## Non-Functional Requirements

### Performance
- Overlay update: <1ms per frame
- Memory overhead: <1MB
- No impact on game FPS when hidden

### Compatibility
- Chrome 90+, Firefox 88+, Safari 14+, Edge 90+
- Memory API: Chrome/Edge only (graceful fallback)

### Observability
- Console logging for quality changes
- Debug mode shows detailed timing breakdown
