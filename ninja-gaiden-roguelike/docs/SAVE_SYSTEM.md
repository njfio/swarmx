# SaveSystem Documentation

## Overview

The SaveSystem provides comprehensive game state persistence for the Ninja Gaiden Roguelike. It handles saving and loading game data across multiple slots, auto-save functionality, data integrity checks, and version migration.

## Features

- **Multiple Save Slots**: 3 manual slots + 1 auto-save slot + 1 AI model save slot
- **Auto-Save**: Automatically saves on floor transitions
- **Data Integrity**: Checksum validation to detect corrupted saves
- **Version Migration**: Automatic migration from older save formats
- **Export/Import**: Backup and restore saves as JSON
- **Storage Management**: Tracks storage usage and enforces limits
- **Settings Persistence**: Saves player preferences with game data

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                      SaveSystem                             │
├─────────────────────────────────────────────────────────────┤
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐        │
│  │   Slot 1    │  │   Slot 2    │  │   Slot 3    │        │
│  └─────────────┘  └─────────────┘  └─────────────┘        │
│  ┌─────────────┐  ┌─────────────┐                         │
│  │  Auto Save  │  │  AI Model   │                         │
│  └─────────────┘  └─────────────┘                         │
├─────────────────────────────────────────────────────────────┤
│  Storage Layer (localStorage)                               │
│  • Data Storage: `ninjaRoguelike_{slotId}`                │
│  • Metadata: `ninjaRoguelike_{slotId}_meta`               │
│  • Checksum: `ninjaRoguelike_{slotId}_checksum`           │
└─────────────────────────────────────────────────────────────┘
```

## Quick Start

### Basic Save/Load

```typescript
import { getSaveSystem } from './systems/SaveSystem';
import { SAVE_SLOTS } from './config/constants';

// Get the save system instance
const saveSystem = getSaveSystem();

// Create new save data
const newSave = saveSystem.createNewSave();
saveSystem.setCurrentSaveData(newSave);

// Update save data during gameplay
saveSystem.updateSaveData({
  currentFloor: 3,
  score: 1500,
});

saveSystem.updatePlayerState({
  health: 75,
  level: 5,
});

// Save to slot 1
await saveSystem.saveGame(SAVE_SLOTS.SLOT_1);

// Load from slot 1
const result = await saveSystem.loadGame(SAVE_SLOTS.SLOT_1);
if (result.success) {
  console.log('Loaded floor:', result.data.currentFloor);
}
```

### Auto-Save on Floor Transition

The SaveSystem automatically listens for floor transition events:

```typescript
// In GameScene, when player enters a new floor:
EventBus.emit(EVENTS.FLOOR_ENTER, { floor: 5 });

// The SaveSystem will automatically save to AUTO_SAVE slot
```

### Managing Multiple Slots

```typescript
// Get metadata for all slots
const slots = saveSystem.getAllSlotMetadata();
slots.forEach(slot => {
  if (slot.exists) {
    console.log(`${slot.slotId}: Floor ${slot.currentFloor}`);
  }
});

// Check if a slot has data
if (saveSystem.hasSaveData(SAVE_SLOTS.SLOT_2)) {
  await saveSystem.loadGame(SAVE_SLOTS.SLOT_2);
}

