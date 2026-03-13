/**
 * AI System - Integrates DQN Agent with Game
 * 
 * Bridges the game and the AI agent, handling:
 * - Converting game state to AI-readable format
 * - Translating AI actions to game commands
 * - Managing training episodes
 * - Collecting rewards from game events
 * - Toggling between human/AI control
 * 
 * @module systems/AISystem
 */

import Phaser from 'phaser';
import { EventBus } from '../utils/EventBus';
import { DQNAgent, EpisodeResult, ACTION_SPACE } from '../ai/DQNAgent';
import { RewardSystem } from '../ai/RewardSystem';
import { StateEncoder, GameState } from '../ai/StateEncoder';
import { ModelPersistence } from '../ai/ModelPersistence';
import {
  AIConfig,
  DEFAULT_AI_CONFIG,
  AIAction,
  AIMetrics,
  GameEvents,
} from '../config/ai.config';

// ============ Types ============

export interface AIControlledEntity {
  id: string;
  x: number;
  y: number;
  velocityX: number;
  velocityY: number;
  health: number;
  maxHealth: number;
  isGrounded: boolean;
  isWallSliding: boolean;
  isAttacking: boolean;
  facingDirection: -1 | 1;
  currentCombo: number;
  shurikenCooldown: number;
  dodgeCooldown: number;
  
  // Action methods
  moveLeft(): void;
  moveRight(): void;
  stopMoving(): void;
  jump(): void;
  attack(type?: string): void;
  special(): void;
  useItem(): void;
}

export interface AIEnemy {
  id: string;
  x: number;
  y: number;
  health: number;
  maxHealth: number;
  isAlive: boolean;
}

export interface AIItem {
  id: string;
  x: number;
  y: number;
  type: string;
}

export interface AISystemConfig {
  // Control mode
  enabled: boolean;
  trainingMode: boolean;
  trainingSpeed: number; // 1x, 2x, 5x, 10x
  
  // AI configuration
  aiConfig: Partial<AIConfig>;
  
  // Visualization
  showDecisionProcess: boolean;
  showQValues: boolean;
  showSensorRays: boolean;
  
  // Performance
  decisionInterval: number; // ms between AI decisions
  batchInference: boolean;
  
  // Debug
  logActions: boolean;
  logRewards: boolean;
  recordEpisodes: boolean;
}

/**
 * Default AI System configuration
 */
const DEFAULT_SYSTEM_CONFIG: AISystemConfig = {
  enabled: false,
  trainingMode: false,
  trainingSpeed: 1,
  aiConfig: DEFAULT_AI_CONFIG,
  showDecisionProcess: false,
  showQValues: false,
  showSensorRays: false,
  decisionInterval: 16, // ~60 FPS
  batchInference: false,
  logActions: false,
  logRewards: false,
  recordEpisodes: false,
};

// ============ Main Class ============

export class AISystem {
  private scene: Phaser.Scene;
  private config: AISystemConfig;
  
  // AI components
  private agent: DQNAgent;
  private rewardSystem: RewardSystem;
  private stateEncoder: StateEncoder;
  private persistence: ModelPersistence;
  
  // Game references
  private player: AIControlledEntity | null = null;
  private enemies: Map<string, AIEnemy> = new Map();
  private items: Map<string, AIItem> = new Map();
  
  // State tracking
  private previousState: GameState | null = null;
  private previousGameEvents: GameEvents = {};
  private currentAction: AIAction | null = null;
  private actionStartTime: number = 0;
  
  // Episode tracking
  private episodeActive: boolean = false;
  private episodeSteps: number = 0;
  private episodeReward: number = 0;
  private episodeKills: number = 0;
  private episodeRooms: number = 0;
  private episodeStartTime: number = 0;
  
  // Performance tracking
  private lastDecisionTime: number = 0;
  private decisionTimes: number[] = [];
  private frameCount: number = 0;
  
  // Visualization
  private decisionGraphics: Phaser.GameObjects.Graphics | null = null;
  private qValueTexts: Phaser.GameObjects.Text[] = [];
  private sensorLines: Phaser.GameObjects.Graphics | null = null;
  
  // Callbacks
  private onEpisodeEnd?: (result: EpisodeResult) => void;
  private onMetricsUpdate?: (metrics: AIMetrics) => void;
  private onActionTaken?: (action: AIAction, qValues: number[]) => void;
  
