# Performance Monitoring and FPS Counter Implementation

## Overview
Implemented comprehensive performance monitoring system with real-time FPS counter, system timing breakdown, and automatic quality scaling for the Ninja Dungeon RL game.

## Files Created/Modified

### New Files
1. **`src/ui/performance-overlay.ts`** - Performance overlay component with:
   - Real-time FPS counter with color coding (green ≥55, yellow 30-54, red <30)
   - Frame time display
   - System timing breakdown (physics, AI, rendering, other)
   - Quality level indicator
   - Memory usage tracking
   - FPS history graph with 30fps threshold line
   - Integration with existing `PerformanceManager`

2. **`src/__tests__/performance-overlay.test.ts`** - Comprehensive test suite with 29 passing tests

### Modified Files
1. **`src/scenes/ui.ts`** - Integrated performance overlay:
   - Added `PerformanceOverlay` instance
   - Added `beginSystemTiming()` and `endSystemTiming()` methods for GameScene
   - Updated input handling: F4 toggles performance overlay, F5 toggles legacy FPS
   - Added `getPerformanceMetrics()` and `getPerformanceSummary()` methods

2. **`src/scenes/game.ts`** - Added performance timing:
   - Wrapped update loops with timing calls to track physics, AI, and rendering performance
   - Integration with UIScene timing methods

## Configuration

### Overlay Configuration
```typescript
const OVERLAY_CONFIG = {
  x: 10,
  y: 10,
  width: 220,
  padding: 8,
  lineHeight: 14,
  graphHeight: 40,
  graphWidth: 200,
  backgroundAlpha: 0.85,
  borderRadius: 6
};
```

### System Budgets
- Physics: 2ms target
- AI: 3ms target  
- Rendering: 8ms target
- Other: 3ms target

## Public API

### PerformanceOverlay Class

```typescript
class PerformanceOverlay {
  // Constructor
  constructor(scene: Phaser.Scene, config?: Partial<typeof OVERLAY_CONFIG>);

  // Instance Methods
  update(): void;                                    // Update display with latest metrics
  toggle(): void;                                    // Toggle overlay visibility
  setVisible(visible: boolean): void;                // Set visibility explicitly
  beginSystem(name: string): void;                   // Begin timing a system
  endSystem(name: string): void;                     // End timing a system
  getMetrics(): PerformanceMetrics;                  // Get current metrics
  getSummary(): string;                              // Get formatted summary
  setPosition(x: number, y: number): void;           // Set overlay position
  reset(): void;                                     // Reset state and history
  destroy(): void;                                   // Clean up resources

  // Properties
  readonly visible: boolean;                         // Current visibility state
}
```

### Exported Helper Functions

```typescript
// Color helpers
getFPSColor(fps: number): string;                    // Get color for FPS value
getQualityColor(level: QualityLevel): string;        // Get color for quality level

// Formatting helpers
formatMemory(bytes: number): string;                 // Format bytes to human-readable string

// Budget helpers
isSystemOverBudget(name: string): boolean;           // Check if system exceeds budget
getRemainingBudget(name: string): number;            // Get remaining budget time in ms
```

### Configuration Constants

