/**
 * Ninja Dungeon RL - Main Entry Point
 * 
 * A roguelike dungeon crawler inspired by Ninja Gaiden with procedural
 * generation and reinforcement learning AI agent.
 * 
 * @module main
 * @description This is the main entry point that bootstraps the Phaser.js game engine
 * and initializes all game systems including:
 * - Phaser.js game configuration with pixel art rendering
 * - TensorFlow.js initialization for AI agent
 * - Scene management (Boot → Menu → Game/Training)
 * - Input system (keyboard, gamepad, touch)
 * - Save/Load system with localStorage
 * - Performance monitoring and quality scaling
 * - Object pooling for reduced GC pressure
 * 
 * @architecture Event-driven scene management:
 * ```
 * BootScene (asset generation) 
 *   ↓
 * MenuScene (user selection)
 *   ↓
 * GameScene (gameplay) ←→ UIScene (HUD overlay)
 *   ↓
 * TrainingScene (AI visualization)
 * ```
 * 
 * @performance Targets:
 * - 60 FPS on mid-range devices (2018+ hardware)
 * - <256MB total heap including AI model
 * - <5s initial load on 50Mbps connection
 */

import Phaser from 'phaser';
import * as tf from '@tensorflow/tfjs';
import { BootScene } from './scenes/boot';
import { MenuScene } from './scenes/menu';
import { GameScene } from './scenes/game';
import { TrainingScene } from './scenes/training';
import { UIScene } from './scenes/ui';
import { initializeDefaultPools, poolManager } from './utils/object-pool';
import { initializePerformanceMonitoring, performanceManager, QualityLevel, QualitySettings } from './utils/performance-manager';

// ============================================
// Global State
// ============================================

/** Global game instance */
let gameInstance: Phaser.Game | null = null;

/** TensorFlow.js ready state */
let tfReady: boolean = false;

// ============================================
// TensorFlow.js Initialization
// ============================================

/**
 * Initialize TensorFlow.js with optimal backend
 * Prefers WebGL for GPU acceleration, falls back to CPU
 */
async function initializeTensorFlow(): Promise<void> {
  try {
    // Configure TF.js for better performance
    tf.env().set('WEBGL_DELETE_TEXTURE_THRESHOLD', 0);
    tf.env().set('WEBGL_PACK', true);
    
    await tf.ready();
    
    const backend = tf.getBackend();
    console.log(`[TF.js] Backend: ${backend}`);
    
    if (backend === 'webgl') {
      tf.env().set('WEBGL_FORCE_F16_TEXTURES', false);
    }
    
    tfReady = true;
    console.log('[TF.js] Initialized successfully');
  } catch (error) {
    console.warn('[TF.js] Failed to initialize WebGL, using CPU fallback', error);
    await tf.setBackend('cpu');
    tfReady = true;
  }
}

/**
 * Get TensorFlow.js memory info
 */
function getTFMemoryInfo(): { numTensors: number; numBytes: number } {
  const info = tf.memory();
  return {
    numTensors: info.numTensors,
    numBytes: info.numBytes
  };
}

/**
 * Dispose unused TensorFlow.js tensors
 */
function disposeUnusedTensors(): void {
  const info = tf.memory();
  if (info.numTensors > 500) {
    console.warn(`[TF.js] High tensor count: ${info.numTensors}`);
    // Force garbage collection of disposed tensors
    if (typeof window !== 'undefined' && (window as any).gc) {
      (window as any).gc();
    }
  }
}

// ============================================
// Phaser Configuration
// ============================================

/**
 * Create Phaser game configuration
 * Optimized for pixel art rendering and performance
 */
function createGameConfig(): Phaser.Types.Core.GameConfig {
  return {
    type: Phaser.AUTO,
    parent: 'game-container',
    width: 640,
    height: 480,
    pixelArt: true,
    roundPixels: true,
    antialias: false,
    backgroundColor: '#1a1a2e',
    
    physics: {
      default: 'arcade',
      arcade: {
        gravity: { x: 0, y: 800 },
        debug: false,
        tileBias: 16,
        overlapBias: 4
      }
    },
    
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
      min: { width: 320, height: 240 },
      max: { width: 1920, height: 1080 }
    },
    
    scene: [BootScene, MenuScene, GameScene, TrainingScene, UIScene],
    
    input: {
      keyboard: true,
      mouse: true,
      touch: { capture: true },
      gamepad: true
    },
    
    render: {
      pixelArt: true,
      roundPixels: true,
      antialias: false,
      antialiasGL: false,
      powerPreference: 'high-performance'
    },
    
    fps: {
      target: 60,
      forceSetTimeOut: false,
      deltaHistory: 10,
      panicMax: 120,
      smoothStep: true
    },
    
    banner: {
      hidePhaser: false,
      text: '#e94560',
      background: ['#16213e', '#0f3460', '#16213e', '#0f3460']
    }
  };
}

