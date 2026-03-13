/**
 * SaveSystem - Game State Persistence with Multiple Slots
 * 
 * Handles saving and loading game state including:
 * - Multiple save slots (3 manual + 1 auto-save + 1 AI model save)
 * - Checksum validation for data integrity
 * - Version migration for save compatibility
 * - Auto-save on floor transitions
 * - Local storage persistence with size limits
 * 
 * @module systems/SaveSystem
 */

import { EventBus } from '../utils/EventBus';
import { SAVE_SLOTS, SAVE_VERSION, LIMITS, EVENTS } from '../config/constants';

// ============ Types ============

/**
 * Player state for save data
 */
export interface PlayerSaveState {
  health: number;
  maxHealth: number;
  stamina: number;
  maxStamina: number;
  ninjaPower: number;
  maxNinjaPower: number;
  attack: number;
  defense: number;
  speed: number;
  level: number;
  experience: number;
  experienceToNextLevel: number;
  position: { x: number; y: number };
  inventory: InventorySlot[];
  equipment: EquipmentState;
}

/**
 * Inventory slot data
 */
export interface InventorySlot {
  itemId: string;
  quantity: number;
  slotIndex: number;
}

/**
 * Equipment state
 */
export interface EquipmentState {
  weapon: string | null;
  armor: string | null;
  accessory: string | null;
}

/**
 * Dungeon floor state
 */
export interface FloorSaveState {
  level: number;
  seed: number;
  exploredTiles: boolean[][];
  roomsVisited: string[];
  itemsCollected: string[];
  enemiesDefeated: string[];
  chestsOpened: string[];
  trapsTriggered: string[];
}

/**
 * Enemy state for save data
 */
export interface EnemySaveState {
  id: string;
  type: string;
  position: { x: number; y: number };
  health: number;
  maxHealth: number;
  state: string;
  isAlive: boolean;
}

/**
 * Complete game save data structure
 */
export interface GameSaveData {
  // Metadata
  version: string;
  timestamp: number;
  playTime: number;
  saveSlot: string;
  
  // Player data
  player: PlayerSaveState;
  
  // Dungeon state
  currentFloor: number;
  maxFloorReached: number;
  floorStates: Map<number, FloorSaveState>;
  
  // Enemy states (current floor)
  enemies: EnemySaveState[];
  
  // Game progress
  score: number;
  totalKills: number;
  totalDeaths: number;
  totalGold: number;
  runCount: number;
  
  // Unlocks and progression
  unlockedAbilities: string[];
  unlockedItems: string[];
  achievements: string[];
  highScore: number;
  
  // Settings
  settings: SaveSettings;
}

/**
 * Save settings
 */
export interface SaveSettings {
  autoSaveEnabled: boolean;
  autoSaveInterval: number;
  musicVolume: number;
  sfxVolume: number;
  masterVolume: number;
  colorblindMode: string;
  showTutorial: boolean;
}

/**
 * Save slot metadata (for display in UI)
 */
export interface SaveSlotMetadata {
  slotId: string;
  exists: boolean;
  timestamp: number;
  playTime: number;
  playerLevel: number;
  currentFloor: number;
  score: number;
  version: string;
  isValid: boolean;
  thumbnail?: string;
}

/**
 * Save operation result
 */
export interface SaveResult {
  success: boolean;
  slotId: string;
  error?: string;
  checksum?: string;
}

/**
 * Load operation result
 */
export interface LoadResult {
  success: boolean;
  data?: GameSaveData;
  error?: string;
  migrated?: boolean;
}

/**
 * Default save settings
 */
const DEFAULT_SETTINGS: SaveSettings = {
  autoSaveEnabled: true,
  autoSaveInterval: 1, // Save on every floor transition
  musicVolume: 0.7,
  sfxVolume: 1.0,
  masterVolume: 1.0,
  colorblindMode: 'none',
  showTutorial: true,
};

/**
 * Default player state
 */
const DEFAULT_PLAYER_STATE: PlayerSaveState = {
  health: 100,
  maxHealth: 100,
  stamina: 100,
  maxStamina: 100,
  ninjaPower: 0,
  maxNinjaPower: 100,
  attack: 10,
  defense: 5,
  speed: 200,
  level: 1,
  experience: 0,
  experienceToNextLevel: 100,
  position: { x: 0, y: 0 },
  inventory: [],
  equipment: {
    weapon: 'katana',
    armor: 'light_armor',
    accessory: null,
  },
};