// Delete a save
saveSystem.deleteSave(SAVE_SLOTS.SLOT_3);
```

## API Reference

### SaveSystem Class

#### Constructor

```typescript
constructor(scene?: Phaser.Scene)
```

Creates a new SaveSystem instance. Optional Phaser scene reference.

#### Core Methods

##### `createNewSave(playerState?: Partial<PlayerSaveState>): GameSaveData`

Creates a new save data structure with default values.

**Parameters:**
- `playerState` (optional): Partial player state to override defaults

**Returns:** New GameSaveData object

##### `saveGame(slotId: string): Promise<SaveResult>`

Saves current game state to the specified slot.

**Parameters:**
- `slotId`: Target slot (e.g., `SAVE_SLOTS.SLOT_1`)

**Returns:** Promise resolving to SaveResult with success status and checksum

##### `loadGame(slotId: string): Promise<LoadResult>`

Loads game state from the specified slot.

**Parameters:**
- `slotId`: Source slot

**Returns:** Promise resolving to LoadResult with data and migration status

##### `deleteSave(slotId: string): boolean`

Deletes save data from the specified slot.

**Parameters:**
- `slotId`: Slot to delete

**Returns:** `true` if successful

#### Update Methods

##### `updateSaveData(updates: Partial<GameSaveData>): void`

Updates the current save data with new values.

##### `updatePlayerState(playerState: Partial<PlayerSaveState>): void`

Updates player-specific save data.

##### `updateFloorState(floor: number, floorState: Partial<FloorSaveState>): void`

Updates state for a specific floor.

#### Query Methods

##### `getCurrentSaveData(): GameSaveData | null`

Returns the current save data in memory.

##### `hasSaveData(slotId: string): boolean`

Checks if a slot has save data.

##### `getSlotMetadata(slotId: string): SaveSlotMetadata`

Returns metadata for a specific slot.

##### `getAllSlotMetadata(): SaveSlotMetadata[]`

Returns metadata for all slots.

#### Import/Export

##### `exportSave(slotId: string): string | null`

Exports save data as a JSON string for backup.

##### `importSave(jsonData: string, targetSlotId: string): Promise<SaveResult>`

Imports save data from a JSON string.

#### Maintenance

##### `getStorageStats(): { used: number; available: number; percentage: number }`

Returns storage usage statistics.

##### `clearAllSaveData(): boolean`

Clears all save data (factory reset).

##### `destroy(): void`

Cleans up the save system instance.

### Data Structures

#### GameSaveData

```typescript
interface GameSaveData {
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
```

#### PlayerSaveState

```typescript
interface PlayerSaveState {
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
```

#### SaveSlotMetadata

```typescript
interface SaveSlotMetadata {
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
```

### Constants

#### Save Slots

```typescript
export const SAVE_SLOTS = {
  SLOT_1: 'save_slot_1',
  SLOT_2: 'save_slot_2',
  SLOT_3: 'save_slot_3',
  AUTO_SAVE: 'auto_save',
  AI_SAVE: 'ai_model_save',
} as const;
```

#### Save Version

```typescript
export const SAVE_VERSION = '1.0.0';
```

## Integration Examples

### In GameScene

```typescript
export class GameScene extends Phaser.Scene {
  private saveSystem: SaveSystem;
  
  create() {
    this.saveSystem = getSaveSystem(this);
    
    // Check for auto-save on scene start
    if (this.saveSystem.hasSaveData(SAVE_SLOTS.AUTO_SAVE)) {
      this.loadAutoSave();
    }
  }
  
  private async loadAutoSave() {
    const result = await this.saveSystem.loadGame(SAVE_SLOTS.AUTO_SAVE);
    if (result.success) {
      this.restoreGameState(result.data);
    }
  }
  
  // On player reaching stairs
  private onFloorComplete() {
    this.saveSystem.updateSaveData({
      currentFloor: this.currentFloor + 1,
    });
    // Auto-save will trigger via FLOOR_ENTER event
  }
}
```

### Save Menu UI

```typescript
export class SaveMenuScene extends Phaser.Scene {
  private saveSystem: SaveSystem;
  
  create() {
    this.saveSystem = getSaveSystem();
    this.createSaveSlots();
  }
  
  private createSaveSlots() {
    const slots = this.saveSystem.getAllSlotMetadata();
    
    slots.forEach((slot, index) => {
      const button = this.createSlotButton(slot, index);
      button.on('pointerdown', () => this.onSlotClick(slot));
    });
  }
  
