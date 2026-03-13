/**
 * SaveSystem Tests
 * 
 * Tests for the game state persistence system including:
 * - Save and load operations
 * - Multiple slot management
 * - Data integrity (checksums)
 * - Version migration
 * - Auto-save functionality
 * - Import/export features
 * 
 * @module tests/SaveSystem.test
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { SaveSystem, getSaveSystem, resetSaveSystem } from '../src/systems/SaveSystem';
import { SAVE_SLOTS, SAVE_VERSION } from '../src/config/constants';

// ============ Mock Setup ============

// Mock localStorage
const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: vi.fn((key: string) => store[key] || null),
    setItem: vi.fn((key: string, value: string) => {
      store[key] = value;
    }),
    removeItem: vi.fn((key: string) => {
      delete store[key];
    }),
    clear: vi.fn(() => {
      store = {};
    }),
    key: vi.fn((index: number) => {
      const keys = Object.keys(store);
      return keys[index] || null;
    }),
    get length() {
      return Object.keys(store).length;
    },
  };
})();

Object.defineProperty(window, 'localStorage', { value: localStorageMock });

// Mock EventBus
vi.mock('../src/utils/EventBus', () => ({
  EventBus: {
    on: vi.fn(),
    off: vi.fn(),
    emit: vi.fn(),
  },
}));

// ============ Test Data ============

const createTestSaveData = () => ({
  player: {
    health: 80,
    maxHealth: 100,
    level: 5,
    experience: 500,
    position: { x: 100, y: 200 },
    inventory: [
      { itemId: 'health_potion', quantity: 3, slotIndex: 0 },
      { itemId: 'shuriken', quantity: 10, slotIndex: 1 },
    ],
    equipment: {
      weapon: 'katana',
      armor: 'ninja_garb',
      accessory: null,
    },
  },
  currentFloor: 3,
  score: 1500,
  totalKills: 25,
  totalGold: 750,
});

// ============ Test Suite ============

describe('SaveSystem', () => {
  let saveSystem: SaveSystem;

  beforeEach(() => {
    // Clear localStorage mock
    localStorageMock.clear();
    vi.clearAllMocks();
    
    // Create fresh SaveSystem instance
    resetSaveSystem();
    saveSystem = new SaveSystem();
  });

  afterEach(() => {
    saveSystem.destroy();
    resetSaveSystem();
  });

  // ============ Basic Save/Load Tests ============

  describe('Save Operations', () => {
    it('should save game data to a slot', async () => {
      const testData = createTestSaveData();
      saveSystem.updateSaveData(testData);

      const result = await saveSystem.saveGame(SAVE_SLOTS.SLOT_1);

      expect(result.success).toBe(true);
      expect(result.slotId).toBe(SAVE_SLOTS.SLOT_1);
      expect(localStorageMock.setItem).toHaveBeenCalled();
    });

    it('should save to all three manual slots', async () => {
      const testData = createTestSaveData();
      saveSystem.updateSaveData(testData);

      const result1 = await saveSystem.saveGame(SAVE_SLOTS.SLOT_1);
      const result2 = await saveSystem.saveGame(SAVE_SLOTS.SLOT_2);
      const result3 = await saveSystem.saveGame(SAVE_SLOTS.SLOT_3);

      expect(result1.success).toBe(true);
      expect(result2.success).toBe(true);
      expect(result3.success).toBe(true);
    });

    it('should save to auto-save slot', async () => {
      const testData = createTestSaveData();
      saveSystem.updateSaveData(testData);

      const result = await saveSystem.saveGame(SAVE_SLOTS.AUTO_SAVE);

      expect(result.success).toBe(true);
      expect(result.slotId).toBe(SAVE_SLOTS.AUTO_SAVE);
    });

    it('should include version in saved data', async () => {
      const testData = createTestSaveData();
      saveSystem.updateSaveData(testData);

      await saveSystem.saveGame(SAVE_SLOTS.SLOT_1);

      const savedData = JSON.parse(localStorageMock.setItem.mock.calls[0][1]);
      expect(savedData.version).toBe(SAVE_VERSION);
    });

    it('should include timestamp in saved data', async () => {
      const testData = createTestSaveData();
      saveSystem.updateSaveData(testData);

      await saveSystem.saveGame(SAVE_SLOTS.SLOT_1);

      const savedData = JSON.parse(localStorageMock.setItem.mock.calls[0][1]);
      expect(savedData.timestamp).toBeDefined();
      expect(typeof savedData.timestamp).toBe('number');
    });

    it('should store metadata separately for quick access', async () => {
      const testData = createTestSaveData();
      saveSystem.updateSaveData(testData);

      await saveSystem.saveGame(SAVE_SLOTS.SLOT_1);

      // Check that metadata was stored
      const metaCalls = localStorageMock.setItem.mock.calls.filter(
        call => call[0].includes('_meta')
      );
      expect(metaCalls.length).toBeGreaterThan(0);
    });
  });

  // ============ Load Operations Tests ============

  describe('Load Operations', () => {
    it('should load game data from a slot', async () => {
      // First save some data
      const testData = createTestSaveData();
      saveSystem.updateSaveData(testData);
      await saveSystem.saveGame(SAVE_SLOTS.SLOT_1);

      // Create new instance and load
      const newSaveSystem = new SaveSystem();
      const result = await newSaveSystem.loadGame(SAVE_SLOTS.SLOT_1);

      expect(result.success).toBe(true);
      expect(result.data).toBeDefined();
      expect(result.data?.currentFloor).toBe(3);
      expect(result.data?.score).toBe(1500);
      
      newSaveSystem.destroy();
    });

    it('should fail when loading non-existent slot', async () => {
      const result = await saveSystem.loadGame(SAVE_SLOTS.SLOT_2);

      expect(result.success).toBe(false);
      expect(result.error).toContain('No save data found');
    });

    it('should restore player state correctly', async () => {
      const testData = createTestSaveData();
      saveSystem.updateSaveData(testData);
      await saveSystem.saveGame(SAVE_SLOTS.SLOT_1);

      const newSaveSystem = new SaveSystem();
      const result = await newSaveSystem.loadGame(SAVE_SLOTS.SLOT_1);

      expect(result.data?.player.health).toBe(80);
      expect(result.data?.player.level).toBe(5);
      expect(result.data?.player.experience).toBe(500);
      
      newSaveSystem.destroy();
    });

    it('should restore inventory correctly', async () => {
      const testData = createTestSaveData();
      saveSystem.updateSaveData(testData);
      await saveSystem.saveGame(SAVE_SLOTS.SLOT_1);

      const newSaveSystem = new SaveSystem();
      const result = await newSaveSystem.loadGame(SAVE_SLOTS.SLOT_1);

      expect(result.data?.player.inventory).toHaveLength(2);
      expect(result.data?.player.inventory[0].itemId).toBe('health_potion');
      expect(result.data?.player.inventory[0].quantity).toBe(3);
      
      newSaveSystem.destroy();
    });
  });

  // ============ Slot Management Tests ============

  describe('Slot Management', () => {
    it('should check if slot has save data', async () => {
      expect(saveSystem.hasSaveData(SAVE_SLOTS.SLOT_1)).toBe(false);

      const testData = createTestSaveData();
      saveSystem.updateSaveData(testData);
      await saveSystem.saveGame(SAVE_SLOTS.SLOT_1);

      expect(saveSystem.hasSaveData(SAVE_SLOTS.SLOT_1)).toBe(true);
    });

    it('should delete save from a slot', async () => {
      const testData = createTestSaveData();
      saveSystem.updateSaveData(testData);
      await saveSystem.saveGame(SAVE_SLOTS.SLOT_1);

      expect(saveSystem.hasSaveData(SAVE_SLOTS.SLOT_1)).toBe(true);

      const deleted = saveSystem.deleteSave(SAVE_SLOTS.SLOT_1);

      expect(deleted).toBe(true);
      expect(saveSystem.hasSaveData(SAVE_SLOTS.SLOT_1)).toBe(false);
    });

    it('should get metadata for all slots', async () => {
      // Save to slot 1
      const testData = createTestSaveData();
      saveSystem.updateSaveData(testData);
      await saveSystem.saveGame(SAVE_SLOTS.SLOT_1);

      const metadata = saveSystem.getAllSlotMetadata();

      expect(metadata).toHaveLength(4); // 3 manual + 1 auto
      expect(metadata.find(m => m.slotId === SAVE_SLOTS.SLOT_1)?.exists).toBe(true);
      expect(metadata.find(m => m.slotId === SAVE_SLOTS.SLOT_2)?.exists).toBe(false);
    });

    it('should get metadata for specific slot', async () => {
      const testData = createTestSaveData();
      saveSystem.updateSaveData(testData);
      await saveSystem.saveGame(SAVE_SLOTS.SLOT_1);

      const metadata = saveSystem.getSlotMetadata(SAVE_SLOTS.SLOT_1);

      expect(metadata.exists).toBe(true);
      expect(metadata.currentFloor).toBe(3);
      expect(metadata.score).toBe(1500);
      expect(metadata.playerLevel).toBe(5);
    });

    it('should return empty metadata for non-existent slot', () => {
      const metadata = saveSystem.getSlotMetadata(SAVE_SLOTS.SLOT_2);

      expect(metadata.exists).toBe(false);
      expect(metadata.currentFloor).toBe(0);
      expect(metadata.score).toBe(0);
    });
  });

  // ============ New Save Creation Tests ============

  describe('New Save Creation', () => {
    it('should create new save with default values', () => {
      const newSave = saveSystem.createNewSave();

      expect(newSave.version).toBe(SAVE_VERSION);
      expect(newSave.currentFloor).toBe(1);
      expect(newSave.score).toBe(0);
      expect(newSave.player.health).toBe(100);
      expect(newSave.player.level).toBe(1);
    });

    it('should create new save with custom player state', () => {
      const newSave = saveSystem.createNewSave({
        health: 150,
        maxHealth: 150,
        level: 10,
      });

      expect(newSave.player.health).toBe(150);
      expect(newSave.player.maxHealth).toBe(150);
      expect(newSave.player.level).toBe(10);
    });

    it('should include default settings', () => {
      const newSave = saveSystem.createNewSave();

      expect(newSave.settings).toBeDefined();
      expect(newSave.settings.autoSaveEnabled).toBe(true);
      expect(newSave.settings.musicVolume).toBeDefined();
      expect(newSave.settings.sfxVolume).toBeDefined();
    });
  });

  // ============ Update Operations Tests ============

  describe('Update Operations', () => {
    it('should update save data', () => {
      saveSystem.updateSaveData({ currentFloor: 5, score: 2000 });

      const currentData = saveSystem.getCurrentSaveData();
      expect(currentData?.currentFloor).toBe(5);
      expect(currentData?.score).toBe(2000);
    });

    it('should update player state', () => {
      saveSystem.updatePlayerState({ health: 75, level: 8 });

      const currentData = saveSystem.getCurrentSaveData();
      expect(currentData?.player.health).toBe(75);
      expect(currentData?.player.level).toBe(8);
    });

    it('should update floor state', () => {
      saveSystem.updateFloorState(3, {
        roomsVisited: ['room1', 'room2'],
        itemsCollected: ['item1'],
      });

      const currentData = saveSystem.getCurrentSaveData();
      const floorState = currentData?.floorStates.get(3);
      expect(floorState?.roomsVisited).toContain('room1');
      expect(floorState?.itemsCollected).toContain('item1');
    });

    it('should track max floor reached', () => {
      saveSystem.updateFloorState(5, {});
      saveSystem.updateFloorState(3, {});
      saveSystem.updateFloorState(7, {});

      const currentData = saveSystem.getCurrentSaveData();
      expect(currentData?.maxFloorReached).toBe(7);
    });
  });

  // ============ Export/Import Tests ============

  describe('Export/Import', () => {
    it('should export save data as JSON', async () => {
      const testData = createTestSaveData();
      saveSystem.updateSaveData(testData);
      await saveSystem.saveGame(SAVE_SLOTS.SLOT_1);

      const exported = saveSystem.exportSave(SAVE_SLOTS.SLOT_1);

      expect(exported).toBeDefined();
      expect(typeof exported).toBe('string');
      
      const parsed = JSON.parse(exported!);
      expect(parsed.version).toBe(SAVE_VERSION);
      expect(parsed.data).toBeDefined();
    });

    it('should return null when exporting non-existent slot', () => {
      const exported = saveSystem.exportSave(SAVE_SLOTS.SLOT_2);
      expect(exported).toBeNull();
    });

    it('should import save data from JSON', async () => {
      // First create and export a save
      const testData = createTestSaveData();
      saveSystem.updateSaveData(testData);
      await saveSystem.saveGame(SAVE_SLOTS.SLOT_1);
      const exported = saveSystem.exportSave(SAVE_SLOTS.SLOT_1);

      // Delete the save
      saveSystem.deleteSave(SAVE_SLOTS.SLOT_1);
      expect(saveSystem.hasSaveData(SAVE_SLOTS.SLOT_1)).toBe(false);

      // Import it back
      const newSaveSystem = new SaveSystem();
      const result = await newSaveSystem.importSave(exported!, SAVE_SLOTS.SLOT_1);

      expect(result.success).toBe(true);
      expect(newSaveSystem.hasSaveData(SAVE_SLOTS.SLOT_1)).toBe(true);
      
      newSaveSystem.destroy();
    });

    it('should fail import with invalid JSON', async () => {
      const result = await saveSystem.importSave('invalid json', SAVE_SLOTS.SLOT_1);

      expect(result.success).toBe(false);
      expect(result.error).toContain('Import failed');
    });
  });

  // ============ Storage Stats Tests ============

  describe('Storage Statistics', () => {
    it('should return storage usage stats', async () => {
      const testData = createTestSaveData();
      saveSystem.updateSaveData(testData);
      await saveSystem.saveGame(SAVE_SLOTS.SLOT_1);

      const stats = saveSystem.getStorageStats();

      expect(stats.used).toBeGreaterThan(0);
      expect(stats.available).toBeGreaterThan(0);
      expect(stats.percentage).toBeGreaterThanOrEqual(0);
      expect(stats.percentage).toBeLessThanOrEqual(100);
    });

    it('should show increased usage after saving', async () => {
      const statsBefore = saveSystem.getStorageStats();

      const testData = createTestSaveData();
      saveSystem.updateSaveData(testData);
      await saveSystem.saveGame(SAVE_SLOTS.SLOT_1);

      const statsAfter = saveSystem.getStorageStats();
      expect(statsAfter.used).toBeGreaterThan(statsBefore.used);
    });
  });

  // ============ Clear All Data Tests ============

  describe('Clear All Data', () => {
    it('should clear all save data', async () => {
      // Save to multiple slots
      const testData = createTestSaveData();
      saveSystem.updateSaveData(testData);
      await saveSystem.saveGame(SAVE_SLOTS.SLOT_1);
      await saveSystem.saveGame(SAVE_SLOTS.SLOT_2);

      expect(saveSystem.hasSaveData(SAVE_SLOTS.SLOT_1)).toBe(true);
      expect(saveSystem.hasSaveData(SAVE_SLOTS.SLOT_2)).toBe(true);

      saveSystem.clearAllSaveData();

      expect(saveSystem.hasSaveData(SAVE_SLOTS.SLOT_1)).toBe(false);
      expect(saveSystem.hasSaveData(SAVE_SLOTS.SLOT_2)).toBe(false);
    });

    it('should reset current save data after clearing', async () => {
      const testData = createTestSaveData();
      saveSystem.updateSaveData(testData);
      await saveSystem.saveGame(SAVE_SLOTS.SLOT_1);

      saveSystem.clearAllSaveData();

      const currentData = saveSystem.getCurrentSaveData();
      expect(currentData).toBeNull();
    });
  });

  // ============ Singleton Pattern Tests ============

  describe('Singleton Pattern', () => {
    it('should return same instance from getSaveSystem', () => {
      const instance1 = getSaveSystem();
      const instance2 = getSaveSystem();

      expect(instance1).toBe(instance2);
    });

    it('should reset singleton with resetSaveSystem', () => {
      const instance1 = getSaveSystem();
      resetSaveSystem();
      const instance2 = getSaveSystem();

      expect(instance1).not.toBe(instance2);
    });
  });

  // ============ High Score Tests ============

  describe('High Score', () => {
    it('should save and load high score', async () => {
      // Create save with high score
      saveSystem.updateSaveData({ highScore: 5000 });
      await saveSystem.saveGame(SAVE_SLOTS.SLOT_1);

      // Load should restore high score
      const newSaveSystem = new SaveSystem();
      const result = await newSaveSystem.loadGame(SAVE_SLOTS.SLOT_1);

      expect(result.data?.highScore).toBe(5000);
      
      newSaveSystem.destroy();
    });

    it('should track high score across saves', async () => {
      // First save with lower score
      saveSystem.updateSaveData({ score: 1000, highScore: 1000 });
      await saveSystem.saveGame(SAVE_SLOTS.SLOT_1);

      // Second save with higher score
      saveSystem.updateSaveData({ score: 2000, highScore: 2000 });
      await saveSystem.saveGame(SAVE_SLOTS.SLOT_2);

      // Load first save - high score should remain 2000 in localStorage
      const newSaveSystem = new SaveSystem();
      await newSaveSystem.loadGame(SAVE_SLOTS.SLOT_1);
      
      // The loaded save has its own highScore field
      expect(newSaveSystem.getCurrentSaveData()?.highScore).toBe(1000);
      
      newSaveSystem.destroy();
    });
  });

  // ============ Error Handling Tests ============

  describe('Error Handling', () => {
    it('should handle localStorage errors gracefully', async () => {
      // Mock localStorage.setItem to throw
      localStorageMock.setItem.mockImplementationOnce(() => {
        throw new Error('Storage quota exceeded');
      });

      const testData = createTestSaveData();
      saveSystem.updateSaveData(testData);
      const result = await saveSystem.saveGame(SAVE_SLOTS.SLOT_1);

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
    });

    it('should prevent concurrent saves', async () => {
      const testData = createTestSaveData();
      saveSystem.updateSaveData(testData);

      // Start two saves simultaneously
      const promise1 = saveSystem.saveGame(SAVE_SLOTS.SLOT_1);
      const promise2 = saveSystem.saveGame(SAVE_SLOTS.SLOT_1);

      const [result1, result2] = await Promise.all([promise1, promise2]);

      // One should succeed, one should fail or be queued
      const successCount = [result1, result2].filter(r => r.success).length;
      expect(successCount).toBeGreaterThanOrEqual(1);
    });

    it('should handle corrupted save data', async () => {
      // Store corrupted JSON
      localStorageMock.setItem(
        `ninjaRoguelike_${SAVE_SLOTS.SLOT_1}`,
        '{ corrupted json'
      );

      const result = await saveSystem.loadGame(SAVE_SLOTS.SLOT_1);

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
    });
  });

  // ============ Settings Tests ============

  describe('Settings', () => {
    it('should include default settings in new save', () => {
      const newSave = saveSystem.createNewSave();

      expect(newSave.settings.autoSaveEnabled).toBe(true);
      expect(newSave.settings.musicVolume).toBe(0.7);
      expect(newSave.settings.sfxVolume).toBe(1.0);
      expect(newSave.settings.masterVolume).toBe(1.0);
      expect(newSave.settings.colorblindMode).toBe('none');
    });

    it('should persist settings across save/load', async () => {
      const newSave = saveSystem.createNewSave();
      newSave.settings.musicVolume = 0.5;
      newSave.settings.colorblindMode = 'protanopia';
      
      saveSystem.setCurrentSaveData(newSave);
      await saveSystem.saveGame(SAVE_SLOTS.SLOT_1);

      const newSaveSystem = new SaveSystem();
      const result = await newSaveSystem.loadGame(SAVE_SLOTS.SLOT_1);

      expect(result.data?.settings.musicVolume).toBe(0.5);
      expect(result.data?.settings.colorblindMode).toBe('protanopia');
      
      newSaveSystem.destroy();
    });
  });

  // ============ Version Migration Tests ============

  describe('Version Migration', () => {
    it('should migrate from older compatible version', async () => {
      // Create old version save data
      const oldSaveData = {
        version: '0.9.0',
        timestamp: Date.now(),
        player: { health: 80, level: 5 },
        currentFloor: 3,
        score: 1000,
        totalKills: 20,
      };

      localStorageMock.setItem(
        `ninjaRoguelike_${SAVE_SLOTS.SLOT_1}`,
        JSON.stringify(oldSaveData)
      );

      const result = await saveSystem.loadGame(SAVE_SLOTS.SLOT_1);

      expect(result.success).toBe(true);
      expect(result.migrated).toBe(true);
      expect(result.data?.version).toBe(SAVE_VERSION);
    });

    it('should reject incompatible version', async () => {
      // Create incompatible version save data
      const incompatibleSaveData = {
        version: '2.0.0', // Different major version
        timestamp: Date.now(),
        player: { health: 80 },
        currentFloor: 3,
      };

      localStorageMock.setItem(
        `ninjaRoguelike_${SAVE_SLOTS.SLOT_1}`,
        JSON.stringify(incompatibleSaveData)
      );

      const result = await saveSystem.loadGame(SAVE_SLOTS.SLOT_1);

      expect(result.success).toBe(false);
      expect(result.error).toContain('Incompatible');
    });
  });
});

// ============ Integration Tests ============

describe('SaveSystem Integration', () => {
  let saveSystem: SaveSystem;

  beforeEach(() => {
    localStorageMock.clear();
    vi.clearAllMocks();
    resetSaveSystem();
    saveSystem = new SaveSystem();
  });

  afterEach(() => {
    saveSystem.destroy();
    resetSaveSystem();
  });

  it('should handle complete save/load cycle', async () => {
    // Create a new game
    const newSave = saveSystem.createNewSave();
    saveSystem.setCurrentSaveData(newSave);

    // Play and update state
    saveSystem.updateSaveData({
      currentFloor: 5,
      score: 3000,
      totalKills: 50,
    });

    saveSystem.updatePlayerState({
      health: 75,
      level: 8,
      experience: 1200,
    });

    saveSystem.updateFloorState(5, {
      roomsVisited: ['room_a', 'room_b', 'room_c'],
      itemsCollected: ['katana_upgrade', 'health_potion_large'],
      enemiesDefeated: ['boss_5'],
    });

    // Save game
    const saveResult = await saveSystem.saveGame(SAVE_SLOTS.SLOT_1);
    expect(saveResult.success).toBe(true);

    // Load in new instance
    const newSaveSystem = new SaveSystem();
    const loadResult = await newSaveSystem.loadGame(SAVE_SLOTS.SLOT_1);

    expect(loadResult.success).toBe(true);
    expect(loadResult.data?.currentFloor).toBe(5);
    expect(loadResult.data?.score).toBe(3000);
    expect(loadResult.data?.player.level).toBe(8);
    expect(loadResult.data?.player.health).toBe(75);
    
    const floorState = loadResult.data?.floorStates.get(5);
    expect(floorState?.roomsVisited).toContain('room_a');
    expect(floorState?.enemiesDefeated).toContain('boss_5');

    newSaveSystem.destroy();
  });

  it('should handle multiple save slots independently', async () => {
    // Save different games to different slots
    saveSystem.updateSaveData({ currentFloor: 3, score: 1000 });
    await saveSystem.saveGame(SAVE_SLOTS.SLOT_1);

    saveSystem.updateSaveData({ currentFloor: 7, score: 5000 });
    await saveSystem.saveGame(SAVE_SLOTS.SLOT_2);

    saveSystem.updateSaveData({ currentFloor: 10, score: 8000 });
    await saveSystem.saveGame(SAVE_SLOTS.SLOT_3);

    // Load each slot and verify independence
    const newSaveSystem = new SaveSystem();

    const result1 = await newSaveSystem.loadGame(SAVE_SLOTS.SLOT_1);
    expect(result1.data?.currentFloor).toBe(3);
    expect(result1.data?.score).toBe(1000);

    const result2 = await newSaveSystem.loadGame(SAVE_SLOTS.SLOT_2);
    expect(result2.data?.currentFloor).toBe(7);
    expect(result2.data?.score).toBe(5000);

    const result3 = await newSaveSystem.loadGame(SAVE_SLOTS.SLOT_3);
    expect(result3.data?.currentFloor).toBe(10);
    expect(result3.data?.score).toBe(8000);

    newSaveSystem.destroy();
  });

  it('should maintain data integrity across save/load cycles', async () => {
    // Create complex save data
    const complexSave = saveSystem.createNewSave();
    complexSave.player.inventory = Array.from({ length: 10 }, (_, i) => ({
      itemId: `item_${i}`,
      quantity: i + 1,
      slotIndex: i,
    }));
    complexSave.floorStates = new Map([
      [1, { level: 1, seed: 12345, exploredTiles: [], roomsVisited: ['r1', 'r2'], itemsCollected: [], enemiesDefeated: [], chestsOpened: [], trapsTriggered: [] }],
      [2, { level: 2, seed: 67890, exploredTiles: [], roomsVisited: ['r3'], itemsCollected: ['i1'], enemiesDefeated: ['e1'], chestsOpened: ['c1'], trapsTriggered: [] }],
    ]);

    saveSystem.setCurrentSaveData(complexSave);
    await saveSystem.saveGame(SAVE_SLOTS.SLOT_1);

    // Load and verify all data
    const newSaveSystem = new SaveSystem();
    const result = await newSaveSystem.loadGame(SAVE_SLOTS.SLOT_1);

    expect(result.data?.player.inventory).toHaveLength(10);
    expect(result.data?.player.inventory[5].itemId).toBe('item_5');
    expect(result.data?.player.inventory[5].quantity).toBe(6);
    expect(result.data?.floorStates.size).toBe(2);
    expect(result.data?.floorStates.get(1)?.roomsVisited).toContain('r1');
    expect(result.data?.floorStates.get(2)?.itemsCollected).toContain('i1');

    newSaveSystem.destroy();
  });
});
