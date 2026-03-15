/**
 * Ninja Dungeon RL - Performance Overlay
 * 
 * Real-time performance monitoring display showing FPS, frame time,
 * system budgets, quality level, and memory usage. Integrates with
 * the PerformanceManager for comprehensive metrics collection.
 * 
 * @module ui/performance-overlay
 * @see PERFORMANCE_MONITORING_IMPLEMENTATION.md for full documentation
 * 
 * @description This overlay provides:
 * - Real-time FPS counter with color coding
 * - Frame time graph visualization
 * - System timing breakdown (physics, AI, rendering, other)
 * - Quality level indicator
 * - Memory usage tracking
 * - Performance warnings for over-budget systems
 * 
 * ## Public API
 * 
 * ### Constructor
 * - `new PerformanceOverlay(scene, config?)` - Creates overlay instance
 * 
 * ### Instance Methods
 * - `update()` - Update overlay display with latest metrics (call each frame)
 * - `toggle()` - Toggle overlay visibility
 * - `setVisible(visible)` - Set overlay visibility explicitly
 * - `beginSystem(name)` - Begin timing a system (physics, ai, rendering, other)
 * - `endSystem(name)` - End timing a system
 * - `getMetrics()` - Get current PerformanceMetrics object
 * - `getSummary()` - Get performance summary as formatted text
 * - `setPosition(x, y)` - Set overlay position on screen
 * - `reset()` - Reset overlay state and history
 * - `destroy()` - Clean up resources
 * 
 * ### Static/Exported Functions
 * - `getFPSColor(fps)` - Get color string for FPS value
 * - `getQualityColor(level)` - Get color string for quality level
 * - `formatMemory(bytes)` - Format bytes to human-readable string
 * - `isSystemOverBudget(name)` - Check if system exceeds budget
 * - `getRemainingBudget(name)` - Get remaining budget time in ms
 * 
 * ## Configuration
 * 
 * Overlay position, sizing, and appearance can be customized via OVERLAY_CONFIG:
 * - `x`, `y` - Position on screen (default: 10, 10)
 * - `width` - Overlay width in pixels (default: 220)
 * - `padding` - Internal padding (default: 8)
 * - `lineHeight` - Text line height (default: 14)
 * - `graphHeight` - FPS graph height (default: 40)
 * - `graphWidth` - FPS graph width (default: 200)
 * - `backgroundAlpha` - Background transparency 0-1 (default: 0.85)
 * - `borderRadius` - Corner radius (default: 6)
 * 
 * ## User-Facing Instructions
 * 
 * ### Accessing the Overlay
 * - Press **F4** to toggle the performance overlay
 * - The overlay appears in the top-right corner by default
 * 
 * ### Interpreting Metrics
 * - **FPS**: Frames per second (green ≥55, yellow 30-54, red <30)
 * - **Frame**: Current frame time in milliseconds (target <16.67ms)
 * - **Quality**: Current auto-scaling level (HIGH/MED/LOW/MIN)
 * - **Memory**: JavaScript heap usage in MB (target <256MB)
 * - **Physics/AI/Render/Other**: System timing vs budget
 *   - Green: Under budget
 *   - Yellow: Near budget (>80%)
 *   - Red: Over budget
 * - **FPS History Graph**: 60-second history with 30fps threshold line
 * 
 * ## Performance Budgets
 * - Physics: 2ms target
 * - AI: 3ms target
 * - Rendering: 8ms target
 * - Other: 3ms target
 * 
 * @usage
 * ```typescript
 * const overlay = new PerformanceOverlay(scene);
 * overlay.setVisible(true); // Toggle with F4
 * overlay.update(); // Call each frame
 * 
 * // Track system performance
 * overlay.beginSystem('physics');
 * // ... physics code
 * overlay.endSystem('physics');
 * 
 * // Get metrics
 * const metrics = overlay.getMetrics();
 * console.log(`FPS: ${metrics.fps}`);
 * ```
 */

import Phaser from 'phaser';
import { performanceManager, QualityLevel, SystemBudget, PerformanceMetrics } from '@utils/performance-manager';

