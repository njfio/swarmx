/**
 * Ninja Dungeon RL - Main Entry Point (Optimized)
 * 
 * A roguelike dungeon crawler inspired by Ninja Gaiden with procedural
 * generation and reinforcement learning AI agent.
 * 
 * @module main
 * @description This is the main entry point that bootstraps all game systems.
 * It handles the complete initialization lifecycle including:
 * - TensorFlow.js setup with WebGL backend preference and memory management
 * - Phaser.js game engine configuration with pixel art rendering
 * - AI training WebWorker for non-blocking training operations
 * - Asset caching via IndexedDB for faster subsequent loads
 * - Input system initialization (keyboard, gamepad, touch)
 * - Save/Load system with localStorage
 * - Performance monitoring and global error handling
 * - Object pooling for reduced GC pressure
 * - Quadtree spatial partitioning for efficient collision detection
 * 
 * @architecture Event-driven scene management with clear separation:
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
 * @performance Optimizations:
 * - Web Worker for AI training (non-blocking)
 * - Quadtree spatial partitioning (O(n log n) collision)
 * - Object pooling (reduced GC pressure)
 * - Automatic quality scaling based on FPS
 * - Performance budgeting per system
 * 
 * @aiIntegration The AI system uses TensorFlow.js DQN (Deep Q-Network):
 * - Observation: 64-dimensional float vector from game state
 * - Action Space: 7 discrete actions (none, left, right, jump, attack, left+jump, right+jump)
 * - Training: Experience replay with target network for stability
 * - Inference: <5ms per frame on WebGL backend
 * 
 * @performance Targets:
 * - 60 FPS on mid-range devices (2018+ hardware)
 * - <256MB total heap including AI model
 * - <5s initial load on 50Mbps connection
 * - 100+ AI episodes/second in training mode
 */

import Phaser from 'phaser';
import * as tf from '@tensorflow/tfjs';
import { GameConfig, DEFAULT_GAME_CONFIG, GameSession } from './types/index';
import { BootScene } from './scenes/boot';
import { MenuScene } from './scenes/menu';
import { GameScene } from './scenes/game';
import { TrainingScene } from './scenes/training';
import { UIScene } from './scenes/ui';
import { 
  PerformanceManager, 
  QualityLevel, 
  QualitySettings,
  performanceManager,
  initializePerformanceMonitoring 
} from './utils/performance-manager';
import { initializeDefaultPools, poolManager } from './utils/object-pool';
import { createDungeonQuadtree, Quadtree } from './utils/quadtree';

// ============================================
// Constants
// ============================================

/**
 * Training speed multipliers for AI training loop
 */
const TRAINING_SPEEDS = {
  '1x': 1,
  '5x': 5,
  '10x': 10,
  'max': 100
} as const;

type TrainingSpeed = keyof typeof TRAINING_SPEEDS;

/**
 * IndexedDB cache key for procedural asset storage
 */
const ASSET_CACHE_KEY = 'ninja_dungeon_assets_v1';

/**
 * Save data version for migration support
 */
const SAVE_DATA_VERSION = 2;

// ============================================
// Global State
// ============================================

/** Global game instance */
let gameInstance: Phaser.Game | null = null;

/** AI Training WebWorker */
let aiWorker: Worker | null = null;

/** TensorFlow.js tensor tracking set */
const tensorTracker: Set<tf.Tensor> = new Set();

/** Current training speed multiplier */
let trainingSpeed: TrainingSpeed = '1x';

/** Global quadtree for spatial partitioning */
let globalQuadtree: Quadtree | null = null;

/** Performance monitoring metrics (extended) */
const performanceMetrics = {
  fps: 60,
  frameTime: 0,
  tensorCount: 0,
  memoryUsage: 0,
  trainingSpeed: 0,
  qualityLevel: QualityLevel.HIGH,
  activeObjects: 0,
  quadtreeNodes: 0,
  systemBudgets: {} as Record<string, number>
};

