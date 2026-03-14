/**
 * Ninja Dungeon RL - Core Game Lifecycle Management
 * 
 * Central game session management, state transitions, and integration
 * of all game systems (dungeon, entities, AI, UI).
 * 
 * @module core/game
 * @description This module provides the core game lifecycle management:
 * - Game session initialization and configuration
 * - State transitions (menu → game → training)
 * - Level progression and difficulty scaling
 * - Reward calculation for AI training
 * - Integration points for all subsystems
 * 
 * @integration This module acts as the central coordinator between:
 * - Dungeon generation system
 * - Entity management (player, enemies, items)
 * - AI agent observation and action execution
 * - UI updates and event propagation
 * - Save/Load persistence
 * 
 * @example
 * ```typescript
 * import { initGame, updateGame, calculateReward } from '@core/game';
 * 
 * // Initialize a new game session
 * const session = initGame({
 *   difficulty: 'NORMAL',
 *   theme: 'CAVE',
 *   aiMode: true
 * });
 * 
 * // Update game state each frame
 * const updatedSession = updateGame(session, inputState, deltaTime);
 * 
 * // Calculate reward for AI
 * const reward = calculateReward(previousSession, updatedSession);
 * ```
 */

import { 
  GameSession, 
  GameConfig, 
  InputState, 
  PlayerState, 
  EnemyState, 
  ItemState,
  DungeonState,
  AIAgentState,
  Point,
  DEFAULT_GAME_CONFIG
} from '../types/index';
import {
  TILE_SIZE,
  GRAVITY,
  PLAYER_SPEED,
  JUMP_VELOCITY,
  REWARDS,
  Difficulty,
  DIFFICULTY_CONFIG,
  GameEvent,
  ItemType
} from './config';
import { generateDungeon, getTileAt, isWalkableAt } from '../dungeon/generator';
import { TileType, isWall, isDeadly } from '../dungeon/tiles';
import { createPlayer, applyDamage as applyDamageToPlayer } from '../entities/player';
import { createEnemy, updateEnemy, applyDamageToEnemy } from '../entities/enemy';

// Simple UUID generator (no external dependency needed)
function generateId(): string {
  return 'xxxx-xxxx-xxxx-xxxx'.replace(/x/g, () => 
    Math.floor(Math.random() * 16).toString(16)
  );
}

// ============================================
// Game Session Management
// ============================================

/**
 * Initialize a new game session
 * 
 * Creates a complete game state with player, dungeon, enemies, and items.
 * Optionally configures AI agent mode for training.
 * 
 * @param config - Game configuration options
 * @returns Complete game session ready for gameplay
 * 
 * @example
 * ```typescript
 * // Human player mode
 * const session = initGame({ difficulty: 'NORMAL', theme: 'CAVE' });
 * 
 * // AI training mode
 * const aiSession = initGame({ 
 *   difficulty: 'NORMAL', 
 *   theme: 'CAVE', 
 *   aiMode: true,
 *   seed: 12345  // Reproducible for training
 * });
 * ```
 */