// ============================================
// Configuration
// ============================================

/** Overlay position and sizing */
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

/** Color scheme */
const COLORS = {
  background: 0x0a0a1a,
  border: 0x1a1a3a,
  textPrimary: '#ffffff',
  textSecondary: '#888888',
  textMuted: '#555555',
  
  // FPS colors (based on performance)
  fpsGood: '#00ff88',      // >= 55 FPS
  fpsWarning: '#ffaa00',   // 30-54 FPS
  fpsBad: '#ff4444',       // < 30 FPS
  
  // System budget colors
  budgetGood: '#00ff88',   // Under budget
  budgetWarning: '#ffaa00', // Near budget
  budgetBad: '#ff4444',    // Over budget
  
  // Quality level colors
  qualityHigh: '#00ff88',
  qualityMedium: '#00aaff',
  qualityLow: '#ffaa00',
  qualityMinimum: '#ff4444',
  
  // Graph colors
  graphLine: 0x00ff88,
  graphFill: 0x00ff8833,
  graphGrid: 0x333355
};

/** Quality level display names */
const QUALITY_NAMES: Record<QualityLevel, string> = {
  [QualityLevel.HIGH]: 'HIGH',
  [QualityLevel.MEDIUM]: 'MED',
  [QualityLevel.LOW]: 'LOW',
  [QualityLevel.MINIMUM]: 'MIN'
};

/** Quality level colors */
const QUALITY_COLORS: Record<QualityLevel, string> = {
  [QualityLevel.HIGH]: COLORS.qualityHigh,
  [QualityLevel.MEDIUM]: COLORS.qualityMedium,
  [QualityLevel.LOW]: COLORS.qualityLow,
  [QualityLevel.MINIMUM]: COLORS.qualityMinimum
};

// ============================================
// Performance Overlay Class
// ============================================

/**
 * Performance monitoring overlay component
 * 
 * Displays real-time performance metrics including:
 * - FPS counter with historical graph
 * - Frame time breakdown by system
 * - Quality level and auto-scaling status
 * - Memory usage
 */
export class PerformanceOverlay {
  private scene: Phaser.Scene;
  private container!: Phaser.GameObjects.Container;
  private background!: Phaser.GameObjects.Graphics;
  
  // Text displays
  private fpsText!: Phaser.GameObjects.Text;
  private frameTimeText!: Phaser.GameObjects.Text;
  private qualityText!: Phaser.GameObjects.Text;
  private memoryText!: Phaser.GameObjects.Text;
  
  // System budget displays
  private physicsText!: Phaser.GameObjects.Text;
  private aiText!: Phaser.GameObjects.Text;
  private renderingText!: Phaser.GameObjects.Text;
  private otherText!: Phaser.GameObjects.Text;
  
  // Graph
  private fpsGraph!: Phaser.GameObjects.Graphics;
  private fpsHistory: number[] = [];
  private frameTimeHistory: number[] = [];
  private maxHistoryPoints: number = 60;
  
  // System timing tracking
  private systemTimers: Map<string, number> = new Map();
  
  // State
  private isVisible: boolean = false;
  private lastUpdateTime: number = 0;
  private updateInterval: number = 100; // Update display every 100ms
  
  // Configuration
  private config: typeof OVERLAY_CONFIG;
  
  /**
   * Create performance overlay
   * @param scene Parent Phaser scene
   * @param config Optional configuration overrides
   */
  constructor(scene: Phaser.Scene, config: Partial<typeof OVERLAY_CONFIG> = {}) {
    this.scene = scene;
    this.config = { ...OVERLAY_CONFIG, ...config };
    
    this.create();
  }
  
