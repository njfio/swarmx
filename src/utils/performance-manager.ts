/**
 * Ninja Dungeon RL - Performance Manager
 * 
 * Monitors game performance and automatically adjusts quality settings
 * to maintain target frame rate. Implements performance budgeting to
 * ensure each system stays within its allocated time.
 * 
 * @module utils/performance-manager
 * 
 * @architecture
 * ```
 * PerformanceManager
 *     │
 *     ├── Frame Timer
 *     │   ├── FPS calculation
 *     │   ├── Frame time tracking
 *     │   └── Delta time smoothing
 *     │
 *     ├── System Budgets
 *     │   ├── Physics budget (2ms)
 *     │   ├── AI budget (3ms)
 *     │   ├── Rendering budget (8ms)
 *     │   └── Other budget (3ms)
 *     │
 *     ├── Quality Levels
 *     │   ├── HIGH (60 FPS target)
 *     │   ├── MEDIUM (45 FPS target)
 *     │   ├── LOW (30 FPS target)
 *     │   └── MINIMUM (stable gameplay)
 *     │
 *     └── Auto-Scaling
 *         ├── Entity count limits
 *         ├── Particle effects toggle
 *         ├── Shadow quality
 *         └── View distance
 * ```
 * 
 * @performance Targets
 * - 60 FPS on mid-range devices (2018+ hardware)
 * - <16.67ms total frame time
 * - Automatic quality reduction when FPS drops below 45
 * - Quality restoration when FPS recovers above 55
 * 
 * @usage
 * ```typescript
 * const perfManager = new PerformanceManager();
 * 
 * // In game loop
 * perfManager.beginFrame();
 * 
 * // Track system timing
 * perfManager.beginSystem('physics');
 * // ... physics code
 * perfManager.endSystem('physics');
 * 
 * perfManager.beginSystem('ai');
 * // ... AI code
 * perfManager.endSystem('ai');
 * 
 * perfManager.endFrame();
 * 
 * // Check if should reduce quality
 * if (perfManager.shouldReduceQuality) {
 *   perfManager.reduceQuality();
 * }
 * ```
 */

// ============================================
// Types
// ============================================

/**
 * Quality level enum
 */
export enum QualityLevel {
  HIGH = 'HIGH',       // Full quality, 60 FPS target
  MEDIUM = 'MEDIUM',   // Reduced effects, 45 FPS target
  LOW = 'LOW',         // Minimal effects, 30 FPS target
  MINIMUM = 'MINIMUM'  // Bare minimum, stable gameplay
}

/**
 * Quality settings for each level
 */
export interface QualitySettings {
  maxEntities: number;
  maxParticles: number;
  enableShadows: boolean;
  enablePostProcessing: boolean;
  viewDistance: number;      // Tiles
  updateFrequency: number;   // 1 = every frame, 2 = every other frame
  aiUpdateRate: number;      // AI updates per second
  physicsSubsteps: number;   // Physics iterations per frame
  dungeonSize: number;       // Recommended dungeon size
}

/**
 * System timing budget
 */
export interface SystemBudget {
  name: string;
  target: number;    // Target time in ms
  current: number;   // Current time in ms
  average: number;   // Rolling average
  overBudget: boolean;
}

/**
 * Performance metrics
 */
export interface PerformanceMetrics {
  fps: number;
  frameTime: number;
  averageFrameTime: number;
  qualityLevel: QualityLevel;
  systemBudgets: SystemBudget[];
  totalActiveObjects: number;
  memoryUsage: number;
}

/**
 * Performance configuration
 */
export interface PerformanceConfig {
  targetFPS: number;
  qualityCheckInterval: number;  // Frames between quality checks
  qualityReductionThreshold: number;  // FPS below this triggers reduction
  qualityRestorationThreshold: number;  // FPS above this triggers restoration
  historySize: number;  // Number of frames to average
}

// ============================================
// Constants
// ============================================