export function initGame(config: Partial<GameConfig> = {}): GameSession {
  const finalConfig: GameConfig = {
    ...DEFAULT_GAME_CONFIG,
    ...config
  };
  
  const seed = finalConfig.seed || Date.now();
  const level = finalConfig.startingLevel || 1;
  
  // Generate dungeon with difficulty scaling
  const dungeonWidth = Math.min(101, 51 + (level - 1) * 5);
  const dungeonHeight = Math.min(101, 51 + (level - 1) * 5);
  
  const dungeon = generateDungeon({
    seed,
    width: dungeonWidth,
    height: dungeonHeight,
    theme: finalConfig.theme,
    difficulty: finalConfig.difficulty,
    minRooms: 5 + Math.floor(level / 3),
    maxRooms: 12 + Math.floor(level / 2)
  });
  
  // Create player at entry position
  const player = createPlayer(dungeon.entryPosition);
  
  // Apply difficulty modifiers
  const diffConfig = DIFFICULTY_CONFIG[finalConfig.difficulty as Difficulty] || 
                     DIFFICULTY_CONFIG[Difficulty.NORMAL];
  
  // Create enemies based on dungeon spawn points
  const enemies = new Map<string, EnemyState>();
  const enemyCountMultiplier = diffConfig.enemyCountMultiplier;
  
  dungeon.spawnPoints.forEach((spawnPoint, index) => {
    const enemyType = index === 0 && level % 5 === 0 ? 'BOSS' :
                     Math.random() > 0.7 ? 'ARCHER' : 'SOLDIER';
    
    const enemy = createEnemy(
      enemyType as any,
      spawnPoint,
      finalConfig.difficulty
    );
    
    enemies.set(enemy.id, enemy);
  });
  
  // Create items at loot points
  const items = new Map<string, ItemState>();
  const itemTypes: ItemType[] = [
    ItemType.HEALTH_POTION,
    ItemType.POWER_UP,
    ItemType.KEY,
    ItemType.SPEED_BOOST,
    ItemType.EXTRA_LIFE
  ];
  
  dungeon.lootPoints.forEach((lootPoint, index) => {
    const itemType = itemTypes[index % itemTypes.length];
    if (itemType) {
      const item: ItemState = {
        id: `item_${generateId()}`,
        type: itemType,
        x: lootPoint.x * TILE_SIZE,
        y: lootPoint.y * TILE_SIZE,
        velocityX: 0,
        velocityY: 0,
        facing: 1,
        active: true,
        despawnTimer: 30000 // 30 seconds
      };
      items.set(item.id, item);
    }
  });
  
  // Create game session
  const session: GameSession = {
    id: uuidv4(),
    seed,
    currentLevel: level,
    player,
    dungeon,
    enemies,
    items,
    aiAgent: finalConfig.aiMode ? createInitialAIAgent() : null,
    difficulty: finalConfig.difficulty,
    theme: finalConfig.theme,
    timestamp: Date.now(),
    paused: false,
    gameOver: false
  };
  
  return session;
}

/**
 * Create initial AI agent state
 */
function createInitialAIAgent(): AIAgentState {
  return {
    modelWeights: [],
    targetWeights: [],
    epsilon: 1.0,
    epsilonDecay: 0.995,
    epsilonMin: 0.01,
    gamma: 0.95,
    learningRate: 0.001,
    batchSize: 32,
    memoryBuffer: [],
    memorySize: 100000,
    totalEpisodes: 0,
    totalSteps: 0,
    episodeReward: 0,
    averageReward100: 0,
    bestReward: -Infinity,
    trainingLoss: 0
  };
}

// ============================================
// Game Update Loop
// ============================================

/**
 * Update game state for one frame
 * 
 * Processes input, updates player/enemy physics, handles collisions,
 * and manages game state transitions.
 * 
 * @param session - Current game session
 * @param input - Current input state
 * @param dt - Delta time in milliseconds
 * @returns Updated game session
 */
export function updateGame(
  session: GameSession,
  input: InputState,
  dt: number
): GameSession {
  if (session.paused || session.gameOver) {
    return session;
  }
  
  // Create mutable copy
  const updatedSession = { ...session };
  
  // Update player
  updatedSession.player = updatePlayerState(
    session.player,
    input,
    dt,
    session.dungeon
  );
  
  // Update enemies
  updatedSession.enemies = updateEnemies(
    session.enemies,
    session.player,
    session.dungeon,
    dt
  );
  
  // Update items
  updatedSession.items = updateItems(session.items, dt);
  
  // Check collisions
  const collisionResult = checkCollisions(
    updatedSession.player,
    updatedSession.enemies,
    updatedSession.items,
    updatedSession.dungeon
  );
  
  // Apply collision results
  if (collisionResult.playerDamaged) {
    updatedSession.player = applyDamageToPlayer(
      updatedSession.player,
      collisionResult.damageAmount
    );
  }
  
  if (collisionResult.enemiesDamaged.size > 0) {
    collisionResult.enemiesDamaged.forEach((damage, enemyId) => {
      const enemy = updatedSession.enemies.get(enemyId);
      if (enemy) {
        const damagedEnemy = applyDamageToEnemy(enemy, damage);
        if (damagedEnemy.state === 'DEAD') {
          updatedSession.enemies.delete(enemyId);
        } else {
          updatedSession.enemies.set(enemyId, damagedEnemy);
        }
      }
    });
  }
  
  if (collisionResult.itemsCollected.size > 0) {
    collisionResult.itemsCollected.forEach(itemId => {
      const item = updatedSession.items.get(itemId);
      if (item) {
        updatedSession.player = collectItem(updatedSession.player, item);
        updatedSession.items.delete(itemId);
      }
    });
  }
  
  // Check level completion
  if (collisionResult.reachedExit) {
    updatedSession.currentLevel++;
    // Could trigger level advance here or emit event
  }
  
  // Check game over
  if (updatedSession.player.health <= 0) {
    updatedSession.gameOver = true;
  }
  
  return updatedSession;
}

