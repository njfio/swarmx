/**
 * Ninja Dungeon RL - Save Manager
 * 
 * Handles game state persistence using localStorage.
 * Supports multiple save slots with versioning and migration.
 * Includes strict schema validation and sanitization for security.
 * 
 * @module core/save-manager
 */

import { GameSession, SaveData, SaveSlotInfo } from '../types/index';
import { STORAGE_KEYS, SAVE_VERSION } from './config';
import {
  sanitizeGameSession,
  sanitizeString,
  sanitizeNumber,
  isValidSaveData,
  validateSaveDataSchema,
  addChecksum,
  verifyAndRemoveChecksum,
  generateChecksum
} from './security';

// Max number of save slots
const MAX_SAVE_SLOTS = 3;

// Save data schema version for migration support
const CURRENT_VERSION = 1;

/**
 * Serialize game session for storage
 * All values are sanitized before serialization
 */
function serializeSession(session: GameSession): object {
  return {
    id: sanitizeString(session.id),
    seed: sanitizeNumber(session.seed, 0, 2147483647),
    currentLevel: sanitizeNumber(session.currentLevel, 1, 1000),
    player: {
      id: 'player',
      x: sanitizeNumber(session.player.x, -10000, 10000),
      y: sanitizeNumber(session.player.y, -10000, 10000),
      tileX: sanitizeNumber(session.player.tileX, 0, 200),
      tileY: sanitizeNumber(session.player.tileY, 0, 200),
      health: sanitizeNumber(session.player.health, 0, session.player.maxHealth),
      maxHealth: sanitizeNumber(session.player.maxHealth, 1, 10000),
      attackPower: sanitizeNumber(session.player.attackPower, 0, 1000),
      velocityX: sanitizeNumber(session.player.velocityX, -2000, 2000),
      velocityY: sanitizeNumber(session.player.velocityY, -2000, 2000),
      facing: session.player.facing,
      state: sanitizeString(session.player.state),
      comboCount: sanitizeNumber(session.player.comboCount, 0, 3),
      comboTimer: sanitizeNumber(session.player.comboTimer, 0, 10000),
      invincibleTimer: sanitizeNumber(session.player.invincibleTimer, 0, 10000),
      inventory: session.player.inventory.map(slot => ({
        type: sanitizeString(slot.type),
        quantity: sanitizeNumber(slot.quantity, 0, 99),
        maxStack: sanitizeNumber(slot.maxStack, 1, 99)
      })),
      keys: sanitizeNumber(session.player.keys, 0, 99)
    },
    dungeon: {
      seed: sanitizeNumber(session.dungeon.seed, 0, 2147483647),
      width: sanitizeNumber(session.dungeon.width, 21, 201),
      height: sanitizeNumber(session.dungeon.height, 21, 201),
      theme: sanitizeString(session.dungeon.theme),
      tiles: Array.from(session.dungeon.tiles),
      explored: Array.from(session.dungeon.explored),
      rooms: session.dungeon.rooms.map(room => ({
        id: sanitizeNumber(room.id, 0, 100),
        x: sanitizeNumber(room.x, 0, 200),
        y: sanitizeNumber(room.y, 0, 200),
        width: sanitizeNumber(room.width, 3, 30),
        height: sanitizeNumber(room.height, 3, 30),
        type: sanitizeString(room.type),
        connected: Boolean(room.connected)
      })),
      corridors: session.dungeon.corridors.map(corridor => ({
        start: {
          x: sanitizeNumber(corridor.start.x, 0, 200),
          y: sanitizeNumber(corridor.start.y, 0, 200)
        },
        end: {
          x: sanitizeNumber(corridor.end.x, 0, 200),
          y: sanitizeNumber(corridor.end.y, 0, 200)
        },
        width: sanitizeNumber(corridor.width, 1, 5)
      })),
      entryPosition: {
        x: sanitizeNumber(session.dungeon.entryPosition.x, 0, 200),
        y: sanitizeNumber(session.dungeon.entryPosition.y, 0, 200)
      },
      exitPosition: {
        x: sanitizeNumber(session.dungeon.exitPosition.x, 0, 200),
        y: sanitizeNumber(session.dungeon.exitPosition.y, 0, 200)
      },
      spawnPoints: session.dungeon.spawnPoints.map(p => ({
        x: sanitizeNumber(p.x, 0, 200),
        y: sanitizeNumber(p.y, 0, 200)
      })),
      lootPoints: session.dungeon.lootPoints.map(p => ({
        x: sanitizeNumber(p.x, 0, 200),
        y: sanitizeNumber(p.y, 0, 200)
      }))
    },
    enemies: Array.from(session.enemies.entries()).map(([id, enemy]) => [
      sanitizeString(id),
      {
        id: sanitizeString(enemy.id),
        type: sanitizeString(enemy.type),
        x: sanitizeNumber(enemy.x, -10000, 10000),
        y: sanitizeNumber(enemy.y, -10000, 10000),
        tileX: sanitizeNumber(enemy.tileX, 0, 200),
        tileY: sanitizeNumber(enemy.tileY, 0, 200),
        health: sanitizeNumber(enemy.health, 0, enemy.maxHealth),
        maxHealth: sanitizeNumber(enemy.maxHealth, 1, 10000),
        attackPower: sanitizeNumber(enemy.attackPower, 0, 1000),
        state: sanitizeString(enemy.state),
        facing: enemy.facing,
        velocityX: sanitizeNumber(enemy.velocityX, -1000, 1000),
        velocityY: sanitizeNumber(enemy.velocityY, -1000, 1000),
        patrolPath: enemy.patrolPath,
        patrolIndex: sanitizeNumber(enemy.patrolIndex, 0, 20),
        stateTimer: sanitizeNumber(enemy.stateTimer, 0, 60000),
        lastAttackTime: sanitizeNumber(enemy.lastAttackTime, 0, Date.now()),
        attackCooldown: sanitizeNumber(enemy.attackCooldown, 100, 10000),
        aggroRange: sanitizeNumber(enemy.aggroRange, 1, 20),
        attackRange: sanitizeNumber(enemy.attackRange, 0.5, 20)
      }
    ]),
    items: Array.from(session.items.entries()).map(([id, item]) => [
      sanitizeString(id),
      {
        id: sanitizeString(item.id),
        type: sanitizeString(item.type),
        x: sanitizeNumber(item.x, -10000, 10000),
        y: sanitizeNumber(item.y, -10000, 10000),
        active: Boolean(item.active),
        despawnTimer: sanitizeNumber(item.despawnTimer, 0, 60000)
      }
    ]),
    difficulty: sanitizeString(session.difficulty),
    theme: sanitizeString(session.theme),
    timestamp: sanitizeNumber(session.timestamp, 0, Date.now() + 86400000),
    paused: false,
    gameOver: Boolean(session.gameOver)
  };
}