  constructor(scene: Phaser.Scene, config: Partial<AISystemConfig> = {}) {
    this.scene = scene;
    this.config = { ...DEFAULT_SYSTEM_CONFIG, ...config };
    
    // Initialize AI components
    this.agent = new DQNAgent(this.config.aiConfig);
    this.rewardSystem = new RewardSystem();
    this.stateEncoder = new StateEncoder({
      sensorRays: this.config.aiConfig.sensorRays || 8,
      sensorRange: this.config.aiConfig.sensorRange || 200,
      healthLevels: this.config.aiConfig.healthLevels || 5,
    });
    this.persistence = new ModelPersistence();
    
    // Setup event listeners
    this.setupEventListeners();
    
    // Create visualization if enabled
    if (this.config.showDecisionProcess || this.config.showQValues || this.config.showSensorRays) {
      this.setupVisualization();
    }
    
    console.log('[AISystem] Initialized with config:', this.config);
  }
  
  /**
   * Setup event listeners for game events
   */
  private setupEventListeners(): void {
    // Player events
    EventBus.on('player:death', (data) => {
      this.handlePlayerDeath(data);
    });
    
    EventBus.on('player:damage', (data) => {
      this.handlePlayerDamage(data);
    });
    
    // Enemy events
    EventBus.on('enemy:death', (data) => {
      this.handleEnemyDeath(data);
    });
    
    // Item events
    EventBus.on('item:collected', (data) => {
      this.handleItemCollected(data);
    });
    
    // Room events
    EventBus.on('room:cleared', (data) => {
      this.handleRoomCleared(data);
    });
    
    // Floor events
    EventBus.on('floor:complete', (data) => {
      this.handleFloorComplete(data);
    });
    
    // AI control events
    EventBus.on('ai:toggle', (enabled: boolean) => {
      this.setEnabled(enabled);
    });
    
    EventBus.on('ai:train', (train: boolean) => {
      this.setTrainingMode(train);
    });
    
    EventBus.on('ai:save', () => {
      this.saveModel();
    });
    
    EventBus.on('ai:load', () => {
      this.loadModel();
    });
    
    EventBus.on('ai:reset', () => {
      this.reset();
    });
  }
  
  /**
   * Setup visualization graphics
   */
  private setupVisualization(): void {
    this.decisionGraphics = this.scene.add.graphics();
    this.decisionGraphics.setDepth(1000);
    
    this.sensorLines = this.scene.add.graphics();
    this.sensorLines.setDepth(999);
  }
  
  /**
   * Register player entity for AI control
   */
  registerPlayer(player: AIControlledEntity): void {
    this.player = player;
    console.log('[AISystem] Player registered:', player.id);
  }
  
  /**
   * Register enemy entity
   */
  registerEnemy(enemy: AIEnemy): void {
    this.enemies.set(enemy.id, enemy);
  }
  
  /**
   * Unregister enemy entity
   */
  unregisterEnemy(enemyId: string): void {
    this.enemies.delete(enemyId);
  }
  
  /**
   * Register item entity
   */
  registerItem(item: AIItem): void {
    this.items.set(item.id, item);
  }
  
  /**
   * Unregister item entity
   */
  unregisterItem(itemId: string): void {
    this.items.delete(itemId);
  }
  
  /**
   * Update AI system (call in scene update)
   */
  update(time: number, delta: number): void {
    if (!this.config.enabled || !this.player) {
      return;
    }
    
    this.frameCount++;
    
    // Check if it's time for a new decision
    const timeSinceLastDecision = time - this.lastDecisionTime;
    if (timeSinceLastDecision < this.config.decisionInterval) {
      return;
    }
    
    this.lastDecisionTime = time;
    
    // Get current game state
    const currentState = this.captureGameState();
    
    // Start episode if not active
    if (!this.episodeActive) {
      this.startEpisode();
    }
    
    // Make decision
    const decisionStart = performance.now();
    const actionIndex = this.agent.selectAction(currentState);
    const action = this.agent.getAction(actionIndex);
    this.decisionTimes.push(performance.now() - decisionStart);
    
    // Keep only recent decision times
    if (this.decisionTimes.length > 100) {
      this.decisionTimes.shift();
    }
    
    // Store previous state for learning
    if (this.previousState) {
      // Calculate reward
      const { reward, breakdown } = this.rewardSystem.calculateReward(
        this.previousState,
        currentState,
        this.previousGameEvents,
        actionIndex
      );
      
      // Store experience
      if (this.config.trainingMode) {
        this.agent.remember(
          this.previousState,
          actionIndex,
          reward,
          currentState,
          false
        );
        
        // Log reward if enabled
        if (this.config.logRewards) {
          console.log('[AISystem] Reward:', reward.toFixed(2));
          console.log(RewardSystem.formatBreakdown(breakdown));
        }
      }
      
      // Update episode tracking
      this.episodeReward += reward;
      this.episodeSteps++;
    }
    
    // Execute action
    this.executeAction(action);
    
    // Update state tracking
    this.previousState = currentState;
    this.previousGameEvents = {};
    this.currentAction = action;
    this.actionStartTime = time;
    
    // Update visualization
    if (this.config.showDecisionProcess) {
      this.updateVisualization(currentState, action);
    }
    
    // Trigger callback
    this.onActionTaken?.(action, this.agent.getMetrics().qValueMax ? [this.agent.getMetrics().qValueMax] : []);
    
    // Log action if enabled
    if (this.config.logActions) {
      console.log('[AISystem] Action:', Object.keys(ACTION_SPACE).find(
        key => ACTION_SPACE[parseInt(key)] === action
      ), action);
    }
  }
  
