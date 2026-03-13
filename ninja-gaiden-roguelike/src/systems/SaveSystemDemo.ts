/**
 * SaveSystem Integration Demo
 * 
 * Demonstrates how to use the SaveSystem in the game scene
 * for floor transitions, manual saves, and AI model persistence.
 * 
 * @module systems/SaveSystemDemo
 */

import Phaser from 'phaser';
import { SaveSystem, getSaveSystem, GameSaveData } from './SaveSystem';
import { EventBus } from '../utils/EventBus';
import { SAVE_SLOTS, EVENTS } from '../config/constants';

/**
 * Example: Using SaveSystem in GameScene
 */
export class GameSceneWithSaveSystem extends Phaser.Scene {
  private saveSystem!: SaveSystem;
  private currentFloor: number = 1;
  private playerData: any = {};
  
  constructor() {
    super({ key: 'GameSceneWithSaveSystem' });
  }
  
  create(): void {
    // Initialize save system
    this.saveSystem = getSaveSystem(this);
    
    // Check for existing save data
    const slotMetadata = this.saveSystem.getAllSlotMetadata();
    console.log('Available save slots:', slotMetadata);
    
    // Load auto-save if exists (resume from last play)
    if (this.saveSystem.hasSaveData(SAVE_SLOTS.AUTO_SAVE)) {
      this.loadAutoSave();
    } else {
      // Start new game
      this.startNewGame();
    }
    
    // Setup save/load event listeners
    this.setupSaveListeners();
  }
  
  /**
   * Start a new game
   */
  private startNewGame(): void {
    console.log('Starting new game...');
    
    // Create new save data
    const newSave = this.saveSystem.createNewSave({
      health: 100,
      maxHealth: 100,
      level: 1,
      position: { x: 100, y: 300 },
    });
    
    this.saveSystem.setCurrentSaveData(newSave);
    this.currentFloor = 1;
    this.playerData = newSave.player;
    
    // Generate first floor
    this.generateFloor(1);
  }
  
  /**
   * Load auto-save
   */
  private async loadAutoSave(): Promise<void> {
    console.log('Loading auto-save...');
    
    const result = await this.saveSystem.loadGame(SAVE_SLOTS.AUTO_SAVE);
    
    if (result.success && result.data) {
      this.currentFloor = result.data.currentFloor;
      this.playerData = result.data.player;
      
      // Restore player position, health, etc.
      this.restorePlayerState(result.data);
      
      // Generate current floor
      this.generateFloor(this.currentFloor);
      
      console.log(`Resumed at floor ${this.currentFloor}`);
    } else {
      console.error('Failed to load auto-save:', result.error);
      this.startNewGame();
    }
  }
  
  /**
   * Setup save/load event listeners
   */
  private setupSaveListeners(): void {
    // Manual save (press F5)
    this.input.keyboard?.on('keydown-F5', () => {
      this.saveToSlot(SAVE_SLOTS.SLOT_1);
    });
    
    // Quick load (press F9)
    this.input.keyboard?.on('keydown-F9', () => {
      this.loadFromSlot(SAVE_SLOTS.SLOT_1);
    });
    
    // Open save menu (press F6)
    this.input.keyboard?.on('keydown-F6', () => {
      this.openSaveMenu();
    });
    
    // Listen for floor transitions
    EventBus.on(EVENTS.FLOOR_ENTER, this.onFloorEnter.bind(this));
  }
  
  /**
   * Handle floor transition (auto-save trigger)
   */
  private onFloorEnter(data: { floor: number }): void {
    this.currentFloor = data.floor;
    
    // Update save data before auto-save
    this.updateCurrentSaveData();
    
    // Auto-save happens automatically via the SaveSystem event listener
    console.log(`Entered floor ${data.floor} - auto-save triggered`);
  }
  
  /**
   * Update save data with current game state
   */
  private updateCurrentSaveData(): void {
    this.saveSystem.updateSaveData({
      currentFloor: this.currentFloor,
      score: this.calculateScore(),
      totalKills: this.getTotalKills(),
    });
    
    this.saveSystem.updatePlayerState({
      health: this.playerData.health,
      maxHealth: this.playerData.maxHealth,
      level: this.playerData.level,
      experience: this.playerData.experience,
      position: this.getPlayerPosition(),
      inventory: this.getPlayerInventory(),
    });
    
    // Update floor state (explored tiles, collected items, etc.)
    this.saveSystem.updateFloorState(this.currentFloor, {
      exploredTiles: this.getExploredTiles(),
      roomsVisited: this.getVisitedRooms(),
      itemsCollected: this.getCollectedItems(),
      enemiesDefeated: this.getDefeatedEnemies(),
    });
  }
  