/**
 * Deserialize game session from storage
 * Includes strict schema validation before restoration
 */
function deserializeSession(data: unknown): GameSession | null {
  // Use security module to validate and sanitize the entire session
  const sanitized = sanitizeGameSession(data);
  
  if (!sanitized) {
    console.error('[Load] Session data failed validation');
    return null;
  }
  
  return sanitized;
}

/**
 * Save game session to a slot
 * 
 * @param session Game session to save
 * @param slot Save slot number (0-2)
 * @returns Success status
 */
export function saveGame(session: GameSession, slot: number = 0): boolean {
  if (slot < 0 || slot >= MAX_SAVE_SLOTS) {
    console.error(`[Save] Invalid save slot: ${slot}`);
    return false;
  }

  try {
    // Serialize with sanitization
    const serializedSession = serializeSession(session);
    
    const saveData: SaveData = {
      version: CURRENT_VERSION,
      session: serializedSession as any,
      settings: {
        musicVolume: 0.5,
        sfxVolume: 0.7,
        showFPS: false,
        showDebug: false,
        difficulty: session.difficulty,
        theme: session.theme,
        aiMode: false,
        controls: {
          keyboard: {
            left: ['ArrowLeft', 'KeyA'],
            right: ['ArrowRight', 'KeyD'],
            jump: ['ArrowUp', 'KeyW', 'Space'],
            attack: ['KeyJ', 'KeyZ'],
            special: ['KeyK', 'KeyX'],
            useItem: ['KeyI', 'KeyC'],
            pause: ['Escape', 'KeyP']
          },
          gamepad: { left: 14, right: 15, jump: 0, attack: 2, special: 3 }
        }
      },
      playTime: Date.now() - session.timestamp,
      timestamp: Date.now()
    };

    // Add checksum for integrity verification
    const saveDataWithChecksum = addChecksum(saveData);
    
    const key = `${STORAGE_KEYS.SAVE_PREFIX}${slot}`;
    localStorage.setItem(key, JSON.stringify(saveDataWithChecksum));

    // Update slot metadata
    updateSlotMetadata(slot, session);

    console.log(`[Save] Game saved to slot ${slot}`);
    return true;
  } catch (error) {
    console.error('[Save] Failed to save game:', error);
    return false;
  }
}

/**
 * Load game session from a slot
 * Includes strict validation and checksum verification
 * 
 * @param slot Save slot number (0-2)
 * @returns Game session or null if not found/corrupted
 */
