/**
 * Ninja Dungeon RL - Security Validation Utilities
 * 
 * Provides sanitization and validation functions for all data
 * loaded from localStorage to prevent XSS and data corruption.
 * 
 * @module core/security
 */

import { GameSession, SaveData, PlayerState, EnemyState, ItemState, DungeonState } from '../types/index';

// ============================================
// String Sanitization
// ============================================

/**
 * Sanitize a string for safe storage and display
 * Uses JSON.stringify to escape special characters and prevent XSS
 * 
 * @param value - String to sanitize
 * @returns Sanitized string safe for storage and rendering
 */
export function sanitizeString(value: string): string {
  if (typeof value !== 'string') {
    return '';
  }
  // JSON.stringify escapes quotes, backslashes, and control characters
  const escaped = JSON.stringify(value);
  // Remove surrounding quotes added by stringify
  // Handle single quotes and forward slashes that JSON.stringify doesn't escape
  return escaped.slice(1, -1)
    .replace(/\//g, '\\/')
    .replace(/'/g, "\\'");
}

/**
 * Sanitize a number within specified bounds
 * Handles NaN, Infinity, and clamps to valid range
 * 
 * @param value - Number to sanitize
 * @param min - Minimum allowed value
 * @param max - Maximum allowed value
 * @returns Sanitized number within bounds
 */
export function sanitizeNumber(value: number, min: number, max: number): number {
  // Handle NaN and Infinity
  if (!Number.isFinite(value)) {
    return min;
  }
  // Round to integer and clamp
  return Math.min(max, Math.max(min, Math.round(value)));
}

/**
 * Sanitize a float number within specified bounds
 * Preserves decimal precision while clamping
 * 
 * @param value - Number to sanitize
 * @param min - Minimum allowed value
 * @param max - Maximum allowed value
 * @param decimals - Decimal places to preserve (default: 4)
 * @returns Sanitized float within bounds
 */
export function sanitizeFloat(value: number, min: number, max: number, decimals: number = 4): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  const clamped = Math.min(max, Math.max(min, value));
  const multiplier = Math.pow(10, decimals);
  return Math.round(clamped * multiplier) / multiplier;
}

/**
 * Sanitize a boolean value
 * 
 * @param value - Value to convert to boolean
 * @returns Boolean value
 */
export function sanitizeBoolean(value: unknown): boolean {
  return Boolean(value);
}

/**
 * Sanitize an array with element validation
 * 
 * @param value - Array to sanitize
 * @param elementValidator - Function to validate each element
 * @param maxLength - Maximum array length (default: 1000)
 * @returns Sanitized array
 */
export function sanitizeArray<T>(
  value: unknown,
  elementValidator: (el: unknown) => T,
  maxLength: number = 1000
): T[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.slice(0, maxLength).map(elementValidator);
}

// ============================================
// Data Validation
// ============================================

/**
 * Check if a value is a valid Point object
 */
export function isValidPoint(value: unknown): value is { x: number; y: number } {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return typeof obj.x === 'number' && typeof obj.y === 'number' && 
         Number.isFinite(obj.x) && Number.isFinite(obj.y);
}

/**
 * Validate and sanitize a Point
 */
export function sanitizePoint(value: unknown): { x: number; y: number } {
  if (!isValidPoint(value)) {
    return { x: 0, y: 0 };
  }
  return {
    x: Math.round(sanitizeNumber(value.x, -10000, 10000)),
    y: Math.round(sanitizeNumber(value.y, -10000, 10000))
  };
}

/**
 * Validate and sanitize a PlayerState
 */
export function sanitizePlayerState(player: unknown): PlayerState | null {
  if (typeof player !== 'object' || player === null) {
    return null;
  }
  
  const p = player as Record<string, unknown>;
  
  // Validate required fields
  if (typeof p.id !== 'string' || p.id !== 'player') {
    return null;
  }
  
  return {
    id: 'player',
    x: sanitizeNumber(p.x as number, -10000, 10000),
    y: sanitizeNumber(p.y as number, -10000, 10000),
    tileX: sanitizeNumber(p.tileX as number, 0, 200),
    tileY: sanitizeNumber(p.tileY as number, 0, 200),
    health: Math.min(sanitizeNumber(p.health as number, 0, 10000), 
                    sanitizeNumber(p.maxHealth as number, 1, 10000)),
    maxHealth: sanitizeNumber(p.maxHealth as number, 1, 10000),
    attackPower: sanitizeNumber(p.attackPower as number, 0, 1000),
    velocityX: sanitizeFloat(p.velocityX as number, -2000, 2000),
    velocityY: sanitizeFloat(p.velocityY as number, -2000, 2000),
    facing: (p.facing === -1 || p.facing === 1) ? p.facing as -1 | 1 : 1,
    state: typeof p.state === 'string' ? sanitizeString(p.state) : 'IDLE',
    comboCount: sanitizeNumber(p.comboCount as number, 0, 3),
    comboTimer: sanitizeNumber(p.comboTimer as number, 0, 10000),
    invincibleTimer: sanitizeNumber(p.invincibleTimer as number, 0, 10000),
    inventory: sanitizeArray(p.inventory, sanitizeInventorySlot, 20),
    keys: sanitizeNumber(p.keys as number, 0, 99),
    active: true
  };
}

/**
 * Validate and sanitize an InventorySlot
 */
export function sanitizeInventorySlot(slot: unknown): { type: string; quantity: number; maxStack: number } {
  if (typeof slot !== 'object' || slot === null) {
    return { type: 'HEALTH_POTION', quantity: 0, maxStack: 5 };
  }
  
  const s = slot as Record<string, unknown>;
  const validTypes = ['HEALTH_POTION', 'POWER_UP', 'KEY', 'SPEED_BOOST', 'EXTRA_LIFE'];
  
  return {
    type: validTypes.includes(s.type as string) ? s.type as string : 'HEALTH_POTION',
    quantity: sanitizeNumber(s.quantity as number, 0, 99),
    maxStack: sanitizeNumber(s.maxStack as number, 1, 99)
  };
}

/**
 * Validate and sanitize an EnemyState
 */
export function sanitizeEnemyState(enemy: unknown): EnemyState | null {
  if (typeof enemy !== 'object' || enemy === null) {
    return null;
  }
  
  const e = enemy as Record<string, unknown>;
  const validTypes = ['SOLDIER', 'ARCHER', 'BOSS'];
  const validStates = ['IDLE', 'PATROL', 'CHASE', 'ATTACK', 'HURT', 'DEAD'];
  
  return {
    id: typeof e.id === 'string' ? sanitizeString(e.id) : generateUUID(),
    type: validTypes.includes(e.type as string) ? e.type as string : 'SOLDIER',
    x: sanitizeNumber(e.x as number, -10000, 10000),
    y: sanitizeNumber(e.y as number, -10000, 10000),
    tileX: sanitizeNumber(e.tileX as number, 0, 200),
    tileY: sanitizeNumber(e.tileY as number, 0, 200),
    health: sanitizeNumber(e.health as number, 0, 10000),
    maxHealth: sanitizeNumber(e.maxHealth as number, 1, 10000),
    attackPower: sanitizeNumber(e.attackPower as number, 0, 1000),
    state: validStates.includes(e.state as string) ? e.state as string : 'IDLE',
    facing: (e.facing === -1 || e.facing === 1) ? e.facing as -1 | 1 : -1,
    velocityX: sanitizeFloat(e.velocityX as number, -1000, 1000),
    velocityY: sanitizeFloat(e.velocityY as number, -1000, 1000),
    patrolPath: sanitizeArray(e.patrolPath, sanitizePoint, 20),
    patrolIndex: sanitizeNumber(e.patrolIndex as number, 0, 20),
    stateTimer: sanitizeNumber(e.stateTimer as number, 0, 60000),
    lastAttackTime: sanitizeNumber(e.lastAttackTime as number, 0, Date.now()),
    attackCooldown: sanitizeNumber(e.attackCooldown as number, 100, 10000),
    aggroRange: sanitizeNumber(e.aggroRange as number, 1, 20),
    attackRange: sanitizeFloat(e.attackRange as number, 0.5, 20)
  };
}

/**
 * Generate a UUID v4 string
 * Fallback for environments without crypto.randomUUID()
 */
function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  
  // Fallback UUID v4 generation
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

/**
 * Validate and sanitize an ItemState
 */
export function sanitizeItemState(item: unknown): ItemState | null {
  if (typeof item !== 'object' || item === null) {
    return null;
  }
  
  const i = item as Record<string, unknown>;
  const validTypes = ['HEALTH_POTION', 'POWER_UP', 'KEY', 'SPEED_BOOST', 'EXTRA_LIFE'];
  
  return {
    id: typeof i.id === 'string' ? sanitizeString(i.id) : crypto.randomUUID(),
    type: validTypes.includes(i.type as string) ? i.type as string : 'HEALTH_POTION',
    x: sanitizeNumber(i.x as number, -10000, 10000),
    y: sanitizeNumber(i.y as number, -10000, 10000),
    active: sanitizeBoolean(i.active),
    despawnTimer: sanitizeNumber(i.despawnTimer as number, 0, 60000)
  };
}

/**
 * Validate and sanitize a DungeonState
 */
export function sanitizeDungeonState(dungeon: unknown): DungeonState | null {
  if (typeof dungeon !== 'object' || dungeon === null) {
    return null;
  }
  
  const d = dungeon as Record<string, unknown>;
  const validThemes = ['CAVE', 'TEMPLE', 'FORTRESS'];
  
  // Validate dimensions
  const width = sanitizeNumber(d.width as number, 21, 201);
  const height = sanitizeNumber(d.height as number, 21, 201);
  
  // Ensure odd dimensions for proper maze generation
  const safeWidth = width % 2 === 0 ? width + 1 : width;
  const safeHeight = height % 2 === 0 ? height + 1 : height;
  
  return {
    seed: sanitizeNumber(d.seed as number, 0, 2147483647),
    width: safeWidth,
    height: safeHeight,
    theme: validThemes.includes(d.theme as string) ? d.theme as string : 'CAVE',
    tiles: sanitizeTileArray(d.tiles as number[], safeWidth * safeHeight),
    explored: sanitizeTileArray(d.explored as number[], safeWidth * safeHeight),
    collisionMap: new Uint8Array(safeWidth * safeHeight),
    rooms: sanitizeArray(d.rooms, sanitizeRoom, 50),
    corridors: sanitizeArray(d.corridors, sanitizeCorridor, 100),
    entryPosition: sanitizePoint(d.entryPosition),
    exitPosition: sanitizePoint(d.exitPosition),
    spawnPoints: sanitizeArray(d.spawnPoints, sanitizePoint, 50),
    lootPoints: sanitizeArray(d.lootPoints, sanitizePoint, 50)
  };
}

/**
 * Sanitize a tile array
 */
function sanitizeTileArray(tiles: unknown, expectedLength: number): Uint8Array {
  if (!Array.isArray(tiles)) {
    return new Uint8Array(expectedLength);
  }
  
  const result = new Uint8Array(expectedLength);
  for (let i = 0; i < Math.min(tiles.length, expectedLength); i++) {
    result[i] = sanitizeNumber(tiles[i] as number, 0, 9) & 0xFF;
  }
  return result;
}

/**
 * Validate and sanitize a Room
 */
function sanitizeRoom(room: unknown): { id: number; x: number; y: number; width: number; height: number; type: string; connected: boolean } {
  if (typeof room !== 'object' || room === null) {
    return { id: 0, x: 0, y: 0, width: 5, height: 5, type: 'NORMAL', connected: false };
  }
  
  const r = room as Record<string, unknown>;
  const validTypes = ['START', 'NORMAL', 'TREASURE', 'BOSS', 'SECRET'];
  
  return {
    id: sanitizeNumber(r.id as number, 0, 100),
    x: sanitizeNumber(r.x as number, 0, 200),
    y: sanitizeNumber(r.y as number, 0, 200),
    width: sanitizeNumber(r.width as number, 3, 30),
    height: sanitizeNumber(r.height as number, 3, 30),
    type: validTypes.includes(r.type as string) ? r.type as string : 'NORMAL',
    connected: sanitizeBoolean(r.connected)
  };
}

/**
 * Validate and sanitize a Corridor
 */
function sanitizeCorridor(corridor: unknown): { start: { x: number; y: number }; end: { x: number; y: number }; width: number } {
  if (typeof corridor !== 'object' || corridor === null) {
    return { start: { x: 0, y: 0 }, end: { x: 0, y: 0 }, width: 1 };
  }
  
  const c = corridor as Record<string, unknown>;
  
  return {
    start: sanitizePoint(c.start),
    end: sanitizePoint(c.end),
    width: sanitizeNumber(c.width as number, 1, 5)
  };
}

/**
 * Validate and sanitize a GameSession
 */
export function sanitizeGameSession(session: unknown): GameSession | null {
  if (typeof session !== 'object' || session === null) {
    return null;
  }
  
  const s = session as Record<string, unknown>;
  
  // Validate player state
  const player = sanitizePlayerState(s.player);
  if (!player) {
    return null;
  }
  
  // Validate dungeon state
  const dungeon = sanitizeDungeonState(s.dungeon);
  if (!dungeon) {
    return null;
  }
  
  const validDifficulties = ['EASY', 'NORMAL', 'HARD'];
  const validThemes = ['CAVE', 'TEMPLE', 'FORTRESS'];
  
  return {
    id: typeof s.id === 'string' ? sanitizeString(s.id) : crypto.randomUUID(),
    seed: sanitizeNumber(s.seed as number, 0, 2147483647),
    currentLevel: sanitizeNumber(s.currentLevel as number, 1, 1000),
    player,
    dungeon,
    enemies: sanitizeMap(s.enemies, sanitizeEnemyState),
    items: sanitizeMap(s.items, sanitizeItemState),
    aiAgent: null,
    difficulty: validDifficulties.includes(s.difficulty as string) ? s.difficulty as string : 'NORMAL',
    theme: validThemes.includes(s.theme as string) ? s.theme as string : 'CAVE',
    timestamp: sanitizeNumber(s.timestamp as number, 0, Date.now() + 86400000),
    paused: false,
    gameOver: sanitizeBoolean(s.gameOver)
  };
}

/**
 * Sanitize a Map structure (for enemies/items)
 */
function sanitizeMap<T>(
  value: unknown,
  valueSanitizer: (v: unknown) => T | null
): Map<string, T> {
  const result = new Map<string, T>();
  
  if (Array.isArray(value)) {
    // Handle array format [key, value][]
    for (const entry of value.slice(0, 100)) {
      if (Array.isArray(entry) && entry.length === 2) {
        const sanitized = valueSanitizer(entry[1]);
        if (sanitized !== null) {
          result.set(String(entry[0]), sanitized);
        }
      }
    }
  } else if (value instanceof Map) {
    // Handle Map format
    for (const [key, val] of value.entries()) {
      const sanitized = valueSanitizer(val);
      if (sanitized !== null) {
        result.set(String(key), sanitized);
      }
    }
  }
  
  return result;
}

/**
 * Validate complete SaveData structure
 */
export function isValidSaveData(data: unknown): data is SaveData {
  if (typeof data !== 'object' || data === null) {
    return false;
  }
  
  const obj = data as Record<string, unknown>;
  
  return (
    typeof obj.version === 'number' &&
    typeof obj.session === 'object' &&
    obj.session !== null &&
    typeof obj.timestamp === 'number'
  );
}

/**
 * Strict schema validation for SaveData
 */
export function validateSaveDataSchema(data: unknown): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  
  if (typeof data !== 'object' || data === null) {
    return { valid: false, errors: ['Save data is not an object'] };
  }
  
  const obj = data as Record<string, unknown>;
  
  // Check required fields
  if (typeof obj.version !== 'number') {
    errors.push('Missing or invalid version field');
  }
  
  if (typeof obj.session !== 'object' || obj.session === null) {
    errors.push('Missing or invalid session field');
  }
  
  if (typeof obj.timestamp !== 'number') {
    errors.push('Missing or invalid timestamp field');
  }
  
  // Validate session structure
  if (obj.session && typeof obj.session === 'object') {
    const session = obj.session as Record<string, unknown>;
    
    if (typeof session.id !== 'string') {
      errors.push('Session missing id field');
    }
    
    if (typeof session.seed !== 'number') {
      errors.push('Session missing seed field');
    }
    
    if (typeof session.currentLevel !== 'number') {
      errors.push('Session missing currentLevel field');
    }
    
    if (typeof session.player !== 'object' || session.player === null) {
      errors.push('Session missing player field');
    }
    
    if (typeof session.dungeon !== 'object' || session.dungeon === null) {
      errors.push('Session missing dungeon field');
    }
  }
  
  return { valid: errors.length === 0, errors };
}