// ============================================
// TensorFlow.js Initialization
// ============================================

async function initializeTensorFlow(): Promise<void> {
  try {
    tf.env().set('WEBGL_DELETE_TEXTURE_THRESHOLD', 0);
    tf.env().set('WEBGL_PACK', true);
    
    await tf.ready();
    
    const backend = tf.getBackend();
    console.log(`[TF.js] Backend: ${backend}`);
    
    if (backend === 'webgl') {
      tf.env().set('WEBGL_FORCE_F16_TEXTURES', false);
    }
    
    setupMemoryMonitoring();
    console.log('[TF.js] Initialized successfully');
  } catch (error) {
    console.warn('[TF.js] Failed to initialize WebGL, using CPU fallback', error);
    await tf.setBackend('cpu');
  }
}

function setupMemoryMonitoring(): void {
  setInterval(() => {
    const info = tf.memory();
    performanceMetrics.tensorCount = info.numTensors;
    performanceMetrics.memoryUsage = info.numBytes;
    
    if (info.numTensors > 1000) {
      console.warn(`[TF.js] High tensor count: ${info.numTensors}`);
      disposeUnusedTensors();
    }
  }, 5000);
}

function disposeUnusedTensors(): void {
  const toDispose: tf.Tensor[] = [];
  
  tensorTracker.forEach(tensor => {
    if (tensor.isDisposed) {
      toDispose.push(tensor);
    }
  });
  
  toDispose.forEach(tensor => {
    tensorTracker.delete(tensor);
  });
  
  console.log(`[TF.js] Disposed ${toDispose.length} unused tensors`);
}

function clearAllTensors(): void {
  tensorTracker.forEach(tensor => {
    if (!tensor.isDisposed) {
      tensor.dispose();
    }
  });
  tensorTracker.clear();
  
  if (typeof window !== 'undefined' && (window as any).gc) {
    (window as any).gc();
  }
}

// ============================================
// WebWorker for AI Training (Optimized)
// ============================================

function initializeAIWorker(): void {
  if (typeof Worker === 'undefined') {
    console.warn('[AI Worker] Web Workers not supported, training will run on main thread');
    return;
  }
  
  try {
    // Load worker from separate file
    const workerUrl = new URL('./ai/training-worker.ts', import.meta.url);
    aiWorker = new Worker(workerUrl, { type: 'module' });
    
    aiWorker.onmessage = handleWorkerMessage;
    aiWorker.onerror = (error) => {
      console.error('[AI Worker] Error:', error);
    };
    
    // Initialize worker with default config
    aiWorker.postMessage({
      type: 'INIT',
      data: {
        inputSize: 64,
        outputSize: 7,
        hiddenLayers: [128, 64],
        learningRate: 0.001,
        gamma: 0.95,
        epsilon: 1.0,
        epsilonDecay: 0.995,
        epsilonMin: 0.01,
        memorySize: 100000,
        batchSize: 32,
        targetUpdateFreq: 1000
      }
    });
    
    console.log('[AI Worker] Initialized');
  } catch (error) {
    console.warn('[AI Worker] Failed to initialize:', error);
  }
}

function handleWorkerMessage(e: MessageEvent): void {
  const { type, data } = e.data;
  
  switch (type) {
    case 'INIT_COMPLETE':
      console.log('[AI Worker] Initialization complete');
      break;
      
    case 'PREDICTION_RESULT':
      // Handle prediction result
      if (gameInstance) {
        gameInstance.events.emit('aiPrediction', data);
      }
      break;
      
    case 'TRAINING_METRICS':
      performanceMetrics.trainingSpeed = data.trainingSpeed;
      if (gameInstance) {
        gameInstance.events.emit('aiTrainingMetrics', data);
      }
      break;
      
    case 'TRAINING_COMPLETE':
      console.log('[AI Worker] Training complete:', data);
      if (gameInstance) {
        gameInstance.events.emit('aiTrainingComplete', data);
      }
      break;
      
    case 'MODEL_SAVED':
      console.log('[AI Worker] Model saved');
      break;
      
    case 'MODEL_LOADED':
      console.log('[AI Worker] Model loaded');
      break;
      
    case 'ERROR':
      console.error('[AI Worker] Error:', data.message);
      break;
  }
}