  /**
   * Save to a specific slot
   */
  private async saveToSlot(slotId: string): Promise<void> {
    this.updateCurrentSaveData();
    
    const result = await this.saveSystem.saveGame(slotId);
    
    if (result.success) {
      this.showMessage(`Game saved to Slot ${slotId.slice(-1)}`);
      console.log(`Saved to ${slotId}, checksum: ${result.checksum}`);
    } else {
      this.showMessage(`Save failed: ${result.error}`);
      console.error('Save failed:', result.error);
    }
  }
  
  /**
   * Load from a specific slot
   */
  private async loadFromSlot(slotId: string): Promise<void> {
    const result = await this.saveSystem.loadGame(slotId);
    
    if (result.success && result.data) {
      this.restorePlayerState(result.data);
      this.currentFloor = result.data.currentFloor;
      this.generateFloor(this.currentFloor);
      
      this.showMessage(`Game loaded from Slot ${slotId.slice(-1)}`);
      
      if (result.migrated) {
        this.showMessage('Save data migrated from older version');
      }
    } else {
      this.showMessage(`Load failed: ${result.error}`);
    }
  }
  
  /**
   * Open save/load menu
   */
  private openSaveMenu(): void {
    const metadata = this.saveSystem.getAllSlotMetadata();
    
    // This would typically open a UI scene
    console.log('Save Menu - Available slots:');
    metadata.forEach(slot => {
      console.log(`  ${slot.slotId}: ${slot.exists ? 
        `Floor ${slot.currentFloor}, Level ${slot.playerLevel}, Score ${slot.score}` : 
        'Empty'}`);
    });
    
    // Example: Emit event to open save menu UI
    EventBus.emit('ui:openSaveMenu', { slots: metadata });
  }
  
  /**
   * Restore player state from save data
   */
  private restorePlayerState(data: GameSaveData): void {
    this.playerData = {
      health: data.player.health,
      maxHealth: data.player.maxHealth,
      stamina: data.player.stamina,
      level: data.player.level,
      experience: data.player.experience,
      position: data.player.position,
      inventory: data.player.inventory,
      equipment: data.player.equipment,
    };
    
    // Apply equipment bonuses
    this.applyEquipmentBonuses(data.player.equipment);
    
    // Update UI
    EventBus.emit(EVENTS.UI_HEALTH_UPDATE, { 
      health: data.player.health, 
      maxHealth: data.player.maxHealth 
    });
  }
  
  // ============ Helper Methods (stubs for demo) ============
  
  private generateFloor(floor: number): void {
    console.log(`Generating floor ${floor}...`);
    // Floor generation logic here
  }
  
  private calculateScore(): number {
    return 1000; // Example
  }
  
  private getTotalKills(): number {
    return 50; // Example
  }
  
  private getPlayerPosition(): { x: number; y: number } {
    return { x: 100, y: 300 }; // Example
  }
  
  private getPlayerInventory(): any[] {
    return []; // Example
  }
  
  private getExploredTiles(): boolean[][] {
    return []; // Example
  }
  
  private getVisitedRooms(): string[] {
    return []; // Example
  }
  
  private getCollectedItems(): string[] {
    return []; // Example
  }
  
  private getDefeatedEnemies(): string[] {
    return []; // Example
  }
  
  private applyEquipmentBonuses(equipment: any): void {
    // Apply stat bonuses from equipment
  }
  
  private showMessage(message: string): void {
    EventBus.emit('ui:showMessage', { text: message, duration: 2000 });
  }
}

/**
 * Example: Using SaveSystem for AI Model Persistence
 */
export class AISaveIntegration {
  private saveSystem: SaveSystem;
  
  constructor() {
    this.saveSystem = getSaveSystem();
  }
  
