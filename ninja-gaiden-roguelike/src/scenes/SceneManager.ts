/**
 * SceneManager - Centralized scene transition management
 * 
 * Handles:
 * - Scene transitions with fade effects
 * - Scene data passing
 * - Scene lifecycle management
 * - Transition queueing
 * 
 * @module scenes/SceneManager
 */

import Phaser from 'phaser';
import { EventBus } from '../utils/EventBus';
import { SCENES } from '../config/constants';

/**
 * Transition effect types
 */
export type TransitionEffect = 'fade' | 'slide' | 'zoom' | 'none';

/**
 * Scene transition data
 */
interface TransitionData {
  from: string;
  to: string;
  effect: TransitionEffect;
  duration: number;
  data?: any;
}

/**
 * SceneManager class
 */
export class SceneManager {
  private game: Phaser.Game;
  private transitionQueue: TransitionData[] = [];
  private isTransitioning: boolean = false;
  private currentScene: string = '';
  
  // Transition effects
  private fadeOverlay: Phaser.GameObjects.Rectangle | null = null;
  
  constructor(game: Phaser.Game) {
    this.game = game;
    this.setupEventListeners();
  }

  /**
   * Set up event listeners
   */
  private setupEventListeners(): void {
    EventBus.on('scene:transition', (data: TransitionData) => {
      this.transition(data.to, data.data, data.effect, data.duration);
    });
    
    EventBus.on('scene:back', () => {
      this.goBack();
    });
  }

  /**
   * Transition to a scene
   */
  transition(
    sceneKey: string,
    data?: any,
    effect: TransitionEffect = 'fade',
    duration: number = 300
  ): void {
    if (this.isTransitioning) {
      // Queue transition if already transitioning
      this.transitionQueue.push({
        from: this.currentScene,
        to: sceneKey,
        effect,
        duration,
        data,
      });
      return;
    }
    
    this.isTransitioning = true;
    this.currentScene = sceneKey;
    
    const activeScene = this.game.scene.getScenes(true)[0];
    if (!activeScene) {
      this.startScene(sceneKey, data);
      return;
    }
    
    switch (effect) {
      case 'fade':
        this.fadeTransition(activeScene, sceneKey, data, duration);
        break;
      case 'slide':
        this.slideTransition(activeScene, sceneKey, data, duration);
        break;
      case 'zoom':
        this.zoomTransition(activeScene, sceneKey, data, duration);
        break;
      case 'none':
        this.startScene(sceneKey, data);
        break;
    }
  }

  /**
   * Fade transition
   */
  private fadeTransition(
    fromScene: Phaser.Scene,
    toSceneKey: string,
    data: any,
    duration: number
  ): void {
    const camera = fromScene.cameras.main;
    
    camera.fadeOut(duration, 0, 0, 0, (camera: Phaser.Cameras.Scene2D.Camera, progress: number) => {
      if (progress === 1) {
        this.startScene(toSceneKey, data);
      }
    });
  }

  /**
   * Slide transition
   */
  private slideTransition(
    fromScene: Phaser.Scene,
    toSceneKey: string,
    data: any,
    duration: number
  ): void {
    const camera = fromScene.cameras.main;
    const width = camera.width;
    
    // Slide out current scene
    fromScene.tweens.add({
      targets: camera,
      scrollX: -width,
      duration: duration / 2,
      ease: 'Power2',
      onComplete: () => {
        this.startScene(toSceneKey, data);
      },
    });
  }

  /**
   * Zoom transition
   */
  private zoomTransition(
    fromScene: Phaser.Scene,
    toSceneKey: string,
    data: any,
    duration: number
  ): void {
    const camera = fromScene.cameras.main;
    
    fromScene.tweens.add({
      targets: camera,
      zoom: 0,
      duration: duration / 2,
      ease: 'Power2',
      onComplete: () => {
        this.startScene(toSceneKey, data);
      },
    });
  }

  /**
   * Start a scene
   */
  private startScene(sceneKey: string, data?: any): void {
    // Get current scene to stop
    const activeScenes = this.game.scene.getScenes(true);
    
    // Stop all active scenes
    activeScenes.forEach(scene => {
      if (scene.scene.key !== sceneKey) {
        this.game.scene.stop(scene.scene.key);
      }
    });
    
    // Start new scene
    if (this.game.scene.isActive(sceneKey)) {
      this.game.scene.stop(sceneKey);
    }
    
    this.game.scene.start(sceneKey, data);
    
    // Fade in new scene
    const newScene = this.game.scene.getScene(sceneKey);
    if (newScene) {
      newScene.cameras.main.fadeIn(300, 0, 0, 0);
    }
    
    this.isTransitioning = false;
    this.processQueue();
    
    EventBus.emit('scene:changed', { scene: sceneKey, data });
  }

  /**
   * Process queued transitions
   */
  private processQueue(): void {
    if (this.transitionQueue.length > 0 && !this.isTransitioning) {
      const next = this.transitionQueue.shift()!;
      this.transition(next.to, next.data, next.effect, next.duration);
    }
  }

  /**
   * Go back to previous scene
   */
  goBack(): void {
    // Simple implementation - go to menu
    this.transition(SCENES.MENU);
  }

  /**
   * Get current scene key
   */
  getCurrentScene(): string {
    return this.currentScene;
  }

  /**
   * Check if currently transitioning
   */
  isInTransition(): boolean {
    return this.isTransitioning;
  }

  /**
   * Clear transition queue
   */
  clearQueue(): void {
    this.transitionQueue = [];
  }
}

/**
 * Singleton instance (initialized with game)
 */
let sceneManager: SceneManager | null = null;

/**
 * Initialize scene manager with game instance
 */
export function initSceneManager(game: Phaser.Game): SceneManager {
  sceneManager = new SceneManager(game);
  return sceneManager;
}

/**
 * Get scene manager instance
 */
export function getSceneManager(): SceneManager | null {
  return sceneManager;
}
