/**
 * GameApp - Main application controller
 * 
 * This class serves as the central orchestrator for the game, managing:
 * - Phaser game instance
 * - Scene management
 * - System initialization
 * - Game state
 * - AI integration
 * 
 * @module GameApp
 */

import Phaser from 'phaser';
import { GAME_CONFIG, DEFAULT_CONFIG } from './config/game.config';
import { SCENES, EVENTS } from './config/constants';
import { EventBus } from './utils/EventBus';
import { audioManager } from './audio/AudioManager';
import { SettingsService } from './systems/SettingsService';
import { SaveSystem } from './systems/SaveSystem';
import { initSceneManager, getSceneManager } from './scenes/SceneManager';

// Import scenes
import { BootScene } from './scenes/BootScene';
import { PreloadScene } from './scenes/PreloadScene';
import { MenuScene } from './scenes/MenuScene';
import { GameScene } from './scenes/GameScene';
import { UIScene } from './scenes/UIScene';
import { GameOverScene } from './scenes/GameOverScene';
import { AIDashboardScene } from './scenes/AIDashboardScene';
import { SettingsScene } from './scenes/SettingsScene';

/**
 * Game state enum
 */
export enum GameState {
  BOOTING = 'booting',
  LOADING = 'loading',
  MENU = 'menu',
  PLAYING = 'playing',
  PAUSED = 'paused',
  GAME_OVER = 'game_over',
  AI_TRAINING = 'ai_training',
}

/**
 * GameApp class
 */
export class GameApp {
  /** Phaser game instance */
  private game!: Phaser.Game;
  
  /** Current game state */
  private state: GameState = GameState.BOOTING;
  
  /** Scene manager */
  private sceneManager!: ReturnType<typeof initSceneManager>;
  
  /** AI toggle state */
  private aiEnabled: boolean = false;
  
  /** Training speed multiplier */
  private trainingSpeed: number = 1;
  
  /** Performance metrics */
  private fps: number = 60;
  private frameTime: number = 0;
  
  constructor() {
    this.init();
  }

  /**
   * Initialize the game application
   */
  private init(): void {
    console.log('🎮 Initializing Ninja Gaiden Roguelike...');
    
    // Initialize settings service first
    SettingsService.init();
    
    // Create Phaser game instance
    this.createGame();
    
    // Initialize scene manager
    this.sceneManager = initSceneManager(this.game);
    
    // Set up event listeners
    this.setupEventListeners();
    
    // Initialize audio manager with first scene
    this.game.events.on('ready', () => {
      const bootScene = this.game.scene.getScene(SCENES.BOOT);
      if (bootScene) {
        audioManager.init(bootScene);
      }
    });
    
    console.log('✅ Game initialized successfully');
  }

  /**
   * Create Phaser game instance
   */
  private createGame(): void {
    const config: Phaser.Types.Core.GameConfig = {
      ...GAME_CONFIG,
      scene: [
        BootScene,
        PreloadScene,
        MenuScene,
        GameScene,
        UIScene,
        GameOverScene,
        AIDashboardScene,
        SettingsScene,
      ],
      callbacks: {
        preBoot: () => this.onPreBoot(),
        postBoot: () => this.onPostBoot(),
      },
    };
    
    this.game = new Phaser.Game(config);
    
    // Expose for debugging in development
    if (import.meta.env.DEV) {
      (window as any).game = this.game;
      (window as any).gameApp = this;
    }
  }

  /**
   * Pre-boot callback
   */
  private onPreBoot(): void {
    console.log('🔄 Pre-boot phase');
    this.state = GameState.BOOTING;
  }

  /**
   * Post-boot callback
   */
  private onPostBoot(): void {
    console.log('✅ Post-boot phase');
    this.state = GameState.LOADING;
    
    // Set up performance monitoring
    this.setupPerformanceMonitoring();
  }

  /**
   * Set up event listeners
   */
  private setupEventListeners(): void {
    // Game state events
    EventBus.on(EVENTS.GAME_START, () => {
      this.state = GameState.PLAYING;
    });
    
    EventBus.on(EVENTS.GAME_PAUSE, () => {
      this.state = GameState.PAUSED;
    });
    
    EventBus.on(EVENTS.GAME_RESUME, () => {
      this.state = GameState.PLAYING;
    });
    
    EventBus.on(EVENTS.GAME_OVER, () => {
      this.state = GameState.GAME_OVER;
    });
    
    // AI events
    EventBus.on(EVENTS.AI_TOGGLE, (enabled: boolean) => {
      this.aiEnabled = enabled;
      console.log(`AI mode ${enabled ? 'enabled' : 'disabled'}`);
    });
    
    // Scene events
    EventBus.on('scene:changed', (data: { scene: string }) => {
      this.onSceneChanged(data.scene);
    });
    
    // Settings events
    EventBus.on('settings:updated', () => {
      // Apply any game-wide settings changes
    });
  }

  /**
   * Handle scene changes
   */
  private onSceneChanged(sceneKey: string): void {
    switch (sceneKey) {
      case SCENES.MENU:
        this.state = GameState.MENU;
        break;
      case SCENES.GAME:
        this.state = GameState.PLAYING;
        break;
      case SCENES.AI_DASHBOARD:
        this.state = GameState.AI_TRAINING;
        break;
      case SCENES.GAME_OVER:
        this.state = GameState.GAME_OVER;
        break;
    }
  }