```typescript
export const OVERLAY_CONFIG = {
  x: 10,              // X position on screen
  y: 10,              // Y position on screen
  width: 220,         // Overlay width in pixels
  padding: 8,         // Internal padding
  lineHeight: 14,     // Text line height
  graphHeight: 40,    // FPS graph height
  graphWidth: 200,    // FPS graph width
  backgroundAlpha: 0.85, // Background transparency (0-1)
  borderRadius: 6     // Corner radius
};

export const COLORS = {
  background: 0x0a0a1a,
  border: 0x1a1a3a,
  textPrimary: '#ffffff',
  textSecondary: '#888888',
  textMuted: '#555555',
  fpsGood: '#00ff88',      // >= 55 FPS
  fpsWarning: '#ffaa00',   // 30-54 FPS
  fpsBad: '#ff4444',       // < 30 FPS
  budgetGood: '#00ff88',   // Under budget
  budgetWarning: '#ffaa00', // Near budget
  budgetBad: '#ff4444',    // Over budget
  qualityHigh: '#00ff88',
  qualityMedium: '#00aaff',
  qualityLow: '#ffaa00',
  qualityMinimum: '#ff4444',
  graphLine: 0x00ff88,
  graphFill: 0x00ff8833,
  graphGrid: 0x333355
};

export const QUALITY_NAMES: Record<QualityLevel, string> = {
  [QualityLevel.HIGH]: 'HIGH',
  [QualityLevel.MEDIUM]: 'MED',
  [QualityLevel.LOW]: 'LOW',
  [QualityLevel.MINIMUM]: 'MIN'
};

export const QUALITY_COLORS: Record<QualityLevel, string> = {
  [QualityLevel.HIGH]: '#00ff88',
  [QualityLevel.MEDIUM]: '#00aaff',
  [QualityLevel.LOW]: '#ffaa00',
  [QualityLevel.MINIMUM]: '#ff4444'
};
```

## UIScene Integration

The UIScene provides the following methods for performance monitoring:

```typescript
class UIScene extends Phaser.Scene {
  /**
   * Begin timing a game system
   * @param systemName System to time ('physics', 'ai', 'rendering', 'other')
   */
  beginSystemTiming(systemName: string): void;

  /**
   * End timing a game system
   * @param systemName System to end timing for
   */
  endSystemTiming(systemName: string): void;

  /**
   * Get current performance metrics
   * @returns PerformanceMetrics object with fps, frameTime, qualityLevel, etc.
   */
  getPerformanceMetrics(): PerformanceMetrics;

  /**
   * Get performance summary as formatted text
   * @returns Multi-line string with performance information
   */
  getPerformanceSummary(): string;
}
```

## Usage

### Toggle Performance Overlay
- Press **F4** to toggle the performance monitoring overlay
- Press **F5** to toggle legacy FPS counter

### Accessing Metrics Programmatically
```typescript
// From GameScene
const uiScene = this.scene.get('UIScene') as UIScene;
const metrics = uiScene.getPerformanceMetrics();
const summary = uiScene.getPerformanceSummary();

console.log(`FPS: ${metrics.fps}`);
console.log(`Quality: ${metrics.qualityLevel}`);
console.log(`Memory: ${metrics.memoryUsage / (1024 * 1024)}MB`);
```

### Performance Manager Integration
The overlay integrates with the existing `PerformanceManager` singleton:
- Uses `performanceManager.beginSystem(name)` and `endSystem(name)`
- Retrieves metrics via `performanceManager.getMetrics()`
- Supports automatic quality scaling based on FPS thresholds

### System Timing from GameScene
```typescript
// In GameScene.update()
const uiScene = this.scene.get('UIScene') as UIScene;

// Track physics
uiScene.beginSystemTiming('physics');
// ... physics code
uiScene.endSystemTiming('physics');

// Track AI
uiScene.beginSystemTiming('ai');
// ... AI code
uiScene.endSystemTiming('ai');

// Track rendering
uiScene.beginSystemTiming('rendering');
// ... rendering code
uiScene.endSystemTiming('rendering');
```

## User-Facing Instructions

### Accessing the Performance Overlay
1. Press **F4** to toggle the performance overlay
2. The overlay appears in the top-right corner by default
3. Press **F4** again to hide it

### Interpreting Metrics

| Display | Good | Warning | Bad | Notes |
|---------|------|---------|-----|-------|
| **FPS** | ≥55 (green) | 30-54 (yellow) | <30 (red) | Target: 60 FPS |
| **Frame Time** | <16ms | 16-33ms | >33ms | 16.67ms = 60 FPS |
| **Quality** | HIGH | MED/LOW | MIN | Auto-adjusts based on FPS |
| **Memory** | <150MB | 150-200MB | >200MB | Target: <256MB |
| **Physics** | <2ms | 2-2.5ms | >2.5ms | Budget: 2ms |
| **AI** | <3ms | 3-4ms | >4ms | Budget: 3ms |
| **Render** | <8ms | 8-10ms | >10ms | Budget: 8ms |