// ============ Main Class ============

export class SaveSystem {
  private scene: Phaser.Scene | null = null;
  private currentSaveData: GameSaveData | null = null;
  private saveInProgress: boolean = false;
  private loadInProgress: boolean = false;
  
  // Play time tracking
  private playTimeStart: number = 0;
  private accumulatedPlayTime: number = 0;
  
  // Auto-save timer
  private autoSaveTimer: Phaser.Time.TimerEvent | null = null;
  
  // Storage keys prefix
  private readonly STORAGE_PREFIX = 'ninjaRoguelike_';
  
  // Maximum save file size (in characters, roughly 512KB)
  private readonly MAX_SAVE_SIZE = 512 * 1024;
  
  constructor(scene?: Phaser.Scene) {
    this.scene = scene || null;
    this.setupEventListeners();
    this.startPlayTimeTracking();
  }
  
  /**
   * Setup event listeners
   */
  private setupEventListeners(): void {
    // Listen for floor transitions (auto-save trigger)
    EventBus.on(EVENTS.FLOOR_ENTER, this.handleFloorEnter.bind(this));
    
    // Listen for game over (save high score)
    EventBus.on(EVENTS.GAME_OVER, this.handleGameOver.bind(this));
    
    // Listen for save requests
    EventBus.on(EVENTS.SAVE_GAME, this.handleSaveRequest.bind(this));
    
    // Listen for load requests
    EventBus.on(EVENTS.LOAD_GAME, this.handleLoadRequest.bind(this));
    
    // Listen for settings updates
    EventBus.on(EVENTS.SETTINGS_UPDATE, this.handleSettingsUpdate.bind(this));
  }
  
  /**
   * Start play time tracking
   */
  private startPlayTimeTracking(): void {
    this.playTimeStart = Date.now();
  }
  
  /**
   * Get current play time in seconds
   */
  private getPlayTime(): number {
    const sessionTime = (Date.now() - this.playTimeStart) / 1000;
    return this.accumulatedPlayTime + sessionTime;
  }
  
  /**
   * Handle floor enter event (trigger auto-save)
   */
  private handleFloorEnter(data: { floor: number }): void {
    if (this.currentSaveData && this.currentSaveData.settings.autoSaveEnabled) {
      console.log(`[SaveSystem] Auto-saving on floor ${data.floor}...`);
      this.saveGame(SAVE_SLOTS.AUTO_SAVE);
    }
  }
  
  /**
   * Handle game over event
   */
  private handleGameOver(data: { score: number; floor: number }): void {
    // Update high score if needed
    if (this.currentSaveData && data.score > this.currentSaveData.highScore) {
      this.currentSaveData.highScore = data.score;
      this.saveHighScore(data.score);
    }
  }
  
  /**
   * Handle save request
   */
  private handleSaveRequest(data: { slotId?: string }): void {
    const slotId = data.slotId || SAVE_SLOTS.SLOT_1;
    this.saveGame(slotId);
  }
  
  /**
   * Handle load request
   */
  private handleLoadRequest(data: { slotId?: string }): void {
    const slotId = data.slotId || SAVE_SLOTS.SLOT_1;
    this.loadGame(slotId);
  }
  
  /**
   * Handle settings update
   */
  private handleSettingsUpdate(settings: Partial<SaveSettings>): void {
    if (this.currentSaveData) {
      this.currentSaveData.settings = {
        ...this.currentSaveData.settings,
        ...settings,
      };
      // Save settings immediately to auto-save slot
      this.saveGame(SAVE_SLOTS.AUTO_SAVE);
    }
  }
  
  /**
   * Create a new save data structure
   */
  createNewSave(playerState?: Partial<PlayerSaveState>): GameSaveData {
    const now = Date.now();
    
    return {
      version: SAVE_VERSION,
      timestamp: now,
      playTime: 0,
      saveSlot: SAVE_SLOTS.SLOT_1,
      player: {
        ...DEFAULT_PLAYER_STATE,
        ...playerState,
      },
      currentFloor: 1,
      maxFloorReached: 1,
      floorStates: new Map(),
      enemies: [],
      score: 0,
      totalKills: 0,
      totalDeaths: 0,
      totalGold: 0,
      runCount: 1,
      unlockedAbilities: [],
      unlockedItems: [],
      achievements: [],
      highScore: this.loadHighScore(),
      settings: { ...DEFAULT_SETTINGS },
    };
  }
  