  /**
   * Capture current game state for AI
   */
  private captureGameState(): GameState {
    if (!this.player) {
      throw new Error('[AISystem] No player registered');
    }
    
    // Find nearest enemy
    let nearestEnemy: AIEnemy | null = null;
    let nearestEnemyDist = Infinity;
    
    for (const enemy of this.enemies.values()) {
      if (!enemy.isAlive) continue;
      
      const dist = Math.sqrt(
        Math.pow(enemy.x - this.player.x, 2) +
        Math.pow(enemy.y - this.player.y, 2)
      );
      
      if (dist < nearestEnemyDist) {
        nearestEnemyDist = dist;
        nearestEnemy = enemy;
      }
    }
    
    // Find nearest item
    let nearestItem: AIItem | null = null;
    let nearestItemDist = Infinity;
    
    for (const item of this.items.values()) {
      const dist = Math.sqrt(
        Math.pow(item.x - this.player.x, 2) +
        Math.pow(item.y - this.player.y, 2)
      );
      
      if (dist < nearestItemDist) {
        nearestItemDist = dist;
        nearestItem = item;
      }
    }
    
    return {
      playerX: this.player.x,
      playerY: this.player.y,
      playerVelX: this.player.velocityX,
      playerVelY: this.player.velocityY,
      playerHealth: this.player.health,
      playerMaxHealth: this.player.maxHealth,
      isGrounded: this.player.isGrounded,
      isWallSliding: this.player.isWallSliding,
      isAttacking: this.player.isAttacking,
      facingDirection: this.player.facingDirection,
      nearestEnemyX: nearestEnemy?.x ?? this.player.x + 200,
      nearestEnemyY: nearestEnemy?.y ?? this.player.y,
      nearestEnemyHealth: nearestEnemy?.health ?? 0,
      nearestItemX: nearestItem?.x ?? this.player.x,
      nearestItemY: nearestItem?.y ?? this.player.y,
      roomCleared: this.enemies.size === 0,
      currentCombo: this.player.currentCombo,
      shurikenCooldown: this.player.shurikenCooldown,
      dodgeCooldown: this.player.dodgeCooldown,
    };
  }
  
  /**
   * Execute AI action on player
   */
  private executeAction(action: AIAction): void {
    if (!this.player) return;
    
    // Movement
    if (action.moveX < 0) {
      this.player.moveLeft();
    } else if (action.moveX > 0) {
      this.player.moveRight();
    } else {
      this.player.stopMoving();
    }
    
    // Jump
    if (action.jump) {
      this.player.jump();
    }
    
    // Attack
    if (action.attack) {
      this.player.attack();
    }
    
    // Special
    if (action.special) {
      this.player.special();
    }
  }
  
  /**
   * Start a new training episode
   */
  startEpisode(): void {
    this.episodeActive = true;
    this.episodeSteps = 0;
    this.episodeReward = 0;
    this.episodeKills = 0;
    this.episodeRooms = 0;
    this.episodeStartTime = Date.now();
    
    this.agent.startEpisode();
    this.rewardSystem.reset();
    this.previousState = null;
    this.previousGameEvents = {};
    
    console.log('[AISystem] Episode started');
  }
  