  /**
   * Set up performance monitoring
   */
  private setupPerformanceMonitoring(): void {
    // Monitor FPS
    setInterval(() => {
      this.fps = Math.round(this.game.loop.actualFps);
      this.frameTime = this.game.loop.delta;
      
      // Emit performance metrics
      EventBus.emit('performance:update', {
        fps: this.fps,
        frameTime: this.frameTime,
        memory: (performance as any).memory?.usedJSHeapSize || 0,
      });
    }, 1000);
  }

  /**
   * Start a new game
   */
  startGame(useAI: boolean = false): void {
    this.aiEnabled = useAI;
    
    const sceneManager = getSceneManager();
    if (sceneManager) {
      sceneManager.transition(SCENES.GAME, { aiEnabled: useAI });
    } else {
      this.game.scene.start(SCENES.GAME, { aiEnabled: useAI });
    }
    
    EventBus.emit(EVENTS.GAME_START);
  }

  /**
   * Return to main menu
   */
  returnToMenu(): void {
    const sceneManager = getSceneManager();
    if (sceneManager) {
      sceneManager.transition(SCENES.MENU);
    } else {
      this.game.scene.start(SCENES.MENU);
    }
  }

  /**
   * Show AI dashboard
   */
  showAIDashboard(): void {
    const sceneManager = getSceneManager();
    if (sceneManager) {
      sceneManager.transition(SCENES.AI_DASHBOARD);
    } else {
      this.game.scene.start(SCENES.AI_DASHBOARD);
    }
  }

  /**
   * Show settings
   */
  showSettings(): void {
    const sceneManager = getSceneManager();
    if (sceneManager) {
      sceneManager.transition(SCENES.SETTINGS);
    } else {
      this.game.scene.start(SCENES.SETTINGS);
    }
  }

  /**
   * Pause the game
   */
  pauseGame(): void {
    const gameScene = this.game.scene.getScene(SCENES.GAME);
    if (gameScene && gameScene.scene.isActive()) {
      gameScene.scene.pause();
      this.state = GameState.PAUSED;
      EventBus.emit(EVENTS.GAME_PAUSE);
    }
  }

  /**
   * Resume the game
   */
  resumeGame(): void {
    const gameScene = this.game.scene.getScene(SCENES.GAME);
    if (gameScene && gameScene.scene.isPaused()) {
      gameScene.scene.resume();
      this.state = GameState.PLAYING;
      EventBus.emit(EVENTS.GAME_RESUME);
    }
  }

  /**
   * Toggle AI mode
   */
  toggleAI(): void {
    this.aiEnabled = !this.aiEnabled;
    EventBus.emit(EVENTS.AI_TOGGLE, this.aiEnabled);
  }

  /**
   * Set training speed
   */
  setTrainingSpeed(speed: number): void {
    this.trainingSpeed = Math.max(1, Math.min(10, speed));
    
    // Apply speed to game time
    if (this.game.scene.isActive(SCENES.GAME)) {
      const gameScene = this.game.scene.getScene(SCENES.GAME) as any;
      if (gameScene.physics) {
        gameScene.physics.world.timeScale = 1 / this.trainingSpeed;
      }
    }
  }

  /**
   * Get current game state
   */
  getState(): GameState {
    return this.state;
  }

  /**
   * Check if AI is enabled
   */
  isAIEnabled(): boolean {
    return this.aiEnabled;
  }

  /**
   * Get current FPS
   */
  getFPS(): number {
    return this.fps;
  }

  /**
   * Get training speed
   */
  getTrainingSpeed(): number {
    return this.trainingSpeed;
  }

  /**
   * Save game data
   */
  async saveGame(slotId: number = 1): Promise<void> {
    const gameScene = this.game.scene.getScene(SCENES.GAME) as GameScene;
    if (gameScene && gameScene.getGameState) {
      const gameState = gameScene.getGameState();
      await SaveSystem.saveGame(slotId, gameState);
    }
  }

  /**
   * Load game data
   */
  async loadGame(slotId: number = 1): Promise<void> {
    const gameState = await SaveSystem.loadGame(slotId);
    if (gameState) {
      const sceneManager = getSceneManager();
      if (sceneManager) {
        sceneManager.transition(SCENES.GAME, gameState);
      }
    }
  }

  /**
   * Clean up resources
   */
  destroy(): void {
    audioManager.destroy();
    this.game.destroy(true);
    
    // Clean up global references
    if ((window as any).game === this.game) {
      delete (window as any).game;
    }
    if ((window as any).gameApp === this) {
      delete (window as any).gameApp;
    }
  }
}

// ============ Global Instance ============

let gameApp: GameApp | null = null;

/**
 * Initialize the game application
 */
export function initGameApp(): GameApp {
  if (!gameApp) {
    gameApp = new GameApp();
  }
  return gameApp;
}

/**
 * Get the game application instance
 */
export function getGameApp(): GameApp | null {
  return gameApp;
}

/**
 * Destroy the game application
 */
export function destroyGameApp(): void {
  if (gameApp) {
    gameApp.destroy();
    gameApp = null;
  }
}