export function loadGame(slot: number = 0): GameSession | null {
  if (slot < 0 || slot >= MAX_SAVE_SLOTS) {
    console.error(`[Load] Invalid save slot: ${slot}`);
    return null;
  }

  try {
    const key = `${STORAGE_KEYS.SAVE_PREFIX}${slot}`;
    const dataStr = localStorage.getItem(key);

    if (!dataStr) {
      console.log(`[Load] No save found in slot ${slot}`);
      return null;
    }

    // Parse with try-catch for JSON safety
    let parsedData: unknown;
    try {
      parsedData = JSON.parse(dataStr);
    } catch (parseError) {
      console.error('[Load] JSON parse failed, clearing corrupted save:', parseError);
      localStorage.removeItem(key);
      return null;
    }

    // Verify checksum for data integrity
    const { data: saveData, valid: checksumValid } = verifyAndRemoveChecksum(parsedData as any);
    
    if (!checksumValid) {
      console.warn('[Load] Save data checksum mismatch - data may be corrupted');
      // Continue with validation but warn user
    }

    // Strict schema validation
    const validation = validateSaveDataSchema(saveData);
    
    if (!validation.valid) {
      console.error('[Load] Save data schema validation failed:', validation.errors);
      localStorage.removeItem(key);
      return null;
    }

    // Check for required SaveData fields
    if (!isValidSaveData(saveData)) {
      console.error('[Load] Save data structure invalid');
      localStorage.removeItem(key);
      return null;
    }

    // Version check and migration
    const typedSaveData = saveData as SaveData;
    if (typedSaveData.version > CURRENT_VERSION) {
      console.warn(`[Load] Save data version ${typedSaveData.version} is newer than supported ${CURRENT_VERSION}`);
      return null;
    }

    if (typedSaveData.version < CURRENT_VERSION) {
      console.log('[Load] Migrating save data from version', typedSaveData.version);
      // Migration logic would go here
    }

    // Deserialize with full sanitization
    const session = deserializeSession(typedSaveData.session);
    
    if (!session) {
      console.error('[Load] Failed to deserialize session data');
      localStorage.removeItem(key);
      return null;
    }

    console.log(`[Load] Game loaded from slot ${slot}`);
    return session;
  } catch (error) {
    console.error('[Load] Failed to load game:', error);
    // Clear corrupted save
    try {
      const key = `${STORAGE_KEYS.SAVE_PREFIX}${slot}`;
      localStorage.removeItem(key);
    } catch {
      // Silent fail on cleanup
    }
    return null;
  }
}

/**
 * Delete save in a slot
 * 
 * @param slot Save slot number (0-2)
 */
export function deleteSave(slot: number): void {
  if (slot < 0 || slot >= MAX_SAVE_SLOTS) return;

  const key = `${STORAGE_KEYS.SAVE_PREFIX}${slot}`;
  localStorage.removeItem(key);
  removeSlotMetadata(slot);
  console.log(`[Save] Deleted save in slot ${slot}`);
}

/**
 * Get metadata for all save slots
 * 
 * @returns Map of slot number to save info
 */
export function getSaveSlotMetadata(): Map<number, SaveSlotInfo> {
  const metadata = new Map<number, SaveSlotInfo>();

  try {
    const metadataStr = localStorage.getItem('ninja_dungeon_save_metadata');
    if (!metadataStr) return metadata;

    // Parse with validation
    let data: unknown;
    try {
      data = JSON.parse(metadataStr);
    } catch {
      console.warn('[Save] Metadata JSON parse failed');
      return metadata;
    }

    if (typeof data !== 'object' || data === null) {
      return metadata;
    }

    for (const [slot, info] of Object.entries(data)) {
      const slotNum = parseInt(slot);
      if (isNaN(slotNum) || slotNum < 0 || slotNum >= MAX_SAVE_SLOTS) {
        continue;
      }
      
      if (typeof info === 'object' && info !== null) {
        const infoObj = info as Record<string, unknown>;
        metadata.set(slotNum, {
          slot: slotNum,
          timestamp: sanitizeNumber(infoObj.timestamp as number, 0, Date.now() + 86400000),
          level: sanitizeNumber(infoObj.level as number, 1, 1000),
          playerHealth: sanitizeNumber(infoObj.playerHealth as number, 0, 10000),
          playTime: sanitizeNumber(infoObj.playTime as number, 0, 86400000),
          exists: true
        });
      }
    }
  } catch (error) {
    console.warn('[Save] Failed to load metadata:', error);
  }

  return metadata;
}

/**
 * Check if a save slot has data
 * 
 * @param slot Save slot number
 * @returns Whether slot has save data
 */
export function hasSave(slot: number): boolean {
  const key = `${STORAGE_KEYS.SAVE_PREFIX}${slot}`;
  return localStorage.getItem(key) !== null;
}

/**
 * Get available save slots
 * 
 * @returns Array of slot numbers with save data
 */
export function getAvailableSlots(): number[] {
  const slots: number[] = [];
  for (let i = 0; i < MAX_SAVE_SLOTS; i++) {
    if (hasSave(i)) {
      slots.push(i);
    }
  }
  return slots;
}