  /**
   * Create overlay UI elements
   */
  private create(): void {
    const { x, y, width, padding, lineHeight } = this.config;
    
    // Container
    this.container = this.scene.add.container(x, y);
    this.container.setScrollFactor(0); // Fixed to camera
    this.container.setDepth(200); // Above everything
    this.container.setVisible(false);
    
    // Calculate total height needed
    const totalHeight = this.calculateHeight();
    
    // Background
    this.background = this.scene.add.graphics();
    this.drawBackground(totalHeight);
    this.container.add(this.background);
    
    // Header
    let currentY = padding;
    const headerText = this.scene.add.text(width / 2, currentY, '⚡ PERFORMANCE', {
      fontFamily: '"Courier New", monospace',
      fontSize: '12px',
      color: COLORS.textPrimary,
      fontStyle: 'bold'
    }).setOrigin(0.5, 0);
    this.container.add(headerText);
    
    currentY += lineHeight + 4;
    
    // Divider
    const divider = this.scene.add.graphics();
    divider.lineStyle(1, COLORS.border);
    divider.beginPath();
    divider.moveTo(padding, currentY);
    divider.lineTo(width - padding, currentY);
    divider.strokePath();
    this.container.add(divider);
    
    currentY += 8;
    
    // FPS display
    this.fpsText = this.scene.add.text(padding, currentY, 'FPS: --', {
      fontFamily: '"Courier New", monospace',
      fontSize: '14px',
      color: COLORS.fpsGood,
      fontStyle: 'bold'
    });
    this.container.add(this.fpsText);
    currentY += lineHeight + 2;
    
    // Frame time display
    this.frameTimeText = this.scene.add.text(padding, currentY, 'Frame: --ms', {
      fontFamily: '"Courier New", monospace',
      fontSize: '11px',
      color: COLORS.textSecondary
    });
    this.container.add(this.frameTimeText);
    currentY += lineHeight;
    
    // Quality level
    this.qualityText = this.scene.add.text(padding, currentY, 'Quality: --', {
      fontFamily: '"Courier New", monospace',
      fontSize: '11px',
      color: COLORS.textSecondary
    });
    this.container.add(this.qualityText);
    currentY += lineHeight;
    
    // Memory usage
    this.memoryText = this.scene.add.text(padding, currentY, 'Memory: --', {
      fontFamily: '"Courier New", monospace',
      fontSize: '11px',
      color: COLORS.textSecondary
    });
    this.container.add(this.memoryText);
    currentY += lineHeight + 8;
    
    // System budgets header
    const budgetsHeader = this.scene.add.text(padding, currentY, 'SYSTEM TIMING', {
      fontFamily: '"Courier New", monospace',
      fontSize: '10px',
      color: COLORS.textMuted,
      fontStyle: 'bold'
    });
    this.container.add(budgetsHeader);
    currentY += lineHeight - 2;
    
    // Physics timing
    this.physicsText = this.scene.add.text(padding, currentY, 'Physics: --ms', {
      fontFamily: '"Courier New", monospace',
      fontSize: '11px',
      color: COLORS.textSecondary
    });
    this.container.add(this.physicsText);
    currentY += lineHeight;
    
    // AI timing
    this.aiText = this.scene.add.text(padding, currentY, 'AI: --ms', {
      fontFamily: '"Courier New", monospace',
      fontSize: '11px',
      color: COLORS.textSecondary
    });
    this.container.add(this.aiText);
    currentY += lineHeight;
    
    // Rendering timing
    this.renderingText = this.scene.add.text(padding, currentY, 'Render: --ms', {
      fontFamily: '"Courier New", monospace',
      fontSize: '11px',
      color: COLORS.textSecondary
    });
    this.container.add(this.renderingText);
    currentY += lineHeight;
    
    // Other timing
    this.otherText = this.scene.add.text(padding, currentY, 'Other: --ms', {
      fontFamily: '"Courier New", monospace',
      fontSize: '11px',
      color: COLORS.textSecondary
    });
    this.container.add(this.otherText);
    currentY += lineHeight + 8;
    
    // FPS Graph
    const graphLabel = this.scene.add.text(padding, currentY, 'FPS HISTORY', {
      fontFamily: '"Courier New", monospace',
      fontSize: '10px',
      color: COLORS.textMuted,
      fontStyle: 'bold'
    });
    this.container.add(graphLabel);
    currentY += lineHeight - 2;
    
    // Graph background
    const graphBg = this.scene.add.graphics();
    graphBg.fillStyle(0x000000, 0.5);
    graphBg.fillRect(padding, currentY, this.config.graphWidth, this.config.graphHeight);
    graphBg.lineStyle(1, COLORS.border);
    graphBg.strokeRect(padding, currentY, this.config.graphWidth, this.config.graphHeight);
    
    // Grid lines
    graphBg.lineStyle(1, COLORS.graphGrid, 0.5);
    for (let i = 1; i < 4; i++) {
      const gridY = currentY + (this.config.graphHeight / 4) * i;
      graphBg.beginPath();
      graphBg.moveTo(padding, gridY);
      graphBg.lineTo(padding + this.config.graphWidth, gridY);
      graphBg.strokePath();
    }
    this.container.add(graphBg);
    
    // FPS graph line
    this.fpsGraph = this.scene.add.graphics();
    this.fpsGraph.setPosition(padding, currentY);
    this.container.add(this.fpsGraph);
    
    // Labels for graph
    const label60 = this.scene.add.text(padding + this.config.graphWidth + 4, currentY, '60', {
      fontFamily: '"Courier New", monospace',
      fontSize: '8px',
      color: COLORS.textMuted
    });
    this.container.add(label60);
    
    const label30 = this.scene.add.text(padding + this.config.graphWidth + 4, currentY + this.config.graphHeight / 2, '30', {
      fontFamily: '"Courier New", monospace',
      fontSize: '8px',
      color: COLORS.textMuted
    });
    this.container.add(label30);
    
    const label0 = this.scene.add.text(padding + this.config.graphWidth + 4, currentY + this.config.graphHeight, '0', {
      fontFamily: '"Courier New", monospace',
      fontSize: '8px',
      color: COLORS.textMuted
    });
    this.container.add(label0);
  }
  
