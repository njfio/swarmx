/**
 * Ninja Dungeon RL - Save Manager
 * 
 * Handles game state persistence using localStorage.
 * Supports multiple save slots with versioning and migration.
 * 
 * @module core/save-manager
 */

import { GameSession, SaveData, SaveSlotInfo } from '../types/index';
import { STORAGE_KEYS, SAVE_VERSION } from './config';

// Max number of save slots
const MAX_SAVE_SLOTS = 3;

// Save data schema version for migration support
const CURRENT_VERSION = 1;

/**
 * Serialize game session for storage
 */
function serializeSession(session: GameSession): object {
  return {
    id: session.id,
    seed: session.seed,
    currentLevel: session.currentLevel,
    player: {
      id: session.player.id,
      x: session.player.x,
      y: session.player.y,
      tileX: session.player.tileX,
      tileY: session.player.tileY,
      health: session.player.health,
      maxHealth: session.player.maxHealth,
      attackPower: session.player.attackPower,
      velocityX: session.player.velocityX,
      velocityY: session.player.velocityY,
      facing: session.player.facing,
      state: session.player.state,
      comboCount: session.player.comboCount,
      comboTimer: session.player.comboTimer,
      invincibleTimer: session.player.invincibleTimer,
      inventory: session.player.inventory,
      keys: session.player.keys
    },
    dungeon: {
      seed: session.dungeon.seed,
      width: session.dungeon.width,
      height: session.dungeon.height,
      theme: session.dungeon.theme,
      tiles: Array.from(session.dungeon.tiles),
      explored: Array.from(session.dungeon.explored),
      rooms: session.dungeon.rooms,
      corridors: session.dungeon.corridors,
      entryPosition: session.dungeon.entryPosition,
      exitPosition: session.dungeon.exitPosition,
      spawnPoints: session.dungeon.spawnPoints,
      lootPoints: session.dungeon.lootPoints
    },
    enemies: Array.from(session.enemies.entries()),
    items: Array.from(session.items.entries()),
    difficulty: session.difficulty,
    theme: session.theme,
    timestamp: session.timestamp
  };
}

/**
 * Deserialize game session from storage
 */
function deserializeSession(data: any): GameSession {
  return {
    id: data.id,
    seed: data.seed,
    currentLevel: data.currentLevel,
    player: {
      ...data.player,
      active: true
    },
    dungeon: {
      ...data.dungeon,
      tiles: new Uint8Array(data.dungeon.tiles),
      explored: new Uint8Array(data.dungeon.explored),
      collisionMap: new Uint8Array(data.dungeon.width * data.dungeon.height)
    },
    enemies: new Map(data.enemies),
    items: new Map(data.items),
    aiAgent: null,
    difficulty: data.difficulty,
    theme: data.theme,
    timestamp: data.timestamp,
    paused: false,
    gameOver: false
  };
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
    const saveData: SaveData = {
      version: CURRENT_VERSION,
      session: serializeSession(session) as any,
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
      playTime: Date.now() - session.timestamp
    };

    const key = `${STORAGE_KEYS.SAVE_PREFIX}${slot}`;
    localStorage.setItem(key, JSON.stringify(saveData));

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
 * 
 * @param slot Save slot number (0-2)
 * @returns Game session or null if not found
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

    const saveData: SaveData = JSON.parse(dataStr);

    // Version check and migration
    if (saveData.version < CURRENT_VERSION) {
      console.log('[Load] Migrating save data...');
      // Migration logic would go here
    }

    const session = deserializeSession(saveData.session);
    console.log(`[Load] Game loaded from slot ${slot}`);
    return session;
  } catch (error) {
    console.error('[Load] Failed to load game:', error);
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

    const data = JSON.parse(metadataStr);
    for (const [slot, info] of Object.entries(data)) {
      metadata.set(parseInt(slot), info as SaveSlotInfo);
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
    const metadata = metadataStr ? JSON.parse(metadataStr) : {};

    metadata[slot] = {
      slot,
      timestamp: Date.now(),
      level: session.currentLevel,
      playerHealth: session.player.health,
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

    const metadata = JSON.parse(metadataStr);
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
  const exports: Record<string, any> = {};

  for (let i = 0; i < MAX_SAVE_SLOTS; i++) {
    const key = `${STORAGE_KEYS.SAVE_PREFIX}${i}`;
    const data = localStorage.getItem(key);
    if (data) {
      exports[`slot_${i}`] = JSON.parse(data);
    }
  }

  return JSON.stringify(exports, null, 2);
}

/**
 * Import save data from JSON
 * 
 * @param jsonStr JSON string of save data
 * @returns Success status
 */
export function importSaves(jsonStr: string): boolean {
  try {
    const imports = JSON.parse(jsonStr);

    for (const [key, data] of Object.entries(imports)) {
      const slot = parseInt(key.replace('slot_', ''));
      if (slot >= 0 && slot < MAX_SAVE_SLOTS) {
        localStorage.setItem(
          `${STORAGE_KEYS.SAVE_PREFIX}${slot}`,
          JSON.stringify(data)
        );
      }
    }

    console.log('[Save] Imported saves successfully');
    return true;
  } catch (error) {
    console.error('[Save] Failed to import saves:', error);
    return false;
  }
}

export type { SaveData, SaveSlotInfo };