/**
 * Update slot metadata after save
 */
function updateSlotMetadata(slot: number, session: GameSession): void {
  try {
    const metadataStr = localStorage.getItem('ninja_dungeon_save_metadata');
    let metadata: Record<string, unknown> = {};
    
    if (metadataStr) {
      try {
        metadata = JSON.parse(metadataStr);
        if (typeof metadata !== 'object' || metadata === null) {
          metadata = {};
        }
      } catch {
        metadata = {};
      }
    }

    metadata[slot] = {
      slot: sanitizeNumber(slot, 0, MAX_SAVE_SLOTS - 1),
      timestamp: Date.now(),
      level: sanitizeNumber(session.currentLevel, 1, 1000),
      playerHealth: sanitizeNumber(session.player.health, 0, session.player.maxHealth),
      playTime: Date.now() - session.timestamp
    };

    localStorage.setItem('ninja_dungeon_save_metadata', JSON.stringify(metadata));
  } catch (error) {
    console.warn('[Save] Failed to update metadata:', error);
  }
}

/**
 * Remove slot metadata after delete
 */
function removeSlotMetadata(slot: number): void {
  try {
    const metadataStr = localStorage.getItem('ninja_dungeon_save_metadata');
    if (!metadataStr) return;

    let metadata: Record<string, unknown>;
    try {
      metadata = JSON.parse(metadataStr);
      if (typeof metadata !== 'object' || metadata === null) {
        return;
      }
    } catch {
      return;
    }

    delete metadata[slot];
    localStorage.setItem('ninja_dungeon_save_metadata', JSON.stringify(metadata));
  } catch (error) {
    console.warn('[Save] Failed to remove metadata:', error);
  }
}

/**
 * Export all save data as JSON
 * 
 * @returns JSON string of all saves
 */
export function exportAllSaves(): string {
  const exports: Record<string, unknown> = {};

  for (let i = 0; i < MAX_SAVE_SLOTS; i++) {
    const key = `${STORAGE_KEYS.SAVE_PREFIX}${i}`;
    const data = localStorage.getItem(key);
    if (data) {
      try {
        exports[`slot_${i}`] = JSON.parse(data);
      } catch {
        console.warn(`[Export] Failed to parse slot ${i}`);
      }
    }
  }

  return JSON.stringify(exports, null, 2);
}

/**
 * Import save data from JSON
 * Includes validation and sanitization of imported data
 * 
 * @param jsonStr JSON string of save data
 * @returns Success status
 */
export function importSaves(jsonStr: string): boolean {
  try {
    let imports: unknown;
    try {
      imports = JSON.parse(jsonStr);
    } catch {
      console.error('[Import] Invalid JSON');
      return false;
    }

    if (typeof imports !== 'object' || imports === null) {
      console.error('[Import] Import data is not an object');
      return false;
    }

    let successCount = 0;
    
    for (const [key, data] of Object.entries(imports)) {
      // Validate slot key format
      if (!key.startsWith('slot_')) {
        continue;
      }
      
      const slot = parseInt(key.replace('slot_', ''));
      if (isNaN(slot) || slot < 0 || slot >= MAX_SAVE_SLOTS) {
        console.warn(`[Import] Invalid slot number: ${key}`);
        continue;
      }

      // Validate save data structure
      if (!isValidSaveData(data)) {
        console.warn(`[Import] Invalid save data for slot ${slot}`);
        continue;
      }

      // Re-add checksum for integrity
      const dataWithChecksum = addChecksum(data as object);
      
      localStorage.setItem(
        `${STORAGE_KEYS.SAVE_PREFIX}${slot}`,
        JSON.stringify(dataWithChecksum)
      );
      
      successCount++;
    }

    console.log(`[Import] Imported ${successCount} saves successfully`);
    return successCount > 0;
  } catch (error) {
    console.error('[Import] Failed to import saves:', error);
    return false;
  }
}

/**
 * Clear all save data (for security/privacy)
 * 
 * @param confirmSafetyString - Must be 'DELETE_ALL_SAVES' to confirm
 */
export function clearAllSaveData(confirmSafetyString: string): boolean {
  if (confirmSafetyString !== 'DELETE_ALL_SAVES') {
    console.error('[Clear] Safety confirmation failed');
    return false;
  }

  try {
    for (let i = 0; i < MAX_SAVE_SLOTS; i++) {
      const key = `${STORAGE_KEYS.SAVE_PREFIX}${i}`;
      localStorage.removeItem(key);
    }
    localStorage.removeItem('ninja_dungeon_save_metadata');
    console.log('[Clear] All save data cleared');
    return true;
  } catch (error) {
    console.error('[Clear] Failed to clear save data:', error);
    return false;
  }
}

export type { SaveData, SaveSlotInfo };