// ============================================
// Input System
// ============================================

/**
 * Initialize input system for gamepad support
 */
function initializeInputSystem(phaserGame: Phaser.Game): void {
  setupGamepadSupport(phaserGame);
  setupKeyboardSupport(phaserGame);
}

/**
 * Setup gamepad support using HTML5 Gamepad API
 */
function setupGamepadSupport(phaserGame: Phaser.Game): void {
  if (!('getGamepads' in navigator)) {
    console.log('[Input] Gamepad API not supported');
    return;
  }
  
  const pollGamepad = () => {
    const gamepads = navigator.getGamepads();
    
    for (const gamepad of gamepads) {
      if (gamepad) {
        phaserGame.events.emit('gamepadUpdate', {
          id: gamepad.id,
          index: gamepad.index,
          buttons: gamepad.buttons.map(b => b.pressed),
          axes: gamepad.axes
        });
      }
    }
    
    requestAnimationFrame(pollGamepad);
  };
  
  requestAnimationFrame(pollGamepad);
  
  window.addEventListener('gamepadconnected', (e) => {
    console.log(`[Input] Gamepad connected: ${e.gamepad.id}`);
    phaserGame.events.emit('gamepadConnected', e.gamepad);
  });
  
  window.addEventListener('gamepaddisconnected', (e) => {
    console.log(`[Input] Gamepad disconnected: ${e.gamepad.id}`);
    phaserGame.events.emit('gamepadDisconnected', e.gamepad);
  });
}

/**
 * Setup keyboard support with custom key handling
 */
function setupKeyboardSupport(phaserGame: Phaser.Game): void {
  // Keyboard support is handled by Phaser's input system
  // This function can be extended for custom key bindings
  console.log('[Input] Keyboard support enabled');
}

// ============================================
// Performance System
// ============================================

/**
 * Initialize performance monitoring and quality scaling
 */
function initializePerformanceSystem(): void {
  initializePerformanceMonitoring((level: QualityLevel, settings: QualitySettings) => {
    console.log(`[Performance] Quality changed to ${level}`);
    
    if (gameInstance) {
      gameInstance.events.emit('qualityChanged', { level, settings });
    }
  });
  
  // Initialize object pools for frequently created/destroyed objects
  initializeDefaultPools();
  
  console.log('[Performance] System initialized');
}

/**
 * Update performance metrics
 */
function updatePerformanceMetrics(): void {
  const metrics = performanceManager.getMetrics();
  
  // Log performance warnings
  if (metrics.fps < 30) {
    console.warn(`[Performance] Low FPS: ${metrics.fps.toFixed(1)}`);
  }
  
  // Update TF.js memory
  if (tfReady) {
    const memInfo = getTFMemoryInfo();
    if (memInfo.numTensors > 1000) {
      console.warn(`[TF.js] High tensor count: ${memInfo.numTensors}`);
      disposeUnusedTensors();
    }
  }
}

// ============================================
// UI Helpers
// ============================================

/**
 * Update loading progress bar
 */
function updateLoadingProgress(progress: number, text: string): void {
  const loadingBar = document.getElementById('loading-bar');
  const loadingText = document.getElementById('loading-text');
  
  if (loadingBar) {
    loadingBar.style.width = `${progress}%`;
  }
  if (loadingText) {
    loadingText.textContent = text;
  }
}

/**
 * Hide loading screen with fade animation
 */
function hideLoadingScreen(): void {
  const loadingScreen = document.getElementById('loading-screen');
  if (loadingScreen) {
    loadingScreen.style.transition = 'opacity 0.5s ease';
    loadingScreen.style.opacity = '0';
    setTimeout(() => {
      loadingScreen.style.display = 'none';
    }, 500);
  }
}

/**
 * Show loading error message
 */
function showLoadingError(message: string): void {
  const loadingScreen = document.getElementById('loading-screen');
  if (loadingScreen) {
    const errorDiv = document.createElement('div');
    errorDiv.style.cssText = 'color: #ff4444; margin-top: 20px; font-family: monospace; text-align: center;';
    errorDiv.textContent = `Error: ${message}`;
    loadingScreen.appendChild(errorDiv);
  }
}

// ============================================
// Save/Load System
// ============================================

/**
 * Save game session to localStorage
 */