  /**
   * Save AI model along with game state
   */
  async saveGameWithAI(
    gameData: GameSaveData,
    modelWeights: ArrayBuffer,
    trainingState: {
      episode: number;
      explorationRate: number;
      totalReward: number;
    }
  ): Promise<boolean> {
    // Update game data with AI training info
    const enhancedData = {
      ...gameData,
      aiTraining: {
        episode: trainingState.episode,
        explorationRate: trainingState.explorationRate,
        totalReward: trainingState.totalReward,
        // Note: Model weights would typically be saved separately
        // via IndexedDB due to size constraints
      },
    };
    
    this.saveSystem.setCurrentSaveData(enhancedData);
    const result = await this.saveSystem.saveGame(SAVE_SLOTS.SLOT_1);
    
    return result.success;
  }
  
  /**
   * Load game and restore AI training state
   */
  async loadGameWithAI(): Promise<{
    gameData: GameSaveData | null;
    trainingState: {
      episode: number;
      explorationRate: number;
      totalReward: number;
    } | null;
  }> {
    const result = await this.saveSystem.loadGame(SAVE_SLOTS.SLOT_1);
    
    if (!result.success || !result.data) {
      return { gameData: null, trainingState: null };
    }
    
    const trainingState = (result.data as any).aiTraining || null;
    
    return {
      gameData: result.data,
      trainingState,
    };
  }
}

/**
 * Example: Save Menu UI Controller
 */
export class SaveMenuController {
  private saveSystem: SaveSystem;
  private scene: Phaser.Scene;
  
  // UI elements
  private slotButtons: Phaser.GameObjects.Container[] = [];
  private selectedSlot: string | null = null;
  
  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    this.saveSystem = getSaveSystem();
  }
  
  /**
   * Create save menu UI
   */
  createSaveMenu(): void {
    const metadata = this.saveSystem.getAllSlotMetadata();
    const centerX = this.scene.cameras.main.width / 2;
    const startY = 150;
    const slotHeight = 120;
    
    // Create slot buttons
    metadata.forEach((slot, index) => {
      const y = startY + (index * slotHeight);
      this.createSlotButton(slot, centerX, y);
    });
  }
  
  /**
   * Create a slot button
   */
  private createSlotButton(
    metadata: any,
    x: number,
    y: number
  ): Phaser.GameObjects.Container {
    const container = this.scene.add.container(x, y);
    
    // Background
    const bg = this.scene.add.rectangle(0, 0, 400, 100, 0x333333);
    bg.setStrokeStyle(2, 0x666666);
    container.add(bg);
    
    // Slot name
    const slotName = this.scene.add.text(-180, -35, this.getSlotDisplayName(metadata.slotId), {
      fontSize: '18px',
      color: '#ffffff',
    });
    container.add(slotName);
    
    if (metadata.exists) {
      // Save info
      const info = this.scene.add.text(-180, -10, 
        `Floor ${metadata.currentFloor} | Level ${metadata.playerLevel} | Score ${metadata.score}`, {
        fontSize: '14px',
        color: '#aaaaaa',
      });
      container.add(info);
      
      // Timestamp
      const date = new Date(metadata.timestamp);
      const timeStr = date.toLocaleDateString() + ' ' + date.toLocaleTimeString();
      const timeText = this.scene.add.text(-180, 15, timeStr, {
        fontSize: '12px',
        color: '#888888',
      });
      container.add(timeText);
      
      // Play time
      const hours = Math.floor(metadata.playTime / 3600);
      const minutes = Math.floor((metadata.playTime % 3600) / 60);
      const timePlay = this.scene.add.text(100, 15, `${hours}h ${minutes}m`, {
        fontSize: '12px',
        color: '#888888',
      });
      container.add(timePlay);
    } else {
      // Empty slot
      const emptyText = this.scene.add.text(-180, -5, 'Empty Slot', {
        fontSize: '16px',
        color: '#666666',
      });
      container.add(emptyText);
    }
    
    // Make interactive
    bg.setInteractive();
    bg.on('pointerover', () => bg.setFillStyle(0x444444));
    bg.on('pointerout', () => bg.setFillStyle(0x333333));
    bg.on('pointerdown', () => this.onSlotSelected(metadata.slotId));
    
    container.setSize(400, 100);
    
    return container;
  }
  
  /**
   * Get display name for slot
   */
  private getSlotDisplayName(slotId: string): string {
    switch (slotId) {
      case SAVE_SLOTS.SLOT_1: return 'Slot 1';
      case SAVE_SLOTS.SLOT_2: return 'Slot 2';
      case SAVE_SLOTS.SLOT_3: return 'Slot 3';
      case SAVE_SLOTS.AUTO_SAVE: return 'Auto Save';
      default: return slotId;
    }
  }
  
  /**
   * Handle slot selection
   */
  private onSlotSelected(slotId: string): void {
    this.selectedSlot = slotId;
    EventBus.emit('saveMenu:slotSelected', { slotId });
  }
  
  /**
   * Save to selected slot
   */
  async saveToSelectedSlot(): Promise<boolean> {
    if (!this.selectedSlot) return false;
    
    const result = await this.saveSystem.saveGame(this.selectedSlot);
    return result.success;
  }
  
  /**
   * Load from selected slot
   */
  async loadFromSelectedSlot(): Promise<GameSaveData | null> {
    if (!this.selectedSlot) return null;
    
    const result = await this.saveSystem.loadGame(this.selectedSlot);
    return result.success ? result.data || null : null;
  }
  
  /**
   * Delete selected slot
   */
  deleteSelectedSlot(): boolean {
    if (!this.selectedSlot) return false;
    return this.saveSystem.deleteSave(this.selectedSlot);
  }
  
  /**
   * Export save from selected slot
   */
  exportSelectedSlot(): string | null {
    if (!this.selectedSlot) return null;
    return this.saveSystem.exportSave(this.selectedSlot);
  }
}