/**
 * Update player state based on input and physics
 */
function updatePlayerState(
  player: PlayerState,
  input: InputState,
  dt: number,
  dungeon: DungeonState
): PlayerState {
  const updatedPlayer = { ...player };
  const dtSeconds = dt / 1000;
  
  // Update invincibility timer
  if (updatedPlayer.invincibleTimer > 0) {
    updatedPlayer.invincibleTimer = Math.max(0, updatedPlayer.invincibleTimer - dt);
  }
  
  // Update combo timer
  if (updatedPlayer.comboTimer > 0) {
    updatedPlayer.comboTimer = Math.max(0, updatedPlayer.comboTimer - dt);
    if (updatedPlayer.comboTimer === 0) {
      updatedPlayer.comboCount = 0;
    }
  }
  
  // Horizontal movement
  if (input.left) {
    updatedPlayer.velocityX = -PLAYER_SPEED;
    updatedPlayer.facing = -1;
  } else if (input.right) {
    updatedPlayer.velocityX = PLAYER_SPEED;
    updatedPlayer.facing = 1;
  } else {
    // Apply friction
    updatedPlayer.velocityX *= 0.8;
  }
  
  // Apply gravity
  updatedPlayer.velocityY += GRAVITY * dtSeconds;
  
  // Cap fall velocity
  if (updatedPlayer.velocityY > 600) {
    updatedPlayer.velocityY = 600;
  }
  
  // Jump
  const onGround = isOnGround(updatedPlayer, dungeon);
  if (input.jump && onGround) {
    updatedPlayer.velocityY = JUMP_VELOCITY;
  }
  
  // Update position
  const newX = updatedPlayer.x + updatedPlayer.velocityX * dtSeconds;
  const newY = updatedPlayer.y + updatedPlayer.velocityY * dtSeconds;
  
  // Collision detection
  const tileX = Math.floor(newX / TILE_SIZE);
  const tileY = Math.floor(newY / TILE_SIZE);
  
  // Check horizontal collision
  if (!isWall(getTileAt(dungeon, tileX, Math.floor(updatedPlayer.y / TILE_SIZE)))) {
    updatedPlayer.x = newX;
  } else {
    updatedPlayer.velocityX = 0;
  }
  
  // Check vertical collision
  if (!isWall(getTileAt(dungeon, Math.floor(updatedPlayer.x / TILE_SIZE), tileY))) {
    updatedPlayer.y = newY;
  } else {
    if (updatedPlayer.velocityY > 0) {
      // Landing
      updatedPlayer.y = tileY * TILE_SIZE - 1;
    }
    updatedPlayer.velocityY = 0;
  }
  
  // Update tile coordinates
  updatedPlayer.tileX = Math.floor(updatedPlayer.x / TILE_SIZE);
  updatedPlayer.tileY = Math.floor(updatedPlayer.y / TILE_SIZE);
  
  // Update state
  if (updatedPlayer.health <= 0) {
    updatedPlayer.state = 'DEAD';
  } else if (input.attack) {
    updatedPlayer.state = 'ATTACK';
    updatedPlayer.comboCount = (updatedPlayer.comboCount + 1) % 4;
    updatedPlayer.comboTimer = 500; // 500ms combo window
  } else if (!onGround) {
    updatedPlayer.state = updatedPlayer.velocityY < 0 ? 'JUMP' : 'FALL';
  } else if (Math.abs(updatedPlayer.velocityX) > 10) {
    updatedPlayer.state = 'RUN';
  } else {
    updatedPlayer.state = 'IDLE';
  }
  
  return updatedPlayer;
}