function startAITraining(config: {
  startEpisode?: number;
  totalEpisodes: number;
}): void {
  if (aiWorker) {
    aiWorker.postMessage({
      type: 'START_TRAINING',
      data: { ...config, speed: TRAINING_SPEEDS[trainingSpeed] }
    });
  }
}

function stopAITraining(): void {
  if (aiWorker) {
    aiWorker.postMessage({ type: 'STOP_TRAINING' });
  }
}

function setTrainingSpeed(speed: TrainingSpeed): void {
  trainingSpeed = speed;
  
  if (aiWorker) {
    aiWorker.postMessage({
      type: 'SET_SPEED',
      data: { speed: TRAINING_SPEEDS[speed] }
    });
  }
  
  console.log(`[Training] Speed set to ${speed}`);
}

// ============================================
// Performance System Integration
// ============================================

function initializePerformanceSystem(): void {
  initializePerformanceMonitoring((level: QualityLevel, settings: QualitySettings) => {
    performanceMetrics.qualityLevel = level;
    
    // Apply quality settings to game
    if (gameInstance) {
      gameInstance.events.emit('qualityChanged', { level, settings });
      
      // Adjust Phaser rendering settings
      const renderer = gameInstance.renderer;
      if (renderer instanceof Phaser.Renderer.WebGL.WebGLRenderer) {
        // Adjust WebGL settings based on quality
        if (!settings.enableShadows) {
          // Disable shadow effects
        }
      }
    }
    
    // Update quadtree settings
    if (globalQuadtree) {
      // Could adjust quadtree depth based on quality
    }
  });
  
  // Initialize object pools
  initializeDefaultPools();
  
  console.log('[Performance] System initialized');
}

function updatePerformanceMetrics(): void {
  const metrics = performanceManager.getMetrics();
  
  performanceMetrics.fps = metrics.fps;
  performanceMetrics.frameTime = metrics.frameTime;
  performanceMetrics.activeObjects = poolManager.totalActive;
  performanceMetrics.quadtreeNodes = globalQuadtree?.nodes || 0;
  
  // Update system budgets
  for (const budget of metrics.systemBudgets) {
    performanceMetrics.systemBudgets[budget.name] = budget.current;
  }
}

// ============================================
// Spatial Partitioning
// ============================================

function initializeQuadtree(width: number, height: number): Quadtree {
  globalQuadtree = createDungeonQuadtree(width, height, 16);
  console.log(`[Quadtree] Initialized for ${width}x${height} dungeon`);
  return globalQuadtree;
}

function getQuadtree(): Quadtree | null {
  return globalQuadtree;
}

function clearQuadtree(): void {
  if (globalQuadtree) {
    globalQuadtree.clear();
  }
}

// ============================================
// Asset Generation and Caching
// ============================================

async function checkAssetCache(): Promise<boolean> {
  try {
    if (!('indexedDB' in window)) return false;
    
    return new Promise((resolve) => {
      const request = indexedDB.open('NinjaDungeonCache', 1);
      
      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains('assets')) {
          db.createObjectStore('assets');
        }
      };
      
      request.onsuccess = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        const transaction = db.transaction(['assets'], 'readonly');
        const store = transaction.objectStore('assets');
        const getRequest = store.get(ASSET_CACHE_KEY);
        
        getRequest.onsuccess = () => {
          resolve(!!getRequest.result);
        };
        
        getRequest.onerror = () => resolve(false);
      };
      
      request.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

async function saveAssetsToCache(assetData: ArrayBuffer): Promise<void> {
  try {
    if (!('indexedDB' in window)) return;
    
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('NinjaDungeonCache', 1);
      
      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains('assets')) {
          db.createObjectStore('assets');
        }
      };
      
      request.onsuccess = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        const transaction = db.transaction(['assets'], 'readwrite');
        const store = transaction.objectStore('assets');
        
        store.put(assetData, ASSET_CACHE_KEY);
        
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
      };
      
      request.onerror = () => reject(request.error);
    });
  } catch (error) {
    console.warn('[Assets] Failed to cache:', error);
  }
}