const QUALITY_SETTINGS: Record<QualityLevel, QualitySettings> = {
  [QualityLevel.HIGH]: {
    maxEntities: 50,
    maxParticles: 500,
    enableShadows: true,
    enablePostProcessing: true,
    viewDistance: 12,
    updateFrequency: 1,
    aiUpdateRate: 30,
    physicsSubsteps: 3,
    dungeonSize: 81
  },
  [QualityLevel.MEDIUM]: {
    maxEntities: 35,
    maxParticles: 250,
    enableShadows: true,
    enablePostProcessing: false,
    viewDistance: 10,
    updateFrequency: 1,
    aiUpdateRate: 20,
    physicsSubsteps: 2,
    dungeonSize: 61
  },
  [QualityLevel.LOW]: {
    maxEntities: 25,
    maxParticles: 100,
    enableShadows: false,
    enablePostProcessing: false,
    viewDistance: 8,
    updateFrequency: 2,
    aiUpdateRate: 15,
    physicsSubsteps: 1,
    dungeonSize: 51
  },
  [QualityLevel.MINIMUM]: {
    maxEntities: 15,
    maxParticles: 50,
    enableShadows: false,
    enablePostProcessing: false,
    viewDistance: 6,
    updateFrequency: 2,
    aiUpdateRate: 10,
    physicsSubsteps: 1,
    dungeonSize: 41
  }
};

const DEFAULT_BUDGETS: SystemBudget[] = [
  { name: 'physics', target: 2.0, current: 0, average: 0, overBudget: false },
  { name: 'ai', target: 3.0, current: 0, average: 0, overBudget: false },
  { name: 'rendering', target: 8.0, current: 0, average: 0, overBudget: false },
  { name: 'other', target: 3.0, current: 0, average: 0, overBudget: false }
];

const DEFAULT_CONFIG: PerformanceConfig = {
  targetFPS: 60,
  qualityCheckInterval: 60,
  qualityReductionThreshold: 45,
  qualityRestorationThreshold: 55,
  historySize: 60
};

// ============================================
// Performance Manager Implementation
// ============================================

/**
 * Performance manager for automatic quality scaling
 * 
 * Monitors frame rate and system timing, automatically adjusting
 * quality settings to maintain smooth gameplay. Tracks performance
 * budgets for each game system and reports overruns.
 */
export class PerformanceManager {
  private config: PerformanceConfig;
  private qualityLevel: QualityLevel = QualityLevel.HIGH;
  private qualitySettings: QualitySettings = QUALITY_SETTINGS[QualityLevel.HIGH];
  
  // Frame timing
  private frameStartTime: number = 0;
  private frameTimeHistory: number[] = [];
  private fpsHistory: number[] = [];
  private currentFPS: number = 60;
  private averageFrameTime: number = 16.67;
  
  // System timing
  private systemBudgets: Map<string, SystemBudget> = new Map();
  private systemStartTimes: Map<string, number> = new Map();
  
  // Quality check
  private frameCount: number = 0;
  private lastQualityCheck: number = 0;
  private qualityChangeCount: number = 0;
  
  // Callbacks
  private onQualityChange?: (level: QualityLevel, settings: QualitySettings) => void;
  
  /**
   * Create a new performance manager
   * @param config Performance configuration
   */
  constructor(config: Partial<PerformanceConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    
    // Initialize system budgets
    for (const budget of DEFAULT_BUDGETS) {
      this.systemBudgets.set(budget.name, { ...budget });
    }
  }
  
  /**
   * Set callback for quality changes
   * @param callback Function called when quality changes
   */
  setOnQualityChange(callback: (level: QualityLevel, settings: QualitySettings) => void): void {
    this.onQualityChange = callback;
  }
  
  /**
   * Begin frame timing
   */
  beginFrame(): void {
    this.frameStartTime = performance.now();
    this.frameCount++;
  }
  