/**
 * Check if player is on ground
 */
function isOnGround(player: PlayerState, dungeon: DungeonState): boolean {
  const belowTileY = Math.floor((player.y + 1) / TILE_SIZE);
  const playerTileX = Math.floor(player.x / TILE_SIZE);
  const tile = getTileAt(dungeon, playerTileX, belowTileY);
  return isWall(tile);
}

/**
 * Update all enemies
 */
function updateEnemies(
  enemies: Map<string, EnemyState>,
  player: PlayerState,
  dungeon: DungeonState,
  dt: number
): Map<string, EnemyState> {
  const updatedEnemies = new Map<string, EnemyState>();
  
  enemies.forEach((enemy, id) => {
    const updatedEnemy = updateEnemy(enemy, player, dungeon, dt);
    updatedEnemies.set(id, updatedEnemy);
  });
  
  return updatedEnemies;
}

/**
 * Update items (despawn timers, etc.)
 */
function updateItems(
  items: Map<string, ItemState>,
  dt: number
): Map<string, ItemState> {
  const updatedItems = new Map<string, ItemState>();
  
  items.forEach((item, id) => {
    const updatedItem = { ...item };
    
    if (updatedItem.despawnTimer > 0) {
      updatedItem.despawnTimer -= dt;
      if (updatedItem.despawnTimer <= 0) {
        return; // Don't add to updated items (despawn)
      }
    }
    
    updatedItems.set(id, updatedItem);
  });
  
  return updatedItems;
}

// ============================================
// Collision Detection
// ============================================

interface CollisionResult {
  playerDamaged: boolean;
  damageAmount: number;
  enemiesDamaged: Map<string, number>;
  itemsCollected: Set<string>;
  reachedExit: boolean;
}

/**
 * Check all collisions between entities
 */
function checkCollisions(
  player: PlayerState,
  enemies: Map<string, EnemyState>,
  items: Map<string, ItemState>,
  dungeon: DungeonState
): CollisionResult {
  const result: CollisionResult = {
    playerDamaged: false,
    damageAmount: 0,
    enemiesDamaged: new Map(),
    itemsCollected: new Set(),
    reachedExit: false
  };
  
  // Player-Enemy collisions
  enemies.forEach((enemy, enemyId) => {
    if (enemy.state === 'DEAD') return;
    
    if (checkEntityCollision(player, enemy)) {
      if (player.state === 'ATTACK' && player.invincibleTimer <= 0) {
        // Player attacking enemy
        result.enemiesDamaged.set(enemyId, player.attackPower);
      } else if (player.invincibleTimer <= 0) {
        // Enemy damaging player
        result.playerDamaged = true;
        result.damageAmount = enemy.attackPower;
      }
    }
  });
  
  // Player-Item collisions
  items.forEach((item, itemId) => {
    if (!item.active) return;
    
    if (checkEntityCollision(player, item)) {
      result.itemsCollected.add(itemId);
    }
  });
  
  // Check if player reached exit
  const playerTile = getTileAt(dungeon, player.tileX, player.tileY);
  if (playerTile === TileType.EXIT) {
    result.reachedExit = true;
  }
  
  // Check deadly tiles (spikes)
  if (isDeadly(playerTile) && player.invincibleTimer <= 0) {
    result.playerDamaged = true;
    result.damageAmount = 20;
  }
  
  return result;
}

/**
 * Check collision between two entities
 */
function checkEntityCollision(
  a: { x: number; y: number },
  b: { x: number; y: number },
  radius: number = TILE_SIZE
): boolean {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const distance = Math.sqrt(dx * dx + dy * dy);
  return distance < radius;
}

// ============================================
// Item Collection
// ============================================

/**
 * Apply item effects to player
 */