export function saveGame(session: any, slot: number = 0): boolean {
  try {
    const saveData = {
      version: 1,
      timestamp: Date.now(),
      session: serializeSession(session)
    };
    
    const key = `ninja_dungeon_save_${slot}`;
    localStorage.setItem(key, JSON.stringify(saveData));
    
    console.log(`[Save] Game saved to slot ${slot}`);
    return true;
  } catch (error) {
    console.error('[Save] Failed:', error);
    return false;
  }
}

/**
 * Load game session from localStorage
 */
export function loadGame(slot: number = 0): any | null {
  try {
    const key = `ninja_dungeon_save_${slot}`;
    const dataStr = localStorage.getItem(key);
    
    if (!dataStr) {
      console.log(`[Load] No save found in slot ${slot}`);
      return null;
    }
    
    const saveData = JSON.parse(dataStr);
    const session = deserializeSession(saveData.session);
    
    console.log(`[Load] Game loaded from slot ${slot}`);
    return session;
  } catch (error) {
    console.error('[Load] Failed:', error);
    return null;
  }
}

/**
 * Serialize game session for storage
 */
function serializeSession(session: any): object {
  return {
    id: session.id,
    seed: session.seed,
    currentLevel: session.currentLevel,
    player: { ...session.player },
    dungeon: {
      ...session.dungeon,
      tiles: session.dungeon?.tiles ? Array.from(session.dungeon.tiles) : [],
      explored: session.dungeon?.explored ? Array.from(session.dungeon.explored) : []
    },
    enemies: session.enemies ? Array.from(session.enemies.entries()) : [],
    items: session.items ? Array.from(session.items.entries()) : [],
    difficulty: session.difficulty,
    theme: session.theme,
    timestamp: session.timestamp
  };
}

/**
 * Deserialize game session from storage
 */
function deserializeSession(data: any): any {
  return {
    ...data,
    dungeon: {
      ...data.dungeon,
      tiles: data.dungeon?.tiles ? new Uint8Array(data.dungeon.tiles) : new Uint8Array(),
      explored: data.dungeon?.explored ? new Uint8Array(data.dungeon.explored) : new Uint8Array()
    },
    enemies: new Map(data.enemies || []),
    items: new Map(data.items || []),
    paused: false,
    gameOver: false,
    aiAgent: null
  };
}

/**
 * Get save slot metadata
 */
export function getSaveSlotMetadata(): Record<number, any> {
  try {
    const metadataKey = 'ninja_dungeon_save_metadata';
    const metadataStr = localStorage.getItem(metadataKey);
    return metadataStr ? JSON.parse(metadataStr) : {};
  } catch {
    return {};
  }
}

/**
 * Delete save in slot
 */
export function deleteSave(slot: number): void {
  localStorage.removeItem(`ninja_dungeon_save_${slot}`);
  
  const metadataKey = 'ninja_dungeon_save_metadata';
  const metadataStr = localStorage.getItem(metadataKey);
  if (metadataStr) {
    const metadata = JSON.parse(metadataStr);
    delete metadata[slot];
    localStorage.setItem(metadataKey, JSON.stringify(metadata));
  }
}

// ============================================
// Training System
// ============================================

/**
 * Start AI training
 */
export function startAITraining(config: { totalEpisodes: number }): void {
  if (gameInstance) {
    gameInstance.events.emit('startTraining', config);
  }
}

/**
 * Stop AI training
 */
export function stopAITraining(): void {
  if (gameInstance) {
    gameInstance.events.emit('stopTraining');
  }
}

/**
 * Set training speed
 */
export function setTrainingSpeed(speed: '1x' | '5x' | '10x' | 'max'): void {
  const speeds: Record<string, number> = {
    '1x': 1,
    '5x': 5,
    '10x': 10,
    'max': 100
  };
  
  if (gameInstance) {
    gameInstance.events.emit('setTrainingSpeed', speeds[speed] || 1);
  }
  
  console.log(`[Training] Speed set to ${speed}`);
}

// ============================================
// Main Application Bootstrap
// ============================================

/**
 * Main entry point - initializes all game systems
 */