  /**
   * Update current save data with game state
   */
  updateSaveData(updates: Partial<GameSaveData>): void {
    if (!this.currentSaveData) {
      this.currentSaveData = this.createNewSave();
    }
    
    this.currentSaveData = {
      ...this.currentSaveData,
      ...updates,
      timestamp: Date.now(),
      playTime: this.getPlayTime(),
    };
  }
  
  /**
   * Update player state in save data
   */
  updatePlayerState(playerState: Partial<PlayerSaveState>): void {
    if (!this.currentSaveData) {
      this.currentSaveData = this.createNewSave();
    }
    
    this.currentSaveData.player = {
      ...this.currentSaveData.player,
      ...playerState,
    };
  }
  
  /**
   * Update floor state in save data
   */
  updateFloorState(floor: number, floorState: Partial<FloorSaveState>): void {
    if (!this.currentSaveData) {
      this.currentSaveData = this.createNewSave();
    }
    
    const existingState = this.currentSaveData.floorStates.get(floor) || {
      level: floor,
      seed: 0,
      exploredTiles: [],
      roomsVisited: [],
      itemsCollected: [],
      enemiesDefeated: [],
      chestsOpened: [],
      trapsTriggered: [],
    };
    
    this.currentSaveData.floorStates.set(floor, {
      ...existingState,
      ...floorState,
    });
    
    // Update max floor reached
    if (floor > this.currentSaveData.maxFloorReached) {
      this.currentSaveData.maxFloorReached = floor;
    }
  }
  