function collectItem(player: PlayerState, item: ItemState): PlayerState {
  const updatedPlayer = { ...player };
  
  switch (item.type) {
    case ItemType.HEALTH_POTION:
      updatedPlayer.health = Math.min(
        updatedPlayer.maxHealth,
        updatedPlayer.health + 25
      );
      break;
      
    case ItemType.POWER_UP:
      updatedPlayer.attackPower += 10;
      // Could add temporary timer for this
      break;
      
    case ItemType.KEY:
      updatedPlayer.keys++;
      break;
      
    case ItemType.SPEED_BOOST:
      // Temporary speed boost would be handled differently
      break;
      
    case ItemType.EXTRA_LIFE:
      updatedPlayer.maxHealth += 50;
      updatedPlayer.health = Math.min(
        updatedPlayer.maxHealth,
        updatedPlayer.health + 50
      );
      break;
  }
  
  return updatedPlayer;
}

// ============================================
// Level Progression
// ============================================

/**
 * Check if level is complete
 */
export function checkLevelComplete(session: GameSession): boolean {
  const playerTile = getTileAt(
    session.dungeon,
    session.player.tileX,
    session.player.tileY
  );
  return playerTile === TileType.EXIT;
}

/**
 * Advance to next level
 */
export function advanceLevel(session: GameSession): GameSession {
  const newLevel = session.currentLevel + 1;
  
  // Generate new dungeon for next level
  const newDungeon = generateDungeon({
    seed: session.seed + newLevel,
    width: Math.min(101, 51 + (newLevel - 1) * 5),
    height: Math.min(101, 51 + (newLevel - 1) * 5),
    theme: session.theme,
    difficulty: session.difficulty,
    minRooms: 5 + Math.floor(newLevel / 3),
    maxRooms: 12 + Math.floor(newLevel / 2)
  });
  
  // Reset player position but keep stats
  const updatedPlayer = {
    ...session.player,
    x: newDungeon.entryPosition.x * TILE_SIZE,
    y: newDungeon.entryPosition.y * TILE_SIZE,
    tileX: newDungeon.entryPosition.x,
    tileY: newDungeon.entryPosition.y,
    velocityX: 0,
    velocityY: 0,
    state: 'IDLE' as string
  };
  
  // Create new enemies for the level
  const newEnemies = new Map<string, EnemyState>();
  newDungeon.spawnPoints.forEach((spawnPoint, index) => {
    const enemyType = index === 0 && newLevel % 5 === 0 ? 'BOSS' :
                     Math.random() > 0.7 ? 'ARCHER' : 'SOLDIER';
    
    const enemy = createEnemy(
      enemyType as any,
      spawnPoint,
      session.difficulty
    );
    
    newEnemies.set(enemy.id, enemy);
  });
  
  // Create new items
  const newItems = new Map<string, ItemState>();
  const itemTypes: ItemType[] = [
    ItemType.HEALTH_POTION,
    ItemType.POWER_UP,
    ItemType.KEY
  ];
  
  newDungeon.lootPoints.forEach((lootPoint, index) => {
    const itemType = itemTypes[index % itemTypes.length];
    if (itemType) {
      const item: ItemState = {
        id: `item_${generateId()}`,
        type: itemType,
        x: lootPoint.x * TILE_SIZE,
        y: lootPoint.y * TILE_SIZE,
        velocityX: 0,
        velocityY: 0,
        facing: 1,
        active: true,
        despawnTimer: 30000
      };
      newItems.set(item.id, item);
    }
  });
  
  return {
    ...session,
    currentLevel: newLevel,
    player: updatedPlayer,
    dungeon: newDungeon,
    enemies: newEnemies,
    items: newItems,
    timestamp: Date.now()
  };
}

// ============================================
// Reward Calculation (for AI Training)
// ============================================

/**
 * Calculate reward for AI agent based on state transition
 * 
 * Compares previous and current game states to determine
 * the reward signal for reinforcement learning.
 * 
 * @param prev - Previous game session state
 * @param curr - Current game session state
 * @returns Reward value for AI training
 */