// ============ Usage Examples ============

/**
 * Example 1: Basic save/load in game loop
 */
export function exampleBasicUsage(): void {
  const saveSystem = getSaveSystem();
  
  // Start new game
  const newSave = saveSystem.createNewSave();
  saveSystem.setCurrentSaveData(newSave);
  
  // During gameplay, update save data
  saveSystem.updateSaveData({
    currentFloor: 3,
    score: 1500,
  });
  
  saveSystem.updatePlayerState({
    health: 75,
    level: 5,
  });
  
  // Save game
  saveSystem.saveGame(SAVE_SLOTS.SLOT_1).then(result => {
    if (result.success) {
      console.log('Game saved!');
    }
  });
  
  // Load game
  saveSystem.loadGame(SAVE_SLOTS.SLOT_1).then(result => {
    if (result.success && result.data) {
      console.log(`Loaded floor ${result.data.currentFloor}`);
    }
  });
}

/**
 * Example 2: Auto-save on floor transition
 */
export function exampleAutoSave(): void {
  const saveSystem = getSaveSystem();
  
  // Auto-save is triggered automatically by the SaveSystem
  // when it hears the FLOOR_ENTER event
  
  // You just need to ensure save data is up-to-date:
  EventBus.on(EVENTS.FLOOR_ENTER, (data: { floor: number }) => {
    saveSystem.updateSaveData({
      currentFloor: data.floor,
      maxFloorReached: Math.max(
        saveSystem.getCurrentSaveData()?.maxFloorReached || 0,
        data.floor
      ),
    });
  });
}

/**
 * Example 3: Multiple slot management
 */
export function exampleMultipleSlots(): void {
  const saveSystem = getSaveSystem();
  
  // Check all slots
  const slots = saveSystem.getAllSlotMetadata();
  slots.forEach(slot => {
    console.log(`${slot.slotId}: ${slot.exists ? 
      `Floor ${slot.currentFloor}` : 'Empty'}`);
  });
  
  // Save to different slots for different playthroughs
  saveSystem.saveGame(SAVE_SLOTS.SLOT_1); // Main playthrough
  saveSystem.saveGame(SAVE_SLOTS.SLOT_2); // Challenge run
  saveSystem.saveGame(SAVE_SLOTS.SLOT_3); // Experiment
}

/**
 * Example 4: Export/Import for backup
 */
export function exampleExportImport(): void {
  const saveSystem = getSaveSystem();
  
  // Export save as JSON string
  const exported = saveSystem.exportSave(SAVE_SLOTS.SLOT_1);
  if (exported) {
    // Save to file or clipboard
    console.log('Exported save:', exported.substring(0, 100) + '...');
    
    // Later, import it back
    saveSystem.importSave(exported, SAVE_SLOTS.SLOT_2).then(result => {
      console.log('Import result:', result.success);
    });
  }
}

export default GameSceneWithSaveSystem;
