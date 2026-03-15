# ⚡ Performance Guide - Ninja Dungeon RL

Complete guide to performance optimization, monitoring, and troubleshooting for maintaining 60 FPS gameplay while running AI training.

## Table of Contents

- [Performance Targets](#performance-targets)
- [Performance Monitoring](#performance-monitoring)
- [Optimization Systems](#optimization-systems)
- [Configuration](#configuration)
- [Troubleshooting Performance Issues](#troubleshooting-performance-issues)
- [Advanced Optimization](#advanced-optimization)

---

## Performance Targets

### Core Metrics

| Metric | Target | Measurement Method | Priority |
|--------|--------|-------------------|----------|
| **Frame Rate** | 60 FPS | `F4` key or API | Critical |
| **Frame Time** | <16.67ms | Performance overlay | Critical |
| **AI Inference** | <5ms/frame | Training dashboard | High |
| **Dungeon Generation** | <100ms (100x100) | Console timing | Medium |
| **Memory Usage** | <256MB heap | DevTools Memory tab | High |
| **Initial Load** | <5 seconds | Loading screen | Medium |

### System Budget Allocation

Each frame has a 16.67ms budget (for 60 FPS). The performance manager allocates this as:

```
┌─────────────────────────────────────────────────────────────────┐
│                     FRAME BUDGET (16.67ms)                      │
├─────────────┬─────────────┬─────────────┬─────────────┬─────────┤
│   Physics   │     AI      │  Rendering  │   Other     │ Buffer  │
│    2ms      │    3ms      │    8ms      │    3ms      │  0.67ms │
│             │             │             │             │         │
│ • Gravity   │ • Inference │ • Tiles     │ • Input     │ • GC    │
│ • Collision │ • Reward    │ • Entities  │ • Events    │ • OS    │
│ • Movement  │ • Observe   │ • UI/HUD    │ • Audio     │ • Jank  │
└─────────────┴─────────────┴─────────────┴─────────────┴─────────┘
```

---

## Performance Monitoring

### Performance Overlay API

The performance overlay (`PerformanceOverlay` class in `src/ui/performance-overlay.ts`) provides a comprehensive real-time monitoring display. It can be toggled with the **F4** key.

#### Public API Functions

```typescript
// Constructor
const overlay = new PerformanceOverlay(scene: Phaser.Scene, config?: Partial<typeof OVERLAY_CONFIG>);

// Instance Methods
overlay.update();                                    // Update display with latest metrics
overlay.toggle();                                    // Toggle overlay visibility
overlay.setVisible(visible: boolean);                // Set visibility explicitly
overlay.beginSystem(name: string);                   // Begin timing a system
overlay.endSystem(name: string);                     // End timing a system
overlay.getMetrics(): PerformanceMetrics;            // Get current metrics
overlay.getSummary(): string;                        // Get formatted summary
overlay.setPosition(x: number, y: number);           // Set overlay position
overlay.reset();                                     // Reset state and history
overlay.destroy();                                   // Clean up resources

// Exported Helper Functions
getFPSColor(fps: number): string;                    // Get color for FPS value
getQualityColor(level: QualityLevel): string;        // Get color for quality level
formatMemory(bytes: number): string;                 // Format bytes to human-readable
isSystemOverBudget(name: string): boolean;           // Check if system exceeds budget
getRemainingBudget(name: string): number;            // Get remaining budget time (ms)

// Configuration Constants
OVERLAY_CONFIG                                       // Default overlay configuration
COLORS                                               // Color scheme constants
QUALITY_NAMES                                        // Quality level display names
QUALITY_COLORS                                       // Quality level color mapping
```

#### Configuration Options

```typescript
const OVERLAY_CONFIG = {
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
```

#### UIScene Integration Methods

```typescript
// From UIScene
uiScene.beginSystemTiming(systemName: string);       // Begin timing a system
uiScene.endSystemTiming(systemName: string);         // End timing a system
uiScene.getPerformanceMetrics(): PerformanceMetrics; // Get metrics
uiScene.getPerformanceSummary(): string;             // Get summary text
```

### User-Facing Instructions

#### Accessing Performance Metrics

1. **Toggle Performance Overlay**: Press **F4** to show/hide the performance overlay
2. **Toggle Debug Info**: Press **F3** to show/hide debug information
3. **Toggle Minimap**: Press **M** to show/hide the minimap

#### Interpreting Metrics

| Display | Good | Warning | Bad | Notes |
|---------|------|---------|-----|-------|
| **FPS** | ≥55 (green) | 30-54 (yellow) | <30 (red) | Target: 60 FPS |
| **Frame Time** | <16ms | 16-33ms | >33ms | 16.67ms = 60 FPS |
| **Quality** | HIGH | MED/LOW | MIN | Auto-adjusts based on FPS |
| **Memory** | <150MB | 150-200MB | >200MB | Target: <256MB |
| **Physics** | <2ms | 2-2.5ms | >2.5ms | Budget: 2ms |
| **AI** | <3ms | 3-4ms | >4ms | Budget: 3ms |
| **Render** | <8ms | 8-10ms | >10ms | Budget: 8ms |

#### FPS History Graph

The graph shows the last 60 seconds of FPS data:
- **Green line**: Current FPS over time
- **Red dashed line**: 30 FPS threshold
- **Shaded area**: FPS history visualization

### Complex Logic Documentation

#### Memory Monitoring

Memory usage is tracked via the `performance.memory` API (Chrome/Edge) or estimated via TensorFlow.js tensor count:

```typescript
// Memory monitoring logic
const memoryBytes = (performance as any).memory?.usedJSHeapSize || 0;
const memoryMB = memoryBytes / (1024 * 1024);

// Color coding
if (memoryBytes > 200 * 1024 * 1024) {
  // Red: >200MB - approaching limit
} else if (memoryBytes > 150 * 1024 * 1024) {
  // Yellow: 150-200MB - monitor closely
} else {
  // Green: <150MB - healthy
}
```

#### System Budget Enforcement

Each frame's time is allocated across systems:

```typescript
// Budget allocation (16.67ms total for 60 FPS)
const BUDGETS = {
  physics: 2.0,    // 12% of frame
  ai: 3.0,         // 18% of frame
  rendering: 8.0,  // 48% of frame
  other: 3.0       // 18% of frame
  // 0.67ms buffer for GC/OS
};
```

When a system exceeds its budget:
- **Yellow warning**: >80% of budget used
- **Red warning**: >100% of budget used
- **System skip**: If over budget, non-critical updates may be skipped

#### Performance Manager Quality Scaling

```typescript
// Quality adjustment logic
if (fps < 45) {
  // Reduce quality one level
  // HIGH → MEDIUM → LOW → MINIMUM
}
if (fps > 55) {
  // Restore quality one level
  // MINIMUM → LOW → MEDIUM → HIGH
}

// Quality settings per level
const QUALITY_SETTINGS = {
  HIGH: { maxEntities: 50, shadows: true, viewDistance: 12 },
  MEDIUM: { maxEntities: 35, shadows: true, viewDistance: 10 },
  LOW: { maxEntities: 25, shadows: false, viewDistance: 8 },
  MINIMUM: { maxEntities: 15, shadows: false, viewDistance: 6 }
};
```

#### Toggle Performance Overlay

Press `F4` to display the FPS counter in the top-right corner.

#### Debug Overlay

Press `F3` to show detailed debug information:
- Player position and velocity
- Current player state
- Active enemy count
- Collision box visualization
- Current quality level

#### Console API

Access performance metrics via the global API:

```javascript
const api = window.__NINJA_API__;

// Get current performance metrics
const metrics = api.getPerformanceMetrics();
console.log('FPS:', metrics.fps);
console.log('Frame Time:', metrics.frameTime, 'ms');
console.log('Physics Time:', metrics.physicsTime, 'ms');
console.log('AI Time:', metrics.aiTime, 'ms');
console.log('Render Time:', metrics.renderTime, 'ms');

// Get memory usage
console.log('Tensor Count:', api.getTensorCount());
console.log('Pool Stats:', api.getPoolStats());

// Get quadtree statistics
console.log('Quadtree:', api.getQuadtree()?.getStats());
```

### Performance Metrics Explained

| Metric | Description | Warning Threshold |
|--------|-------------|-------------------|
| **fps** | Current frames per second | <45 FPS |
| **frameTime** | Time to process one frame | >16ms |
| **physicsTime** | Time spent on physics/collision | >2ms |
| **aiTime** | Time spent on AI operations | >3ms |
| **renderTime** | Time spent rendering | >8ms |
| **tensorCount** | Active TensorFlow.js tensors | >1000 |
| **gcPauses** | Number of GC pauses this second | >3 |

---

## Optimization Systems

### 1. AI Training Web Worker

The AI training runs in a separate Web Worker thread to prevent UI blocking.

**Architecture:**
```
Main Thread (Game)              Worker Thread (AI Training)
─────────────────              ──────────────────────────
Game Loop (60 FPS)             Training Loop (variable speed)
    │                               │
    ├─► Send State ───────────────► ├─► Receive State
    │                               ├─► Run Inference
    │◄────── Send Action ◄────────┤
    │                               │
    ├─► Send Experience ─────────► ├─► Store Experience
    │                               ├─► Training Step
    │◄────── Send Metrics ◄───────┤
```

**Benefits:**
- Game maintains 60 FPS while AI trains
- Training can run at maximum speed without rendering
- Enables 100+ episodes/second training speed

**Configuration:**
```javascript
// Start AI training with custom settings
api.startAITraining({
  totalEpisodes: 1000,
  speed: '10x',  // '1x', '5x', '10x', 'max'
  visualize: true
});

// Stop training
api.stopAITraining();

// Change speed
api.setTrainingSpeed('max');
```

### 2. Quadtree Spatial Partitioning

Optimizes collision detection from O(n²) to O(n log n).

**How It Works:**
```
┌─────────────────────────────────────┐
│                 │                   │
│    [P][E]       │      [E][E]      │
│                 │                   │
├─────────────────┼───────────────────┤
│                 │                   │
│    [E]          │      [P][E]      │
│                 │                   │
└─────────────────────────────────────┘

P = Player, E = Enemy

Instead of checking all entities against all others,
only check entities in the same or adjacent quadrants.
```

**Performance Impact:**
- 100 entities: ~0.1ms collision checks
- 500 entities: ~0.5ms collision checks
- 1000 entities: ~1ms collision checks

**Debug Quadtree:**
```javascript
// Get quadtree statistics
const stats = api.getQuadtree()?.getStats();
console.log('Nodes:', stats.totalNodes);
console.log('Objects:', stats.totalObjects);
console.log('Max Depth:', stats.maxDepth);
console.log('Queries/sec:', stats.queriesPerSecond);
```

### 3. Object Pooling

Reduces garbage collection pressure by reusing objects.

**Pooled Object Types:**
| Pool | Initial Size | Max Size | Purpose |
|------|-------------|----------|---------|
| Projectiles | 50 | 200 | Enemy/player projectiles |
| Particles | 100 | 500 | Visual effects |
| Damage Numbers | 20 | 100 | Floating damage text |
| Loot Drops | 10 | 50 | Item drops |

**Pool Statistics:**
```javascript
const poolStats = api.getPoolStats();
console.log('Projectiles:', poolStats.projectiles);
// Output: { size: 45, inUse: 12, hitRate: 0.97 }
```

**How Pooling Works:**
```
WITHOUT POOLING:                    WITH POOLING:
────────────────                    ────────────
Frame 1: new Projectile()          Frame 1: pool.acquire()
Frame 2: new Projectile()          Frame 2: pool.acquire()
Frame 3: new Projectile()          Frame 3: pool.acquire()
...                                 ...
Frame 100: GC Pause! 💀            Frame 100: pool.acquire()
Frame 101: new Projectile()        Frame 101: pool.acquire()
                                   Frame 102: pool.release()
                                   Frame 103: pool.acquire() ← Reuses!
```

### 4. Adaptive Quality Scaling

Automatically adjusts visual quality to maintain target FPS.

**Quality Levels:**

| Setting | HIGH (60 FPS) | MEDIUM (45 FPS) | LOW (30 FPS) | MINIMUM |
|---------|---------------|-----------------|--------------|---------|
| Max Entities | 50 | 35 | 25 | 15 |
| Max Particles | 500 | 250 | 100 | 50 |
| Shadows | ✓ | ✓ | ✗ | ✗ |
| Post-Processing | ✓ | ✗ | ✗ | ✗ |
| View Distance | 12 tiles | 10 tiles | 8 tiles | 6 tiles |
| AI Update Rate | 30/s | 20/s | 15/s | 10/s |
| Physics Substeps | 3 | 2 | 1 | 1 |
| Dungeon Size | 81x81 | 61x61 | 51x51 | 41x41 |

**Quality Transition:**
```
FPS drops below 45 → Reduce quality one level
FPS stays above 55 → Increase quality one level

HIGH ←→ MEDIUM ←→ LOW ←→ MINIMUM
  ↑        ↑        ↑        ↑
  └────────┴────────┴────────┘
         Automatic scaling
```

**Manual Quality Control:**
```javascript
// Force specific quality level
api.setQualityLevel('MEDIUM');  // 'HIGH', 'MEDIUM', 'LOW', 'MINIMUM'

// Get current quality
const metrics = api.getPerformanceMetrics();
console.log('Quality:', metrics.qualityLevel);
```

---

## Configuration

### Performance Manager Settings

```typescript
const perfConfig = {
  // Target frame rate
  targetFPS: 60,
  
  // Quality adjustment thresholds
  qualityReductionThreshold: 45,   // Reduce quality below this FPS
  qualityRestorationThreshold: 55, // Restore quality above this FPS
  
  // Check interval
  qualityCheckInterval: 60,        // Check every N frames
  historySize: 60,                 // Average over N frames
  
  // Budget enforcement
  enableBudgetEnforcement: true,
  budgets: {
    physics: 2,    // ms
    ai: 3,         // ms
    rendering: 8,  // ms
    other: 3       // ms
  }
};
```

### Quadtree Settings

```typescript
const quadtreeConfig = {
  maxObjects: 4,     // Max objects per node before subdivision
  maxDepth: 8,       // Maximum tree depth
  autoCleanup: true, // Remove empty nodes automatically
  
  // World bounds
  bounds: {
    x: 0,
    y: 0,
    width: 1600,     // pixels
    height: 1200     // pixels
  }
};
```

### Object Pool Settings

```typescript
const poolConfig = {
  // Pool-specific settings
  pools: {
    projectiles: {
      initialSize: 50,
      maxSize: 200,
      autoExpand: true,
      expandSize: 10
    },
    particles: {
      initialSize: 100,
      maxSize: 500,
      autoExpand: true,
      expandSize: 25
    },
    damageNumbers: {
      initialSize: 20,
      maxSize: 100,
      autoExpand: true,
      expandSize: 5
    }
  },
  
  // Global settings
  shrinkDelay: 60000,  // 60 seconds before auto-shrink (if enabled)
  autoShrink: false    // Don't shrink by default
};
```

### AI Worker Settings

```typescript
const aiWorkerConfig = {
  // Network architecture
  inputSize: 64,           // Observation vector size
  outputSize: 7,           // Action space size
  hiddenLayers: [128, 64], // Hidden layer neurons
  
  // Training hyperparameters
  learningRate: 0.001,
  gamma: 0.95,             // Discount factor
  epsilon: 1.0,            // Initial exploration
  epsilonDecay: 0.995,
  epsilonMin: 0.01,
  
  // Memory
  memorySize: 100000,      // Experience buffer size
  batchSize: 32,           // Training batch size
  targetUpdateFreq: 1000,  // Steps between target network updates
  
  // Performance
  trainingSpeed: '5x',     // '1x', '5x', '10x', 'max'
  enableVisualization: true
};
```

---

## Troubleshooting Performance Issues

### Common Issues and Solutions

#### Low FPS (<45)

**Symptoms:** Choppy gameplay, visible stuttering

**Diagnosis:**
```javascript
const metrics = api.getPerformanceMetrics();
console.log('FPS:', metrics.fps);
console.log('Physics:', metrics.physicsTime, 'ms');
console.log('AI:', metrics.aiTime, 'ms');
console.log('Render:', metrics.renderTime, 'ms');
```

**Solutions:**

1. **Reduce dungeon size:**
   - Settings → Graphics → Dungeon Size → 51x51 or 41x41

2. **Disable AI training visualization:**
   - Settings → AI → Visualization → Off
   - Or use training speed 'max' (no rendering)

3. **Lower quality manually:**
   ```javascript
   api.setQualityLevel('LOW');
   ```

4. **Close other browser tabs:**
   - Each tab consumes memory and CPU

5. **Check for entity overload:**
   ```javascript
   const stats = api.getQuadtree()?.getStats();
   console.log('Total entities:', stats.totalObjects);
   // If >100, consider reducing enemy count
   ```

#### AI Training Blocking Game

**Symptoms:** Game freezes during training, jerky movement

**Diagnosis:**
```javascript
// Check if worker is active
console.log('Worker active:', api.isWorkerActive());
console.log('Training speed:', api.getTrainingSpeed());
```

**Solutions:**

1. **Ensure Web Worker is enabled:**
   - Training should run in background automatically
   - Check console for worker errors

2. **Reduce training speed:**
   ```javascript
   api.setTrainingSpeed('5x');  // Instead of 'max'
   ```

3. **Pause training during gameplay:**
   ```javascript
   api.stopAITraining();
   // Resume when ready
   api.startAITraining();
   ```

#### Memory Leaks

**Symptoms:** Memory usage grows over time, eventual crash

**Diagnosis:**
```javascript
// Monitor tensor count
setInterval(() => {
  console.log('Tensors:', api.getTensorCount());
}, 5000);

// Monitor memory
setInterval(() => {
  if (performance.memory) {
    const used = performance.memory.usedJSHeapSize / 1024 / 1024;
    console.log('Memory:', used.toFixed(1), 'MB');
  }
}, 5000);
```

**Solutions:**

1. **Clear unused tensors:**
   ```javascript
   api.clearAllTensors();
   ```

2. **Force garbage collection (debug mode):**
   ```javascript
   if (window.gc) window.gc();
   ```

3. **Restart training:**
   ```javascript
   api.stopAITraining();
   api.startAITraining();
   ```

4. **Reset pools:**
   ```javascript
   // Pools auto-manage, but can force cleanup
   api.resetPools();
   ```

#### Slow Dungeon Generation

**Symptoms:** Long loading screens, especially for large dungeons

**Diagnosis:**
```javascript
// Generation time is logged to console
// Look for: "Dungeon generated in XXms"
```

**Solutions:**

1. **Reduce dungeon size:**
   - 41x41: ~20ms
   - 61x61: ~40ms
   - 81x81: ~60ms
   - 101x101: ~80ms

2. **Use simpler themes:**
   - Cave is fastest (simple geometry)
   - Temple/Fortress have more decorations

#### TensorFlow.js Slow

**Symptoms:** AI inference >5ms, training very slow

**Diagnosis:**
```javascript
// Check backend
console.log('TF Backend:', api.getTFBackend());
// Should be 'webgl' for GPU acceleration
```

**Solutions:**

1. **Ensure WebGL is enabled:**
   - Check browser GPU settings
   - Update graphics drivers
   - Try different browser

2. **Force WebGL backend:**
   ```javascript
   // In console before game loads
   tf.setBackend('webgl');
   ```

3. **Fall back to CPU if needed:**
   ```javascript
   tf.setBackend('cpu');
   // Slower but more compatible
   ```

### Performance Checklist

Before reporting performance issues, verify:

- [ ] Node.js 18+ installed
- [ ] WebGL enabled in browser
- [ ] Hardware acceleration enabled
- [ ] Browser updated to latest version
- [ ] No other heavy applications running
- [ ] At least 4GB RAM available
- [ ] GPU drivers updated
- [ ] Using supported browser (Chrome 90+, Firefox 88+, Safari 14+, Edge 90+)

---

## Advanced Optimization

### Custom Quality Profiles

Create custom quality profiles for specific needs:

```javascript
// Streaming-friendly (prioritize consistent FPS)
api.setQualityProfile({
  name: 'STREAMING',
  targetFPS: 30,  // Lower but consistent
  maxEntities: 25,
  enableShadows: false,
  enableParticles: true,
  particleCount: 100
});

// Benchmark mode (maximum quality)
api.setQualityProfile({
  name: 'BENCHMARK',
  targetFPS: 60,
  maxEntities: 100,
  enableShadows: true,
  enableParticles: true,
  particleCount: 1000
});
```

### Batch Processing

For AI training, use batch processing to maximize throughput:

```javascript
// Configure batch processing
api.configureBatchProcessing({
  statesPerBatch: 32,      // Process 32 states at once
  maxBatchTime: 10,        // Max 10ms per batch
  prioritizeRecent: true   // Train on recent experiences first
});
```

### Memory Profiling

Profile memory usage to identify leaks:

```javascript
// Start memory profiling
api.startMemoryProfile();

// ... play game ...

// Get memory report
const report = api.getMemoryProfile();
console.log('Allocations:', report.totalAllocations);
console.log('Deallocations:', report.totalDeallocations);
console.log('Leaked Objects:', report.leakedObjects);
console.log('Peak Memory:', report.peakMemoryMB, 'MB');
```

### Frame Time Analysis

Analyze detailed frame timing:

```javascript
// Enable detailed frame timing
api.enableFrameProfiling();

// Get frame breakdown
const frame = api.getLastFrameProfile();
console.log('Input:', frame.inputTime, 'ms');
console.log('Physics:', frame.physicsTime, 'ms');
console.log('AI:', frame.aiTime, 'ms');
console.log('Render:', frame.renderTime, 'ms');
console.log('UI:', frame.uiTime, 'ms');
console.log('Other:', frame.otherTime, 'ms');
```

---

## Performance Best Practices

### For Players

1. **Close unnecessary browser tabs**
2. **Use Chrome or Firefox for best WebGL performance**
3. **Enable hardware acceleration in browser settings**
4. **Start with smaller dungeons (51x51) and increase if performance allows**
5. **Disable AI visualization if not actively watching**
6. **Use 'max' training speed for fastest AI learning**

### For Developers

1. **Always dispose TensorFlow.js tensors after use**
2. **Use object pools for frequently created/destroyed objects**
3. **Batch DOM updates to reduce reflows**
4. **Use requestAnimationFrame for rendering**
5. **Profile regularly with browser DevTools**
6. **Test on target hardware specifications**
7. **Implement LOD (Level of Detail) for distant objects**
8. **Use spatial partitioning for collision detection**

---

## Quick Reference

### Performance Hotkeys

| Key | Action |
|-----|--------|
| `F3` | Toggle debug overlay |
| `F4` | Toggle FPS counter |
| `F5` | Quick save (does not affect performance) |
| `F9` | Quick load (does not affect performance) |

### Console Commands

```javascript
// Performance
__NINJA_API__.getPerformanceMetrics()
__NINJA_API__.setQualityLevel('LOW')
__NINJA_API__.getPoolStats()

// AI Training
__NINJA_API__.startAITraining()
__NINJA_API__.stopAITraining()
__NINJA_API__.setTrainingSpeed('max')

// Memory
__NINJA_API__.getTensorCount()
__NINJA_API__.clearAllTensors()

// Spatial
__NINJA_API__.getQuadtree()?.getStats()
```

### Expected Performance by Hardware

| Hardware | FPS (No AI) | FPS (With AI) | AI Episodes/sec |
|----------|-------------|---------------|-----------------|
| Desktop (RTX 3060+) | 60 | 60 | 30-50 |
| Desktop (GTX 1060) | 60 | 55-60 | 20-30 |
| Laptop (Integrated) | 45-60 | 40-55 | 10-20 |
| Older Hardware | 30-45 | 25-40 | 5-15 |

---

## Additional Resources

- [Performance Optimizations Implementation](docs/PERFORMANCE_OPTIMIZATIONS.md) - Technical implementation details
- [AI Training Guide](AI_TRAINING.md) - AI-specific performance tips
- [Troubleshooting Guide](TROUBLESHOOTING.md) - General troubleshooting
- [Configuration Reference](CONFIG.md) - All configuration options

---

**Last Updated:** March 2024 | **Version:** 1.0.0