export function calculateReward(prev: GameSession, curr: GameSession): number {
  let reward = 0;
  
  // Survival reward
  reward += REWARDS.STEP_ALIVE;
  
  // Health change
  const healthDiff = curr.player.health - prev.player.health;
  if (healthDiff < 0) {
    reward += REWARDS.DAMAGE_TAKEN;
  }
  
  // Enemies defeated
  const prevEnemyCount = prev.enemies.size;
  const currEnemyCount = curr.enemies.size;
  const enemiesDefeated = prevEnemyCount - currEnemyCount;
  reward += enemiesDefeated * REWARDS.ENEMY_DEFEATED;
  
  // Items collected
  const prevItemCount = prev.items.size;
  const currItemCount = curr.items.size;
  const itemsCollected = prevItemCount - currItemCount;
  reward += itemsCollected * REWARDS.ITEM_COLLECTED;
  
  // Level completion
  if (curr.currentLevel > prev.currentLevel) {
    reward += REWARDS.LEVEL_COMPLETE;
  }
  
  // Death penalty
  if (curr.gameOver && !prev.gameOver) {
    reward += REWARDS.DEATH;
  }
  
  // Exploration bonus (moved to new tile)
  if (curr.player.tileX !== prev.player.tileX || 
      curr.player.tileY !== prev.player.tileY) {
    const exploredKey = `${curr.player.tileX},${curr.player.tileY}`;
    const wasExplored = curr.dungeon.explored[
      curr.player.tileY * curr.dungeon.width + curr.player.tileX
    ];
    if (!wasExplored) {
      reward += REWARDS.EXPLORATION_BONUS;
    }
  }
  
  // Distance to exit reward
  const prevDist = getDistanceToExit(prev);
  const currDist = getDistanceToExit(curr);
  if (currDist < prevDist) {
    reward += 0.1; // Small reward for moving toward exit
  }
  
  return reward;
}

/**
 * Calculate distance from player to exit
 */
function getDistanceToExit(session: GameSession): number {
  const dx = session.dungeon.exitPosition.x - session.player.tileX;
  const dy = session.dungeon.exitPosition.y - session.player.tileY;
  return Math.sqrt(dx * dx + dy * dy);
}

// ============================================
// State Serialization
// ============================================

/**
 * Serialize game session for storage
 */
export function serializeSession(session: GameSession): object {
  return {
    id: session.id,
    seed: session.seed,
    currentLevel: session.currentLevel,
    player: { ...session.player },
    dungeon: {
      ...session.dungeon,
      tiles: Array.from(session.dungeon.tiles),
      explored: Array.from(session.dungeon.explored),
      collisionMap: Array.from(session.dungeon.collisionMap)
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
export function deserializeSession(data: any): GameSession {
  return {
    ...data,
    dungeon: {
      ...data.dungeon,
      tiles: new Uint8Array(data.dungeon.tiles),
      explored: new Uint8Array(data.dungeon.explored),
      collisionMap: new Uint8Array(data.dungeon.collisionMap)
    },
    enemies: new Map(data.enemies),
    items: new Map(data.items),
    paused: false,
    gameOver: false
  } as GameSession;
}

// ============================================
// Event Helpers
// ============================================

/**
 * Create event payload
 */
export function createEventPayload(
  type: GameEvent,
  data: Record<string, any> = {}
): Record<string, any> {
  return {
    type,
    timestamp: Date.now(),
    ...data
  };
}

// ============================================
// Utility Functions
// ============================================

/**
 * Get difficulty configuration
 */
export function getDifficultyConfig(difficulty: string) {
  return DIFFICULTY_CONFIG[difficulty as Difficulty] || 
         DIFFICULTY_CONFIG[Difficulty.NORMAL];
}

/**
 * Check if position is valid (within bounds and walkable)
 */
export function isValidPosition(
  dungeon: DungeonState,
  x: number,
  y: number
): boolean {
  if (x < 0 || x >= dungeon.width || y < 0 || y >= dungeon.height) {
    return false;
  }
  return isWalkableAt(dungeon, x, y);
}

/**
 * Get random walkable position in dungeon
 */
export function getRandomWalkablePosition(
  dungeon: DungeonState
): Point {
  let attempts = 0;
  const maxAttempts = 1000;
  
  while (attempts < maxAttempts) {
    const x = Math.floor(Math.random() * dungeon.width);
    const y = Math.floor(Math.random() * dungeon.height);
    
    if (isWalkableAt(dungeon, x, y)) {
      return { x, y };
    }
    
    attempts++;
  }
  
  // Fallback to entry position
  return dungeon.entryPosition;
}

// ============================================
// Exports
// ============================================

export type { GameSession, GameConfig, InputState };