  /**
   * Calculate total overlay height
   */
  private calculateHeight(): number {
    const { padding, lineHeight } = this.config;
    // Header + divider + FPS + frameTime + quality + memory + system budgets (4) + graph + margins
    return padding * 3 + lineHeight * 11 + this.config.graphHeight + 30;
  }
  
  /**
   * Draw background
   */
  private drawBackground(height: number): void {
    const { width, borderRadius, padding } = this.config;
    
    this.background.clear();
    
    // Background fill
    this.background.fillStyle(COLORS.background, OVERLAY_CONFIG.backgroundAlpha);
    this.background.fillRoundedRect(0, 0, width, height, borderRadius);
    
    // Border
    this.background.lineStyle(1, COLORS.border);
    this.background.strokeRoundedRect(0, 0, width, height, borderRadius);
  }
  
  /**
   * Update overlay display
   */
  update(): void {
    if (!this.isVisible) return;
    
    const now = performance.now();
    if (now - this.lastUpdateTime < this.updateInterval) return;
    this.lastUpdateTime = now;
    
    // Get metrics from performance manager
    const metrics = performanceManager.getMetrics();
    
    // Update displays
    this.updateFPS(metrics.fps);
    this.updateFrameTime(metrics.frameTime);
    this.updateQuality(metrics.qualityLevel);
    this.updateMemory(metrics.memoryUsage);
    this.updateSystemBudgets(metrics.systemBudgets);
    this.updateFPSGraph(metrics.fps);
  }
  
  /**
   * Update FPS display
   */
  private updateFPS(fps: number): void {
    const roundedFps = Math.round(fps);
    let color = COLORS.fpsGood;
    
    if (fps < 30) {
      color = COLORS.fpsBad;
    } else if (fps < 55) {
      color = COLORS.fpsWarning;
    }
    
    this.fpsText.setText(`FPS: ${roundedFps}`);
    this.fpsText.setColor(color);
  }
  
  /**
   * Update frame time display
   */
  private updateFrameTime(frameTime: number): void {
    this.frameTimeText.setText(`Frame: ${frameTime.toFixed(2)}ms`);
    
    // Color based on frame time (16.67ms = 60fps target)
    if (frameTime > 33) {
      this.frameTimeText.setColor(COLORS.fpsBad);
    } else if (frameTime > 20) {
      this.frameTimeText.setColor(COLORS.fpsWarning);
    } else {
      this.frameTimeText.setColor(COLORS.textSecondary);
    }
  }
  