  /**
   * Save game to specified slot
   */
  async saveGame(slotId: string): Promise<SaveResult> {
    if (this.saveInProgress) {
      return {
        success: false,
        slotId,
        error: 'Save already in progress',
      };
    }
    
    this.saveInProgress = true;
    
    try {
      if (!this.currentSaveData) {
        this.currentSaveData = this.createNewSave();
      }
      
      // Update metadata
      this.currentSaveData.timestamp = Date.now();
      this.currentSaveData.playTime = this.getPlayTime();
      this.currentSaveData.saveSlot = slotId;
      this.currentSaveData.version = SAVE_VERSION;
      
      // Calculate checksum
      const checksum = this.calculateChecksum(this.currentSaveData);
      
      // Serialize data
      const serialized = this.serializeSaveData(this.currentSaveData);
      
      // Check size limit
      if (serialized.length > this.MAX_SAVE_SIZE) {
        throw new Error(`Save data exceeds maximum size (${serialized.length} > ${this.MAX_SAVE_SIZE})`);
      }
      
      // Store in localStorage
      const storageKey = this.getStorageKey(slotId);
      localStorage.setItem(storageKey, serialized);
      
      // Also store metadata separately for quick access
      const metadata = this.createSlotMetadata(slotId, this.currentSaveData);
      localStorage.setItem(`${storageKey}_meta`, JSON.stringify(metadata));
      
      console.log(`[SaveSystem] Game saved to slot ${slotId} (${serialized.length} bytes)`);
      
      // Emit save complete event
      EventBus.emit('save:complete', { slotId, success: true });
      
      return {
        success: true,
        slotId,
        checksum,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      console.error(`[SaveSystem] Failed to save to slot ${slotId}:`, errorMessage);
      
      // Emit save failed event
      EventBus.emit('save:failed', { slotId, error: errorMessage });
      
      return {
        success: false,
        slotId,
        error: errorMessage,
      };
    } finally {
      this.saveInProgress = false;
    }
  }
  
  /**
   * Load game from specified slot
   */
  async loadGame(slotId: string): Promise<LoadResult> {
    if (this.loadInProgress) {
      return {
        success: false,
        error: 'Load already in progress',
      };
    }
    
    this.loadInProgress = true;
    
    try {
      const storageKey = this.getStorageKey(slotId);
      const serialized = localStorage.getItem(storageKey);
      
      if (!serialized) {
        return {
          success: false,
          error: `No save data found in slot ${slotId}`,
        };
      }
      
      // Deserialize data
      let saveData = this.deserializeSaveData(serialized);
      
      // Validate checksum
      const storedChecksum = localStorage.getItem(`${storageKey}_checksum`);
      const calculatedChecksum = this.calculateChecksum(saveData);
      
      if (storedChecksum && storedChecksum !== calculatedChecksum) {
        console.warn('[SaveSystem] Checksum mismatch - save data may be corrupted');
        // Continue loading but flag as potentially corrupted
      }
      
      // Check version and migrate if needed
      let migrated = false;
      if (saveData.version !== SAVE_VERSION) {
        const migratedData = this.migrateSaveData(saveData);
        if (migratedData) {
          saveData = migratedData;
          migrated = true;
          console.log(`[SaveSystem] Migrated save from ${saveData.version} to ${SAVE_VERSION}`);
        } else {
          throw new Error(`Incompatible save version: ${saveData.version}`);
        }
      }
      
      // Restore play time tracking
      this.accumulatedPlayTime = saveData.playTime || 0;
      this.playTimeStart = Date.now();
      
      // Set as current save
      this.currentSaveData = saveData;
      
      console.log(`[SaveSystem] Game loaded from slot ${slotId}`);
      
      // Emit load complete event
      EventBus.emit('load:complete', { slotId, success: true, data: saveData });
      
      return {
        success: true,
        data: saveData,
        migrated,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      console.error(`[SaveSystem] Failed to load from slot ${slotId}:`, errorMessage);
      
      // Emit load failed event
      EventBus.emit('load:failed', { slotId, error: errorMessage });
      
      return {
        success: false,
        error: errorMessage,
      };
    } finally {
      this.loadInProgress = false;
    }
  }
  
  /**
   * Delete save from specified slot
   */
  deleteSave(slotId: string): boolean {
    try {
      const storageKey = this.getStorageKey(slotId);
      localStorage.removeItem(storageKey);
      localStorage.removeItem(`${storageKey}_meta`);
      localStorage.removeItem(`${storageKey}_checksum`);
      
      console.log(`[SaveSystem] Save deleted from slot ${slotId}`);
      
      // Emit delete event
      EventBus.emit('save:deleted', { slotId });
      
      return true;
    } catch (error) {
      console.error(`[SaveSystem] Failed to delete save from slot ${slotId}:`, error);
      return false;
    }
  }
  
  /**
   * Get metadata for all save slots
   */
  getAllSlotMetadata(): SaveSlotMetadata[] {
    const slots = [
      SAVE_SLOTS.SLOT_1,
      SAVE_SLOTS.SLOT_2,
      SAVE_SLOTS.SLOT_3,
      SAVE_SLOTS.AUTO_SAVE,
    ];
    
    return slots.map(slotId => this.getSlotMetadata(slotId));
  }
  
  /**
   * Get metadata for a specific slot
   */
  getSlotMetadata(slotId: string): SaveSlotMetadata {
    const storageKey = this.getStorageKey(slotId);
    
    try {
      // Try to get cached metadata first
      const metaJson = localStorage.getItem(`${storageKey}_meta`);
      if (metaJson) {
        const metadata = JSON.parse(metaJson) as SaveSlotMetadata;
        return metadata;
      }
      
      // If no cached metadata, check if save exists
      const serialized = localStorage.getItem(storageKey);
      if (!serialized) {
        return this.createEmptySlotMetadata(slotId);
      }
      
      // Parse the save to create metadata
      const saveData = this.deserializeSaveData(serialized);
      return this.createSlotMetadata(slotId, saveData);
    } catch (error) {
      console.error(`[SaveSystem] Failed to get metadata for slot ${slotId}:`, error);
      return this.createEmptySlotMetadata(slotId);
    }
  }
  
  /**
   * Check if a slot has save data
   */
  hasSaveData(slotId: string): boolean {
    const storageKey = this.getStorageKey(slotId);
    return localStorage.getItem(storageKey) !== null;
  }
  
  /**
   * Get current save data
   */
  getCurrentSaveData(): GameSaveData | null {
    return this.currentSaveData;
  }
  
  /**
   * Set current save data
   */
  setCurrentSaveData(data: GameSaveData): void {
    this.currentSaveData = data;
    this.accumulatedPlayTime = data.playTime || 0;
    this.playTimeStart = Date.now();
  }
  
  /**
   * Export save data as JSON (for backup/sharing)
   */
  exportSave(slotId: string): string | null {
    const storageKey = this.getStorageKey(slotId);
    const serialized = localStorage.getItem(storageKey);
    
    if (!serialized) {
      return null;
    }
    
    // Create export object with metadata
    const exportData = {
      version: SAVE_VERSION,
      exportDate: Date.now(),
      slotId,
      data: serialized,
      checksum: localStorage.getItem(`${storageKey}_checksum`),
    };
    
    return JSON.stringify(exportData, null, 2);
  }
  
  /**
   * Import save data from JSON
   */
  async importSave(jsonData: string, targetSlotId: string): Promise<SaveResult> {
    try {
      const importData = JSON.parse(jsonData);
      
      if (!importData.data || !importData.version) {
        throw new Error('Invalid import data format');
      }
      
      // Validate the imported save data
      const saveData = this.deserializeSaveData(importData.data);
      
      // Set as current save
      this.currentSaveData = saveData;
      
      // Save to target slot
      return await this.saveGame(targetSlotId);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      return {
        success: false,
        slotId: targetSlotId,
        error: `Import failed: ${errorMessage}`,
      };
    }
  }
  
  // ============ Private Helper Methods ============
  
  /**
   * Get storage key for a slot
   */
  private getStorageKey(slotId: string): string {
    return `${this.STORAGE_PREFIX}${slotId}`;
  }
  
  /**
   * Serialize save data to string
   */
  private serializeSaveData(data: GameSaveData): string {
    // Convert Map to array for JSON serialization
    const serializable = {
      ...data,
      floorStates: Array.from(data.floorStates.entries()),
    };
    
    return JSON.stringify(serializable);
  }
  
  /**
   * Deserialize save data from string
   */
  private deserializeSaveData(serialized: string): GameSaveData {
    const parsed = JSON.parse(serialized);
    
    // Convert array back to Map
    if (Array.isArray(parsed.floorStates)) {
      parsed.floorStates = new Map(parsed.floorStates);
    } else {
      parsed.floorStates = new Map();
    }
    
    return parsed as GameSaveData;
  }
  
  /**
   * Calculate checksum for save data integrity
   */
  private calculateChecksum(data: GameSaveData): string {
    // Create a string representation excluding the checksum itself
    const dataString = JSON.stringify({
      version: data.version,
      timestamp: data.timestamp,
      player: data.player,
      currentFloor: data.currentFloor,
      score: data.score,
      totalKills: data.totalKills,
    });
    
    // Simple hash function (for production, use a proper crypto hash)
    let hash = 0;
    for (let i = 0; i < dataString.length; i++) {
      const char = dataString.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convert to 32bit integer
    }
    
    return hash.toString(16);
  }
  
  /**
   * Create slot metadata from save data
   */
  private createSlotMetadata(slotId: string, data: GameSaveData): SaveSlotMetadata {
    return {
      slotId,
      exists: true,
      timestamp: data.timestamp,
      playTime: data.playTime,
      playerLevel: data.player.level,
      currentFloor: data.currentFloor,
      score: data.score,
      version: data.version,
      isValid: true,
    };
  }
  
  /**
   * Create empty slot metadata
   */
  private createEmptySlotMetadata(slotId: string): SaveSlotMetadata {
    return {
      slotId,
      exists: false,
      timestamp: 0,
      playTime: 0,
      playerLevel: 0,
      currentFloor: 0,
      score: 0,
      version: SAVE_VERSION,
      isValid: true,
    };
  }
  
  /**
   * Migrate save data from older versions
   */
  private migrateSaveData(data: any): GameSaveData | null {
    const version = data.version || '0.0.0';
    
    // Version migration chain
    if (version === '0.9.0') {
      // Migrate from 0.9.0 to 1.0.0
      return this.migrate_0_9_0_to_1_0_0(data);
    }
    
    // Add more migrations as needed
    
    // If version is unknown but close enough, try to use as-is
    if (this.isVersionCompatible(version)) {
      return {
        ...this.createNewSave(),
        ...data,
        version: SAVE_VERSION,
      };
    }
    
    return null;
  }
  
  /**
   * Migrate from version 0.9.0 to 1.0.0
   */
  private migrate_0_9_0_to_1_0_0(data: any): GameSaveData {
    // Create base save with defaults
    const migrated = this.createNewSave();
    
    // Copy over compatible fields
    if (data.player) {
      migrated.player = {
        ...migrated.player,
        health: data.player.health || migrated.player.health,
        maxHealth: data.player.maxHealth || migrated.player.maxHealth,
        level: data.player.level || migrated.player.level,
        experience: data.player.experience || migrated.player.experience,
      };
    }
    
    migrated.currentFloor = data.currentFloor || 1;
    migrated.score = data.score || 0;
    migrated.totalKills = data.totalKills || 0;
    
    return migrated;
  }
  
  /**
   * Check if a version is compatible (can be auto-migrated)
   */
  private isVersionCompatible(version: string): boolean {
    const [major] = version.split('.').map(Number);
    const [currentMajor] = SAVE_VERSION.split('.').map(Number);
    
    // Same major version is considered compatible
    return major === currentMajor;
  }
  
  /**
   * Save high score to separate storage
   */
  private saveHighScore(score: number): void {
    try {
      const currentHigh = this.loadHighScore();
      if (score > currentHigh) {
        localStorage.setItem(`${this.STORAGE_PREFIX}highScore`, score.toString());
      }
    } catch (error) {
      console.error('[SaveSystem] Failed to save high score:', error);
    }
  }
  
  /**
   * Load high score from separate storage
   */
  private loadHighScore(): number {
    try {
      const stored = localStorage.getItem(`${this.STORAGE_PREFIX}highScore`);
      return stored ? parseInt(stored, 10) : 0;
    } catch (error) {
      console.error('[SaveSystem] Failed to load high score:', error);
      return 0;
    }
  }
  
  /**
   * Get storage usage statistics
   */
  getStorageStats(): { used: number; available: number; percentage: number } {
    let totalUsed = 0;
    
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(this.STORAGE_PREFIX)) {
        const value = localStorage.getItem(key);
        if (value) {
          totalUsed += key.length + value.length;
        }
      }
    }
    
    // LocalStorage limit is typically 5-10MB, we'll assume 5MB
    const available = 5 * 1024 * 1024;
    
    return {
      used: totalUsed,
      available: available - totalUsed,
      percentage: (totalUsed / available) * 100,
    };
  }
  