### FPS History Graph
- **Green line**: Current FPS over time
- **Red dashed line**: 30 FPS threshold
- **Shaded area**: FPS history visualization

## Complex Logic Documentation

### Memory Monitoring Logic
Memory usage is tracked via the `performance.memory` API (Chrome/Edge):

```typescript
// Memory monitoring logic
const memoryBytes = (performance as any).memory?.usedJSHeapSize || 0;
const memoryMB = memoryBytes / (1024 * 1024);

// Color coding
if (memoryBytes > 200 * 1024 * 1024) {
  // Red: >200MB - approaching limit
  this.memoryText.setColor(COLORS.fpsBad);
} else if (memoryBytes > 150 * 1024 * 1024) {
  // Yellow: 150-200MB - monitor closely
  this.memoryText.setColor(COLORS.fpsWarning);
} else {
  // Green: <150MB - healthy
  this.memoryText.setColor(COLORS.textSecondary);
}
```

### System Budget Enforcement Logic
Each frame's time is allocated across systems:

```typescript
// Budget allocation (16.67ms total for 60 FPS)
const DEFAULT_BUDGETS: SystemBudget[] = [
  { name: 'physics', target: 2.0 },   // 12% of frame
  { name: 'ai', target: 3.0 },        // 18% of frame
  { name: 'rendering', target: 8.0 }, // 48% of frame
  { name: 'other', target: 3.0 }      // 18% of frame
  // 0.67ms buffer for GC/OS
];
```

Budget status colors:
- **Green**: Under budget (ratio < 0.8)
- **Yellow**: Near budget (ratio 0.8-1.0)
- **Red**: Over budget (ratio > 1.0)

### Quality Scaling Logic
```typescript
// Quality adjustment logic (from PerformanceManager)
private checkQualityAdjustment(): void {
  const levels = [QualityLevel.HIGH, QualityLevel.MEDIUM, QualityLevel.LOW, QualityLevel.MINIMUM];
  const currentIndex = levels.indexOf(this.qualityLevel);
  
  // Reduce quality if FPS drops below threshold
  if (this.currentFPS < this.config.qualityReductionThreshold) { // < 45 FPS
    if (currentIndex < levels.length - 1) {
      this.setQualityLevel(levels[currentIndex + 1]);
    }
  }
  // Restore quality if FPS recovers above threshold
  else if (this.currentFPS > this.config.qualityRestorationThreshold) { // > 55 FPS
    if (currentIndex > 0) {
      this.setQualityLevel(levels[currentIndex - 1]);
    }
  }
}
```

## Features
1. **Real-time FPS Display**: Color-coded based on performance thresholds
2. **Frame Time Tracking**: Shows current frame time in milliseconds
3. **System Timing Breakdown**: Visual representation of time spent in each system
4. **FPS History Graph**: 60-point history with 30fps threshold line
5. **Quality Level Display**: Shows current quality level (HIGH/MED/LOW/MIN)
6. **Memory Usage**: Displays current heap usage in MB
7. **Visual Budget Indicators**: Color changes when systems exceed budget

## Testing
- 29 unit tests covering initialization, visibility, metrics, and configuration
- Mocked Phaser objects for isolated testing
- Integration with existing `PerformanceManager` tested

## Integration Points
- **UIScene**: Manages overlay lifecycle and provides timing methods
- **GameScene**: Uses timing wrappers for performance tracking
- **PerformanceManager**: Provides system metrics and budget tracking
- **Existing UI**: F3=Debug, F4=Performance, F5=Legacy FPS, M=Minimap

## Performance Targets Met
- ✅ Real-time FPS monitoring with color coding
- ✅ System timing breakdown (render, physics, AI, other)
- ✅ Integration with existing PerformanceManager
- ✅ Visual overlay with configurable position
- ✅ Automatic quality scaling support
- ✅ Memory usage tracking