  /**
   * End the current episode
   */
  endEpisode(survived: boolean, score: number): void {
    if (!this.episodeActive) return;
    
    this.episodeActive = false;
    
    // End episode in agent
    this.agent.endEpisode(survived, score);
    
    // Get episode result
    const result: EpisodeResult = {
      episode: this.agent.getEpisode(),
      totalReward: this.episodeReward,
      steps: this.episodeSteps,
      roomsCleared: this.episodeRooms,
      enemiesKilled: this.episodeKills,
      score,
      survived,
    };
    
    console.log('[AISystem] Episode ended:', result);
    
    // Trigger callback
    this.onEpisodeEnd?.(result);
    
    // Auto-save if training
    if (this.config.trainingMode && this.agent.getEpisode() % 10 === 0) {
      this.saveModel();
    }
  }
  
  // ============ Event Handlers ============
  
  private handlePlayerDeath(data: any): void {
    this.previousGameEvents.playerDied = true;
    
    if (this.config.trainingMode) {
      this.endEpisode(false, 0);
    }
  }
  
  private handlePlayerDamage(data: { damage: number }): void {
    this.previousGameEvents.damageTaken = (this.previousGameEvents.damageTaken || 0) + data.damage;
  }
  
  private handleEnemyDeath(data: { enemyId: string; killerId: string }): void {
    this.previousGameEvents.enemyKilled = true;
    this.episodeKills++;
    
    // Unregister enemy
    this.unregisterEnemy(data.enemyId);
  }
  
  private handleItemCollected(data: { itemId: string; itemType: string }): void {
    this.previousGameEvents.itemCollected = true;
    
    // Unregister item
    this.unregisterItem(data.itemId);
  }
  
  private handleRoomCleared(data: any): void {
    this.previousGameEvents.levelCompleted = true;
    this.episodeRooms++;
  }
  
  private handleFloorComplete(data: any): void {
    this.previousGameEvents.levelCompleted = true;
    
    if (this.config.trainingMode) {
      // End episode on floor completion
      this.endEpisode(true, this.episodeReward);
    }
  }
  
  // ============ Public API ============
  
  /**
   * Enable or disable AI control
   */
  setEnabled(enabled: boolean): void {
    this.config.enabled = enabled;
    
    if (enabled) {
      console.log('[AISystem] AI control enabled');
      EventBus.emit('ai:enabled', true);
    } else {
      console.log('[AISystem] AI control disabled');
      EventBus.emit('ai:enabled', false);
      
      // Stop player movement when disabling
      if (this.player) {
        this.player.stopMoving();
      }
    }
  }
  
  /**
   * Check if AI is enabled
   */
  isEnabled(): boolean {
    return this.config.enabled;
  }
  
  /**
   * Set training mode
   */
  setTrainingMode(training: boolean): void {
    this.config.trainingMode = training;
    console.log('[AISystem] Training mode:', training);
  }
  
  /**
   * Check if in training mode
   */
  isTraining(): boolean {
    return this.config.trainingMode;
  }
  
  /**
   * Set training speed multiplier
   */
  setTrainingSpeed(speed: number): void {
    this.config.trainingSpeed = Math.max(1, Math.min(10, speed));
    console.log('[AISystem] Training speed:', this.config.trainingSpeed);
  }
  
  /**
   * Get training speed
   */
  getTrainingSpeed(): number {
    return this.config.trainingSpeed;
  }
  
  /**
   * Save AI model
   */
  async saveModel(): Promise<boolean> {
    return this.agent.saveModel();
  }
  
  /**
   * Load AI model
   */
  async loadModel(): Promise<boolean> {
    return this.agent.loadModel();
  }
  
  /**
   * Get AI metrics
   */
  getMetrics(): AIMetrics {
    return this.agent.getMetrics();
  }
  
  /**
   * Get episode history
   */
  getEpisodeHistory(): EpisodeResult[] {
    return this.agent.getEpisodeHistory();
  }
  
  /**
   * Reset AI agent
   */
  reset(): void {
    this.agent.reset();
    this.rewardSystem.reset();
    this.episodeActive = false;
    this.episodeSteps = 0;
    this.episodeReward = 0;
    this.episodeKills = 0;
    this.episodeRooms = 0;
    this.previousState = null;
    this.previousGameEvents = {};
    
    console.log('[AISystem] Reset');
  }
  
  /**
   * Get average decision time
   */
  getAverageDecisionTime(): number {
    if (this.decisionTimes.length === 0) return 0;
    return this.decisionTimes.reduce((a, b) => a + b, 0) / this.decisionTimes.length;
  }
  
  /**
   * Get current episode info
   */
  getCurrentEpisodeInfo(): {
    active: boolean;
    steps: number;
    reward: number;
    kills: number;
    rooms: number;
  } {
    return {
      active: this.episodeActive,
      steps: this.episodeSteps,
      reward: this.episodeReward,
      kills: this.episodeKills,
      rooms: this.episodeRooms,
    };
  }
  