  /**
   * Update quality level display
   */
  private updateQuality(quality: QualityLevel): void {
    const name = QUALITY_NAMES[quality] || 'UNKNOWN';
    const color = QUALITY_COLORS[quality] || COLORS.textSecondary;
    
    this.qualityText.setText(`Quality: ${name}`);
    this.qualityText.setColor(color);
  }
  
  /**
   * Update memory usage display
   */
  private updateMemory(memoryBytes: number): void {
    const memoryMB = (memoryBytes / (1024 * 1024)).toFixed(1);
    this.memoryText.setText(`Memory: ${memoryMB}MB`);
    
    // Color based on memory usage (256MB target)
    if (memoryBytes > 200 * 1024 * 1024) {
      this.memoryText.setColor(COLORS.fpsBad);
    } else if (memoryBytes > 150 * 1024 * 1024) {
      this.memoryText.setColor(COLORS.fpsWarning);
    } else {
      this.memoryText.setColor(COLORS.textSecondary);
    }
  }
  
  /**
   * Update system budget displays
   */
  private updateSystemBudgets(budgets: SystemBudget[]): void {
    for (const budget of budgets) {
      const text = this.getBudgetText(budget.name);
      if (!text) continue;
      
      const value = budget.current.toFixed(2);
      const target = budget.target.toFixed(1);
      const label = this.getBudgetLabel(budget.name);
      
      text.setText(`${label}: ${value}/${target}ms`);
      
      // Color based on budget status
      const ratio = budget.current / budget.target;
      if (ratio > 1) {
        text.setColor(COLORS.budgetBad);
      } else if (ratio > 0.8) {
        text.setColor(COLORS.budgetWarning);
      } else {
        text.setColor(COLORS.budgetGood);
      }
    }
  }
  
  /**
   * Get budget text object by name
   */
  private getBudgetText(name: string): Phaser.GameObjects.Text | null {
    switch (name) {
      case 'physics': return this.physicsText;
      case 'ai': return this.aiText;
      case 'rendering': return this.renderingText;
      case 'other': return this.otherText;
      default: return null;
    }
  }
  
  /**
   * Get display label for budget
   */
  private getBudgetLabel(name: string): string {
    switch (name) {
      case 'physics': return 'Physics';
      case 'ai': return 'AI';
      case 'rendering': return 'Render';
      case 'other': return 'Other';
      default: return name;
    }
  }
  
  /**
   * Update FPS graph
   */
  private updateFPSGraph(fps: number): void {
    // Add to history
    this.fpsHistory.push(fps);
    if (this.fpsHistory.length > this.maxHistoryPoints) {
      this.fpsHistory.shift();
    }
    
    // Draw graph
    this.fpsGraph.clear();
    
    if (this.fpsHistory.length < 2) return;
    
    const { graphWidth, graphHeight } = this.config;
    const step = graphWidth / (this.maxHistoryPoints - 1);
    
    // Draw filled area
    this.fpsGraph.fillStyle(COLORS.graphFill, 0.3);
    this.fpsGraph.beginPath();
    this.fpsGraph.moveTo(0, graphHeight);
    
    for (let i = 0; i < this.fpsHistory.length; i++) {
      const x = i * step;
      const y = graphHeight - (this.fpsHistory[i] / 60) * graphHeight;
      this.fpsGraph.lineTo(x, Math.max(0, Math.min(graphHeight, y)));
    }
    
    this.fpsGraph.lineTo((this.fpsHistory.length - 1) * step, graphHeight);
    this.fpsGraph.closePath();
    this.fpsGraph.fillPath();
    
    // Draw line
    this.fpsGraph.lineStyle(1.5, COLORS.graphLine, 1);
    this.fpsGraph.beginPath();
    
    for (let i = 0; i < this.fpsHistory.length; i++) {
      const x = i * step;
      const y = graphHeight - (this.fpsHistory[i] / 60) * graphHeight;
      
      if (i === 0) {
        this.fpsGraph.moveTo(x, Math.max(0, Math.min(graphHeight, y)));
      } else {
        this.fpsGraph.lineTo(x, Math.max(0, Math.min(graphHeight, y)));
      }
    }
    
    this.fpsGraph.strokePath();
    
    // Draw 30fps threshold line
    this.fpsGraph.lineStyle(1, COLORS.fpsBad, 0.5);
    this.fpsGraph.beginPath();
    const threshold30Y = graphHeight - (30 / 60) * graphHeight;
    this.fpsGraph.moveTo(0, threshold30Y);
    this.fpsGraph.lineTo(graphWidth, threshold30Y);
    this.fpsGraph.strokePath();
  }
  