  private async onSlotClick(slot: SaveSlotMetadata) {
    if (slot.exists) {
      // Load existing save
      await this.saveSystem.loadGame(slot.slotId);
      this.scene.start('GameScene');
    } else {
      // Save current game to empty slot
      await this.saveSystem.saveGame(slot.slotId);
    }
  }
}
```

### With AI Training

```typescript
export class AITrainingManager {
  private saveSystem: SaveSystem;
  
  async saveTrainingProgress(
    modelWeights: ArrayBuffer,
    episode: number,
    explorationRate: number
  ) {
    const gameData = this.saveSystem.getCurrentSaveData();
    
    // Save game state
    await this.saveSystem.saveGame(SAVE_SLOTS.SLOT_1);
    
    // Save AI model separately (larger data)
    await this.saveAIModel(modelWeights, {
      episode,
      explorationRate,
      timestamp: Date.now(),
    });
  }
  
  private async saveAIModel(weights: ArrayBuffer, metadata: any) {
    // Use IndexedDB for larger AI model data
    // This is separate from the SaveSystem
  }
}
```

## Best Practices

### 1. Update Save Data Regularly

```typescript
// Good: Update save data after significant events
EventBus.on('enemy:defeated', () => {
  saveSystem.updateSaveData({
    totalKills: saveSystem.getCurrentSaveData().totalKills + 1,
  });
});

// Bad: Only updating on save
await saveSystem.saveGame(SAVE_SLOTS.SLOT_1); // Data might be stale
```

### 2. Handle Save Failures Gracefully

```typescript
const result = await saveSystem.saveGame(SAVE_SLOTS.SLOT_1);
if (!result.success) {
  this.showMessage('Save failed! Please try again.');
  // Optionally retry or save to different slot
}
```

### 3. Use Auto-Save for Safety

```typescript
// Auto-save on important milestones
EventBus.on('boss:defeated', () => {
  saveSystem.updateSaveData({
    score: this.calculateNewScore(),
  });
  // Auto-save will trigger on next floor
});
```

### 4. Check Storage Before Saving

```typescript
const stats = saveSystem.getStorageStats();
if (stats.percentage > 90) {
  this.showMessage('Storage almost full! Consider deleting old saves.');
}
```

### 5. Validate Loaded Data

```typescript
const result = await saveSystem.loadGame(SAVE_SLOTS.SLOT_1);
if (result.success && result.data) {
  // Validate critical fields
  if (result.data.currentFloor < 1 || result.data.currentFloor > 99) {
    console.error('Invalid floor number in save data');
    return;
  }
}
```

## Troubleshooting

### Save Data Not Persisting

1. Check localStorage is available and not full
2. Verify slot ID is correct
3. Check browser privacy settings (some block localStorage)

### Load Returns Corrupted Data

1. Check checksum validation in console
2. Try loading from auto-save slot
3. Use `exportSave()` to inspect raw data

### Version Migration Fails

1. Check the version number in save data
2. Ensure migration path exists in `migrateSaveData()`
3. Manual migration may be needed for major version changes

### Storage Quota Exceeded

1. Check `getStorageStats()` for usage
2. Delete unused save slots
3. Export and remove old saves

## Performance Considerations

- Save operations are asynchronous but typically complete in < 100ms
- Large save data (> 100KB) may cause brief frame drops
- Auto-save is triggered once per floor transition
- Metadata is cached separately for quick slot display

## Security Notes

- Save data is stored in plain text in localStorage
- Checksums detect corruption but not malicious tampering
- For competitive features, consider server-side validation
- Exported saves can be manually edited

## Testing

Run the SaveSystem tests:

```bash
npm test -- SaveSystem.test.ts
```

The test suite covers:
- Save/load operations for all slots
- Data integrity and checksum validation
- Version migration
- Error handling
- Import/export functionality
- Storage management

## Future Enhancements

- [ ] Cloud save synchronization
- [ ] Save file compression
- [ ] Thumbnail generation for save slots
- [ ] Save slot sorting/filtering
- [ ] Automatic backup rotation
- [ ] Save data encryption for competitive integrity