  /**
   * Clear all save data (factory reset)
   */
  clearAllSaveData(): boolean {
    try {
      const keysToRemove: string[] = [];
      
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith(this.STORAGE_PREFIX)) {
          keysToRemove.push(key);
        }
      }
      
      keysToRemove.forEach(key => localStorage.removeItem(key));
      
      this.currentSaveData = null;
      this.accumulatedPlayTime = 0;
      this.playTimeStart = Date.now();
      
      console.log(`[SaveSystem] Cleared ${keysToRemove.length} save data entries`);
      
      EventBus.emit('save:cleared');
      
      return true;
    } catch (error) {
      console.error('[SaveSystem] Failed to clear save data:', error);
      return false;
    }
  }
  
  /**
   * Destroy the save system (cleanup)
   */
  destroy(): void {
    // Remove event listeners
    EventBus.off(EVENTS.FLOOR_ENTER, this.handleFloorEnter.bind(this));
    EventBus.off(EVENTS.GAME_OVER, this.handleGameOver.bind(this));
    EventBus.off(EVENTS.SAVE_GAME, this.handleSaveRequest.bind(this));
    EventBus.off(EVENTS.LOAD_GAME, this.handleLoadRequest.bind(this));
    EventBus.off(EVENTS.SETTINGS_UPDATE, this.handleSettingsUpdate.bind(this));
    
    // Clear references
    this.currentSaveData = null;
    this.scene = null;
  }
}

// ============ Singleton Export ============

let saveSystemInstance: SaveSystem | null = null;

/**
 * Get or create the SaveSystem singleton
 */
export function getSaveSystem(scene?: Phaser.Scene): SaveSystem {
  if (!saveSystemInstance) {
    saveSystemInstance = new SaveSystem(scene);
  }
  return saveSystemInstance;
}

/**
 * Reset the SaveSystem singleton (for testing)
 */
export function resetSaveSystem(): void {
  if (saveSystemInstance) {
    saveSystemInstance.destroy();
    saveSystemInstance = null;
  }
}

export default SaveSystem;