  /**
   * Begin timing a system
   * @param name System name (physics, ai, rendering, other)
   */
  beginSystem(name: string): void {
    performanceManager.beginSystem(name);
  }
  
  /**
   * End timing a system
   * @param name System name
   */
  endSystem(name: string): void {
    performanceManager.endSystem(name);
  }
  
  /**
   * Toggle overlay visibility
   */
  toggle(): void {
    this.setVisible(!this.isVisible);
  }
  
  /**
   * Set overlay visibility
   * @param visible Whether overlay should be visible
   */
  setVisible(visible: boolean): void {
    this.isVisible = visible;
    this.container.setVisible(visible);
  }
  
  /**
   * Get current visibility state
   */
  get visible(): boolean {
    return this.isVisible;
  }
  
  /**
   * Set overlay position
   * @param x X position
   * @param y Y position
   */
  setPosition(x: number, y: number): void {
    this.container.setPosition(x, y);
  }
  
  /**
   * Get performance summary as text
   */
  getSummary(): string {
    const metrics = performanceManager.getMetrics();
    const budgets = metrics.systemBudgets;
    
    const lines = [
      `FPS: ${Math.round(metrics.fps)} (${metrics.frameTime.toFixed(2)}ms)`,
      `Quality: ${QUALITY_NAMES[metrics.qualityLevel]}`,
      `Memory: ${(metrics.memoryUsage / (1024 * 1024)).toFixed(1)}MB`,
      '',
      'System Timings:',
      ...budgets.map(b => `  ${this.getBudgetLabel(b.name)}: ${b.current.toFixed(2)}/${b.target}ms ${b.overBudget ? '⚠️' : '✓'}`)
    ];
    
    return lines.join('\n');
  }
  
  /**
   * Get metrics for external use
   */
  getMetrics(): PerformanceMetrics {
    return performanceManager.getMetrics();
  }
  
  /**
   * Reset overlay state
   */
  reset(): void {
    this.fpsHistory = [];
    this.frameTimeHistory = [];
    this.systemTimers.clear();
    performanceManager.reset();
  }
  
  /**
   * Destroy overlay and clean up
   */
  destroy(): void {
    this.container.destroy();
  }
}

// ============================================
// Helper Functions
// ============================================

/**
 * Get FPS color based on value
 * @param fps Frames per second
 * @returns Color string
 */
export function getFPSColor(fps: number): string {
  if (fps >= 55) return COLORS.fpsGood;
  if (fps >= 30) return COLORS.fpsWarning;
  return COLORS.fpsBad;
}

/**
 * Get quality level color
 * @param level Quality level
 * @returns Color string
 */
export function getQualityColor(level: QualityLevel): string {
  return QUALITY_COLORS[level] || COLORS.textSecondary;
}

/**
 * Format memory size
 * @param bytes Memory in bytes
 * @returns Formatted string
 */
export function formatMemory(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

/**
 * Check if system is over budget
 * @param name System name
 * @returns True if over budget
 */
export function isSystemOverBudget(name: string): boolean {
  return performanceManager.isSystemOverBudget(name);
}

/**
 * Get remaining budget for system
 * @param name System name
 * @returns Remaining time in ms
 */
export function getRemainingBudget(name: string): number {
  return performanceManager.getRemainingBudget(name);
}

// Export configuration for customization
export { OVERLAY_CONFIG, COLORS, QUALITY_NAMES, QUALITY_COLORS };