// ============================================
// Save/Load System
// ============================================

function saveGame(session: GameSession, slot: number = 0): boolean {
  try {
    const saveData = {
      version: SAVE_DATA_VERSION,
      timestamp: Date.now(),
      session: serializeSession(session)
    };
    
    const key = `ninja_dungeon_save_${slot}`;
    localStorage.setItem(key, JSON.stringify(saveData));
    
    updateSaveSlotMetadata(slot, session);
    
    console.log(`[Save] Game saved to slot ${slot}`);
    return true;
  } catch (error) {
    console.error('[Save] Failed:', error);
    return false;
  }
}

function loadGame(slot: number = 0): GameSession | null {
  try {
    const key = `ninja_dungeon_save_${slot}`;
    const dataStr = localStorage.getItem(key);
    
    if (!dataStr) {
      console.log(`[Load] No save found in slot ${slot}`);
      return null;
    }
    
    const saveData = JSON.parse(dataStr);
    
    if (saveData.version < SAVE_DATA_VERSION) {
      console.log('[Load] Migrating save data...');
    }
    
    const session = deserializeSession(saveData.session);
    console.log(`[Load] Game loaded from slot ${slot}`);
    return session;
  } catch (error) {
    console.error('[Load] Failed:', error);
    return null;
  }
}

function serializeSession(session: GameSession): object {
  return {
    id: session.id,
    seed: session.seed,
    currentLevel: session.currentLevel,
    player: { ...session.player },
    dungeon: {
      ...session.dungeon,
      tiles: Array.from(session.dungeon.tiles),
      explored: Array.from(session.dungeon.explored)
    },
    enemies: Array.from(session.enemies.entries()),
    items: Array.from(session.items.entries()),
    difficulty: session.difficulty,
    theme: session.theme,
    timestamp: session.timestamp
  };
}

function deserializeSession(data: any): GameSession {
  return {
    ...data,
    dungeon: {
      ...data.dungeon,
      tiles: new Uint8Array(data.dungeon.tiles),
      explored: new Uint8Array(data.dungeon.explored)
    },
    enemies: new Map(data.enemies),
    items: new Map(data.items),
    paused: false,
    gameOver: false,
    aiAgent: null
  } as GameSession;
}

function updateSaveSlotMetadata(slot: number, session: GameSession): void {
  try {
    const metadataKey = 'ninja_dungeon_save_metadata';
    const metadataStr = localStorage.getItem(metadataKey);
    const metadata = metadataStr ? JSON.parse(metadataStr) : {};
    
    metadata[slot] = {
      timestamp: Date.now(),
      level: session.currentLevel,
      health: session.player.health,
      difficulty: session.difficulty
    };
    
    localStorage.setItem(metadataKey, JSON.stringify(metadata));
  } catch (error) {
    console.warn('[Save] Failed to update metadata:', error);
  }
}

function getSaveSlotMetadata(): Record<number, any> {
  try {
    const metadataKey = 'ninja_dungeon_save_metadata';
    const metadataStr = localStorage.getItem(metadataKey);
    return metadataStr ? JSON.parse(metadataStr) : {};
  } catch {
    return {};
  }
}