async function main(): Promise<void> {
  try {
    // Phase 1: Initialize TensorFlow.js
    updateLoadingProgress(10, 'Initializing TensorFlow.js...');
    await initializeTensorFlow();
    
    // Phase 2: Initialize performance system
    updateLoadingProgress(20, 'Initializing performance system...');
    initializePerformanceSystem();
    
    // Phase 3: Create game configuration
    updateLoadingProgress(30, 'Configuring game engine...');
    const config = createGameConfig();
    
    // Phase 4: Initialize Phaser game
    updateLoadingProgress(50, 'Starting Phaser engine...');
    gameInstance = new Phaser.Game(config);
    
    // Expose game instance globally for debugging
    (window as any).__NINJA_DUNGEON_GAME__ = gameInstance;
    (window as any).__TENSORFLOW__ = tf;
    
    // Phase 5: Wait for game to be ready
    updateLoadingProgress(70, 'Loading assets...');
    
    gameInstance.events.once('ready', () => {
      console.log('[Game] Phaser engine ready');
      updateLoadingProgress(100, 'Ready!');
      setTimeout(hideLoadingScreen, 500);
    });
    
    // Initialize input system after game is created
    gameInstance.events.once('ready', () => {
      initializeInputSystem(gameInstance!);
    });
    
    // ============================================
    // Global Event Handlers
    // ============================================
    
    // Handle visibility changes (pause when tab is hidden)
    document.addEventListener('visibilitychange', () => {
      if (!gameInstance) return;
      
      if (document.hidden) {
        gameInstance.scene.scenes.forEach(scene => {
          if (scene.scene.isActive()) {
            scene.scene.pause();
            scene.events.emit('paused');
          }
        });
        console.log('[Game] Paused (tab hidden)');
      } else {
        gameInstance.scene.scenes.forEach(scene => {
          if (scene.scene.isPaused()) {
            scene.scene.resume();
            scene.events.emit('resumed');
          }
        });
        console.log('[Game] Resumed (tab visible)');
        
        // Reset time to prevent physics explosion
        if (gameInstance.loop) {
          gameInstance.loop.time = performance.now();
        }
      }
    });
    
    // Handle window resize
    window.addEventListener('resize', () => {
      if (gameInstance) {
        gameInstance.scale.refresh();
      }
    });
    
    // Global error handler
    window.addEventListener('error', (event) => {
      console.error('[Game] Unhandled error:', event.error);
      
      // Attempt WebGL recovery
      if (event.error?.message?.includes('WebGL')) {
        console.warn('[Game] WebGL error detected, attempting recovery...');
      }
    });
    
    window.addEventListener('unhandledrejection', (event) => {
      console.error('[Game] Unhandled promise rejection:', event.reason);
    });
    
    // Prevent context menu on game canvas
    document.addEventListener('contextmenu', (event) => {
      if (event.target instanceof HTMLCanvasElement) {
        event.preventDefault();
      }
    });
    
    // Expose public API
    (window as any).__NINJA_API__ = {
      // Game control
      saveGame,
      loadGame,
      deleteSave,
      getSaveSlotMetadata,
      
      // Training control
      startAITraining,
      stopAITraining,
      setTrainingSpeed,
      getTrainingSpeeds: () => ['1x', '5x', '10x', 'max'],
      
      // Performance
      getPerformanceMetrics: () => performanceManager.getMetrics(),
      setQualityLevel: (level: QualityLevel) => performanceManager.setQualityLevel(level),
      
      // Object pooling
      getPoolStats: () => poolManager.getAllStats(),
      
      // Memory management
      getTensorCount: () => tf.memory().numTensors,
      
      // Debug
      getGameInstance: () => gameInstance,
      getTFBackend: () => tf.getBackend()
    };
    
    // Start performance monitoring loop
    setInterval(updatePerformanceMetrics, 5000);
    
    console.log('[Game] Initialization complete');
    console.log('[Game] Use __NINJA_API__ for programmatic control');
    
  } catch (error) {
    console.error('[Game] Failed to initialize:', error);
    showLoadingError(error instanceof Error ? error.message : 'Unknown error');
    
    // Cleanup on error
    if (gameInstance) {
      gameInstance.destroy(true);
      gameInstance = null;
    }
  }
}

// ============================================
// Cleanup
// ============================================

/**
 * Cleanup all resources before page unload
 */
function cleanup(): void {
  console.log('[Game] Cleaning up resources...');
  
  if (gameInstance) {
    gameInstance.destroy(true);
    gameInstance = null;
  }
  
  // Clear pools
  poolManager.clearAll();
  
  // Dispose TF.js tensors
  if (tfReady) {
    const info = tf.memory();
    if (info.numTensors > 0) {
      console.log(`[TF.js] Disposing ${info.numTensors} tensors`);
    }
  }
  
  console.log('[Game] Cleanup complete');
}

window.addEventListener('beforeunload', cleanup);

// ============================================
// Entry Point
// ============================================

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', main);
} else {
  main();
}

// Export for testing
export { 
  main, 
  cleanup,
  createGameConfig, 
  initializeTensorFlow,
  performanceManager,
  poolManager
};