// ============================================
// Checksum for Data Integrity
// ============================================

/**
 * Generate a simple checksum for save data integrity
 * Uses a basic hash function for client-side validation
 * 
 * @param data - Data to generate checksum for
 * @returns Checksum string
 */
export function generateChecksum(data: object): string {
  const json = JSON.stringify(data);
  let hash = 0;
  
  for (let i = 0; i < json.length; i++) {
    const char = json.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32-bit integer
  }
  
  return hash.toString(16).padStart(8, '0');
}

/**
 * Verify checksum of save data
 * 
 * @param data - Data to verify
 * @param expectedChecksum - Expected checksum
 * @returns Whether checksum matches
 */
export function verifyChecksum(data: object, expectedChecksum: string): boolean {
  const actualChecksum = generateChecksum(data);
  return actualChecksum === expectedChecksum;
}

/**
 * Add checksum to save data
 */
export function addChecksum<T extends object>(data: T): T & { checksum: string } {
  const checksum = generateChecksum(data);
  return { ...data, checksum };
}

/**
 * Verify and remove checksum from save data
 */
export function verifyAndRemoveChecksum<T extends { checksum?: string }>(
  data: T
): { data: Omit<T, 'checksum'>; valid: boolean } {
  const { checksum, ...rest } = data;
  
  if (!checksum) {
    return { data: rest as Omit<T, 'checksum'>, valid: false };
  }
  
  const valid = verifyChecksum(rest, checksum);
  return { data: rest as Omit<T, 'checksum'>, valid };
}

// ============================================
// Text Content Escaping (for UI rendering)
// ============================================

/**
 * Escape HTML entities to prevent XSS when rendering text
 * Use this for any dynamic content displayed in the UI
 * 
 * @param text - Text to escape
 * @returns HTML-escaped text safe for rendering
 */
export function escapeHtml(text: string): string {
  const entityMap: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
    '/': '&#x2F;',
    '`': '&#x60;',
    '=': '&#x3D;'
  };
  
  return text.replace(/[&<>"'`=/]/g, (char) => entityMap[char] || char);
}

/**
 * Create a safe text node for DOM insertion
 * Always use this instead of innerHTML
 * 
 * @param element - DOM element to update
 * @param text - Text content to set
 */
export function setSafeTextContent(element: HTMLElement | null, text: string): void {
  if (element) {
    element.textContent = text;
  }
}