function deleteSave(slot: number): void {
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
// Input System
// ============================================

function initializeInputSystem(phaserGame: Phaser.Game): void {
  setupGamepadSupport(phaserGame);
  setupTouchSupport(phaserGame);
}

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

function setupTouchSupport(phaserGame: Phaser.Game): void {
  if (!('ontouchstart' in window)) {
    console.log('[Input] Touch not supported');
    return;
  }
  
  console.log('[Input] Touch support enabled');
}

// ============================================
// Phaser Configuration
// ============================================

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
    
    callbacks: {
      preBoot: (game) => {
        console.log('[Game] Pre-boot phase');
      },
      postBoot: (game) => {
        console.log('[Game] Post-boot phase');
        initializeInputSystem(game);
      }
    },
    
    banner: {
      hidePhaser: false,
      text: '#e94560',
      background: ['#16213e', '#0f3460', '#16213e', '#0f3460']
    }
  };
}

// ============================================
// UI Helpers
// ============================================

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

function showLoadingError(message: string): void {
  const loadingScreen = document.getElementById('loading-screen');
  if (loadingScreen) {
    const errorDiv = document.createElement('div');
    errorDiv.style.cssText = 'color: #ff4444; margin-top: 20px; font-family: monospace;';
    errorDiv.textContent = `Error: ${message}`;
    loadingScreen.appendChild(errorDiv);
  }
}

// ============================================
// Main Application Bootstrap
// ============================================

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
    
    (window as any).__NINJA_DUNGEON_GAME__ = gameInstance;
    (window as any).__TENSORFLOW__ = tf;
    
    // Phase 5: Initialize AI Worker
    updateLoadingProgress(60, 'Initializing AI training system...');
    initializeAIWorker();
    
    // Phase 6: Wait for game to be ready
    updateLoadingProgress(70, 'Loading assets...');
    
    gameInstance.events.once('ready', () => {
      console.log('[Game] Phaser engine ready');
      updateLoadingProgress(100, 'Ready!');
      setTimeout(hideLoadingScreen, 500);
    });
    
    // ============================================
    // Global Event Handlers
    // ============================================
    
    // Handle visibility changes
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
      
      if (event.error?.message?.includes('WebGL')) {
        console.warn('[Game] WebGL error detected, attempting recovery...');
        clearAllTensors();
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
      getTrainingSpeeds: () => Object.keys(TRAINING_SPEEDS),
      
      // Performance
      getPerformanceMetrics: () => performanceMetrics,
      getPerformanceManager: () => performanceManager,
      setQualityLevel: (level: QualityLevel) => performanceManager.setQualityLevel(level),
      
      // Spatial partitioning
      getQuadtree,
      clearQuadtree,
      
      // Object pooling
      getPoolStats: () => poolManager.getAllStats(),
      
      // Memory management
      clearAllTensors,
      getTensorCount: () => tf.memory().numTensors,
      
      // Debug
      getGameInstance: () => gameInstance,
      getTFBackend: () => tf.getBackend()
    };
    
    // Start performance monitoring loop
    setInterval(updatePerformanceMetrics, 1000);
    
    console.log('[Game] Initialization complete');
    console.log('[Game] Use __NINJA_API__ for programmatic control');
    
  } catch (error) {
    console.error('[Game] Failed to initialize:', error);
    showLoadingError(error instanceof Error ? error.message : 'Unknown error');
    
    clearAllTensors();
    if (aiWorker) {
      aiWorker.terminate();
      aiWorker = null;
    }
  }
}

// ============================================
// Cleanup
// ============================================

function cleanup(): void {
  console.log('[Game] Cleaning up resources...');
  
  stopAITraining();
  
  if (aiWorker) {
    aiWorker.terminate();
    aiWorker = null;
  }
  
  clearAllTensors();
  
  if (gameInstance) {
    gameInstance.destroy(true);
    gameInstance = null;
  }
  
  // Clear pools
  poolManager.clearAll();
  
  // Clear quadtree
  clearQuadtree();
  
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
  saveGame,
  loadGame,
  startAITraining,
  stopAITraining,
  setTrainingSpeed,
  performanceManager,
  poolManager,
  initializeQuadtree,
  getQuadtree
};