  /**
   * Set visualization options
   */
  setVisualization(options: {
    showDecisionProcess?: boolean;
    showQValues?: boolean;
    showSensorRays?: boolean;
  }): void {
    if (options.showDecisionProcess !== undefined) {
      this.config.showDecisionProcess = options.showDecisionProcess;
    }
    if (options.showQValues !== undefined) {
      this.config.showQValues = options.showQValues;
    }
    if (options.showSensorRays !== undefined) {
      this.config.showSensorRays = options.showSensorRays;
    }
    
    // Setup or teardown visualization
    if (this.config.showDecisionProcess || this.config.showQValues || this.config.showSensorRays) {
      if (!this.decisionGraphics) {
        this.setupVisualization();
      }
    } else {
      if (this.decisionGraphics) {
        this.decisionGraphics.destroy();
        this.decisionGraphics = null;
      }
      if (this.sensorLines) {
        this.sensorLines.destroy();
        this.sensorLines = null;
      }
    }
  }
  
  /**
   * Update visualization
   */
  private updateVisualization(state: GameState, action: AIAction): void {
    if (!this.decisionGraphics || !this.player) return;
    
    // Clear previous graphics
    this.decisionGraphics.clear();
    
    // Draw decision indicator
    const x = this.player.x;
    const y = this.player.y - 50;
    
    // Action indicator
    this.decisionGraphics.fillStyle(0x00ff00, 0.8);
    this.decisionGraphics.fillCircle(x, y, 10);
    
    // Action text
    const actionName = this.getActionName(action);
    this.decisionGraphics.fillStyle(0xffffff, 1);
    
    // Draw sensor rays if enabled
    if (this.config.showSensorRays && this.sensorLines) {
      this.sensorLines.clear();
      this.sensorLines.lineStyle(1, 0x00ffff, 0.3);
      
      const numRays = 8;
      for (let i = 0; i < numRays; i++) {
        const angle = (i / numRays) * Math.PI * 2;
        const endX = x + Math.cos(angle) * 100;
        const endY = y + Math.sin(angle) * 100;
        
        this.sensorLines.moveTo(x, y);
        this.sensorLines.lineTo(endX, endY);
      }
    }
  }
  
  /**
   * Get human-readable action name
   */
  private getActionName(action: AIAction): string {
    const parts: string[] = [];
    
    if (action.moveX < 0) parts.push('Left');
    if (action.moveX > 0) parts.push('Right');
    if (action.jump) parts.push('Jump');
    if (action.attack) parts.push('Attack');
    if (action.special) parts.push('Special');
    
    return parts.length > 0 ? parts.join('+') : 'Idle';
  }
  
  /**
   * Set callbacks
   */
  setOnEpisodeEnd(callback: (result: EpisodeResult) => void): void {
    this.onEpisodeEnd = callback;
  }
  
  setOnMetricsUpdate(callback: (metrics: AIMetrics) => void): void {
    this.onMetricsUpdate = callback;
    this.agent.setOnMetricsUpdate(callback);
  }
  
  setOnActionTaken(callback: (action: AIAction, qValues: number[]) => void): void {
    this.onActionTaken = callback;
  }
  
  /**
   * Update configuration
   */
  updateConfig(config: Partial<AISystemConfig>): void {
    this.config = { ...this.config, ...config };
  }
  
  /**
   * Get configuration
   */
  getConfig(): AISystemConfig {
    return { ...this.config };
  }
  
  /**
   * Dispose of the system
   */
  dispose(): void {
    // Remove event listeners
    EventBus.off('player:death');
    EventBus.off('player:damage');
    EventBus.off('enemy:death');
    EventBus.off('item:collected');
    EventBus.off('room:cleared');
    EventBus.off('floor:complete');
    EventBus.off('ai:toggle');
    EventBus.off('ai:train');
    EventBus.off('ai:save');
    EventBus.off('ai:load');
    EventBus.off('ai:reset');
    
    // Dispose visualization
    if (this.decisionGraphics) {
      this.decisionGraphics.destroy();
    }
    if (this.sensorLines) {
      this.sensorLines.destroy();
    }
    
    // Dispose AI components
    this.agent.dispose();
    
    // Clear references
    this.player = null;
    this.enemies.clear();
    this.items.clear();
    
    console.log('[AISystem] Disposed');
  }
}

export default AISystem;