  /**
   * End frame timing and calculate FPS
   */
  endFrame(): void {
    const frameTime = performance.now() - this.frameStartTime;
    
    // Update frame time history
    this.frameTimeHistory.push(frameTime);
    if (this.frameTimeHistory.length > this.config.historySize) {
      this.frameTimeHistory.shift();
    }
    
    // Calculate average frame time
    this.averageFrameTime = this.frameTimeHistory.reduce((a, b) => a + b, 0) / this.frameTimeHistory.length;
    
    // Calculate FPS (with smoothing)
    const instantFPS = 1000 / Math.max(frameTime, 0.001);
    this.fpsHistory.push(instantFPS);
    if (this.fpsHistory.length > 30) {
      this.fpsHistory.shift();
    }
    this.currentFPS = this.fpsHistory.reduce((a, b) => a + b, 0) / this.fpsHistory.length;
    
    // Check quality adjustment
    if (this.frameCount - this.lastQualityCheck >= this.config.qualityCheckInterval) {
      this.checkQualityAdjustment();
      this.lastQualityCheck = this.frameCount;
    }
    
    // Reset system budgets for next frame
    for (const budget of this.systemBudgets.values()) {
      budget.current = 0;
    }
  }
  
  /**
   * Begin timing a system
   * @param name System name
   */
  beginSystem(name: string): void {
    this.systemStartTimes.set(name, performance.now());
  }
  
  /**
   * End timing a system
   * @param name System name
   */
  endSystem(name: string): void {
    const startTime = this.systemStartTimes.get(name);
    if (startTime === undefined) {
      return;
    }
    
    const elapsed = performance.now() - startTime;
    const budget = this.systemBudgets.get(name);
    
    if (budget) {
      budget.current = elapsed;
      // Rolling average
      budget.average = budget.average * 0.95 + elapsed * 0.05;
      budget.overBudget = elapsed > budget.target;
    }
    
    this.systemStartTimes.delete(name);
  }
  
  /**
   * Check if quality adjustment is needed
   */
  private checkQualityAdjustment(): void {
    const levels = [QualityLevel.HIGH, QualityLevel.MEDIUM, QualityLevel.LOW, QualityLevel.MINIMUM];
    const currentIndex = levels.indexOf(this.qualityLevel);
    
    // Check if we need to reduce quality
    if (this.currentFPS < this.config.qualityReductionThreshold) {
      if (currentIndex < levels.length - 1) {
        this.setQualityLevel(levels[currentIndex + 1]!);
      }
    }
    // Check if we can restore quality
    else if (this.currentFPS > this.config.qualityRestorationThreshold) {
      if (currentIndex > 0) {
        this.setQualityLevel(levels[currentIndex - 1]!);
      }
    }
  }
  
  /**
   * Set quality level
   * @param level New quality level
   */
  setQualityLevel(level: QualityLevel): void {
    if (level === this.qualityLevel) {
      return;
    }
    
    const oldLevel = this.qualityLevel;
    this.qualityLevel = level;
    this.qualitySettings = QUALITY_SETTINGS[level];
    this.qualityChangeCount++;
    
    console.log(`[Performance] Quality changed: ${oldLevel} → ${level} (FPS: ${this.currentFPS.toFixed(1)})`);
    
    if (this.onQualityChange) {
      this.onQualityChange(level, this.qualitySettings);
    }
  }
  
  /**
   * Manually reduce quality level
   */
  reduceQuality(): void {
    const levels = [QualityLevel.HIGH, QualityLevel.MEDIUM, QualityLevel.LOW, QualityLevel.MINIMUM];
    const currentIndex = levels.indexOf(this.qualityLevel);
    
    if (currentIndex < levels.length - 1) {
      this.setQualityLevel(levels[currentIndex + 1]!);
    }
  }
  
  /**
   * Manually restore quality level
   */
  restoreQuality(): void {
    const levels = [QualityLevel.HIGH, QualityLevel.MEDIUM, QualityLevel.LOW, QualityLevel.MINIMUM];
    const currentIndex = levels.indexOf(this.qualityLevel);
    
    if (currentIndex > 0) {
      this.setQualityLevel(levels[currentIndex - 1]!);
    }
  }
  
  /**
   * Check if current quality should be reduced
   */
  get shouldReduceQuality(): boolean {
    return this.currentFPS < this.config.qualityReductionThreshold;
  }
  
  /**
   * Check if quality can be restored
   */
  get canRestoreQuality(): boolean {
    return this.currentFPS > this.config.qualityRestorationThreshold;
  }
  
  /**
   * Get current FPS
   */
  get fps(): number {
    return this.currentFPS;
  }
  
  /**
   * Get current frame time
   */
  get frameTime(): number {
    return this.frameTimeHistory.length > 0 
      ? this.frameTimeHistory[this.frameTimeHistory.length - 1]! 
      : 0;
  }
  
  /**
   * Get current quality settings
   */
  get settings(): QualitySettings {
    return this.qualitySettings;
  }
  
  /**
   * Get current quality level
   */
  get quality(): QualityLevel {
    return this.qualityLevel;
  }
  
  /**
   * Get system budgets
   */
  get budgets(): SystemBudget[] {
    return Array.from(this.systemBudgets.values());
  }
  
  /**
   * Get performance metrics
   */
  getMetrics(): PerformanceMetrics {
    return {
      fps: this.currentFPS,
      frameTime: this.frameTime,
      averageFrameTime: this.averageFrameTime,
      qualityLevel: this.qualityLevel,
      systemBudgets: Array.from(this.systemBudgets.values()),
      totalActiveObjects: 0, // Set externally
      memoryUsage: (performance as any).memory?.usedJSHeapSize || 0
    };
  }
  
  /**
   * Check if a system is over budget
   * @param name System name
   */
  isSystemOverBudget(name: string): boolean {
    const budget = this.systemBudgets.get(name);
    return budget ? budget.overBudget : false;
  }
  
  /**
   * Get remaining budget for a system
   * @param name System name
   */
  getRemainingBudget(name: string): number {
    const budget = this.systemBudgets.get(name);
    return budget ? Math.max(0, budget.target - budget.current) : 0;
  }
  
  /**
   * Check if we should skip a system this frame
   * @param name System name
   */
  shouldSkipSystem(name: string): boolean {
    // Skip if over budget
    if (this.isSystemOverBudget(name)) {
      return true;
    }
    
    // Skip based on update frequency
    if (this.qualitySettings.updateFrequency > 1) {
      return this.frameCount % this.qualitySettings.updateFrequency !== 0;
    }
    
    return false;
  }
  
  /**
   * Get recommended dungeon size for current quality
   */
  get recommendedDungeonSize(): number {
    return this.qualitySettings.dungeonSize;
  }
  
  /**
   * Get maximum entities for current quality
   */
  get maxEntities(): number {
    return this.qualitySettings.maxEntities;
  }
  
  /**
   * Reset performance manager
   */
  reset(): void {
    this.frameTimeHistory = [];
    this.fpsHistory = [];
    this.frameCount = 0;
    this.lastQualityCheck = 0;
    this.qualityChangeCount = 0;
    this.setQualityLevel(QualityLevel.HIGH);
  }
}

// ============================================
// Singleton Instance
// ============================================

/**
 * Global performance manager instance
 */
export const performanceManager = new PerformanceManager();

/**
 * Initialize performance monitoring
 * @param onQualityChange Callback for quality changes
 */
export function initializePerformanceMonitoring(
  onQualityChange?: (level: QualityLevel, settings: QualitySettings) => void
): PerformanceManager {
  if (onQualityChange) {
    performanceManager.setOnQualityChange(onQualityChange);
  }
  
  console.log('[Performance] Monitoring initialized');
  return performanceManager;
}

/**
 * Performance budget decorator
 * Use to wrap functions with performance tracking
 */
export function trackPerformance(systemName: string) {
  return function (target: any, propertyKey: string, descriptor: PropertyDescriptor) {
    const originalMethod = descriptor.value;
    
    descriptor.value = function (...args: any[]) {
      performanceManager.beginSystem(systemName);
      const result = originalMethod.apply(this, args);
      performanceManager.endSystem(systemName);
      return result;
    };
    
    return descriptor;
  };
}

/**
 * Create a performance-tracked version of a function
 */
export function withPerformanceTracking<T extends (...args: any[]) => any>(
  fn: T,
  systemName: string
): T {
  return ((...args: any[]) => {
    performanceManager.beginSystem(systemName);
    const result = fn(...args);
    performanceManager.endSystem(systemName);
    return result;
  }) as T;
}
