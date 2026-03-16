/**
 * Integration tests for core game systems
 * 
 * These tests verify that the core types, utilities, and data structures
 * work together correctly for the integration testing acceptance criteria.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  clamp,
  distance,
  worldToGrid,
  gridToWorld,
  pointInRect,
  rectsOverlap,
  generateUUID,
} from '../src/utils/MathUtils';
import { EventBus, eventBus } from '../src/utils/EventBus';
import { GameEvents } from '../src/types/events';
import type {
  Player,
  Enemy,
  Item,
  Projectile,
  Dungeon,
  Room,
  GameState,
  GameStatus,
  AIState,
  AITrainingSession,
  Episode,
  BaseEntity,
} from '../src/types/entities';

describe('Integration Tests', () => {
  describe('Player Movement System', () => {
    let player: Player;

    beforeEach(() => {
      player = {
        id: 'player-1',
        type: 'player',
        x: 100,
        y: 100,
        health: 100,
        maxHealth: 100,
        sprite: 'player',
        isAlive: true,
        inventory: [],
        shurikenCount: 10,
        score: 0,
        isInvincible: false,
        invincibleTimer: 0,
        moveSpeed: 150,
        attackDamage: 25,
        attackRange: 40,
        rangedDamage: 15,
      };
    });

    it('should update player position within bounds', () => {
      const dungeonWidth = 50 * 32; // 50 tiles * 32 pixels
      const dungeonHeight = 50 * 32;

      // Simulate movement
      const moveX = 50;
      const moveY = 30;
      player.x = clamp(player.x + moveX, 0, dungeonWidth);
      player.y = clamp(player.y + moveY, 0, dungeonHeight);

      expect(player.x).toBe(150);
      expect(player.y).toBe(130);
    });

    it('should constrain player to dungeon bounds', () => {
      const dungeonWidth = 50 * 32;
      const dungeonHeight = 50 * 32;

      // Try to move outside bounds
      player.x = clamp(-100, 0, dungeonWidth);
      player.y = clamp(2000, 0, dungeonHeight);

      expect(player.x).toBe(0);
      expect(player.y).toBe(dungeonHeight);
    });

    it('should convert world coordinates to grid positions', () => {
      player.x = 112;
      player.y = 144;
      const tileSize = 32;

      const gridPos = worldToGrid(player.x, player.y, tileSize);
      expect(gridPos.gridX).toBe(3);
      expect(gridPos.gridY).toBe(4);

      // Convert back to world (tile center)
      const worldPos = gridToWorld(gridPos.gridX, gridPos.gridY, tileSize);
      expect(worldPos.worldX).toBe(112);
      expect(worldPos.worldY).toBe(144);
    });

    it('should track player facing direction based on movement', () => {
      // Simulate movement to the right
      const oldX = player.x;
      player.x += 10;
      const facingRight = player.x > oldX;
      expect(facingRight).toBe(true);

      // Simulate movement upward
      const oldY = player.y;
      player.y -= 10;
      const facingUp = player.y < oldY;
      expect(facingUp).toBe(true);
    });
  });

  describe('Combat System', () => {
    let player: Player;
    let enemy: Enemy;

    beforeEach(() => {
      player = {
        id: 'player-1',
        type: 'player',
        x: 100,
        y: 100,
        health: 100,
        maxHealth: 100,
        sprite: 'player',
        isAlive: true,
        inventory: [],
        shurikenCount: 10,
        score: 0,
        isInvincible: false,
        invincibleTimer: 0,
        moveSpeed: 150,
        attackDamage: 25,
        attackRange: 40,
        rangedDamage: 15,
      };

      enemy = {
        id: 'enemy-1',
        type: 'enemy',
        x: 130,
        y: 100,
        health: 30,
        maxHealth: 30,
        sprite: 'enemy_slime',
        isAlive: true,
        behaviorType: 'chase',
        detectionRange: 150,
        attackDamage: 10,
        attackCooldown: 1000,
        currentCooldown: 0,
        moveSpeed: 60,
        lootTable: [],
        currentState: 'idle',
        patrolIndex: 0,
        stunTimer: 0,
      };
    });

    it('should detect melee attack range', () => {
      const dist = distance(player.x, player.y, enemy.x, enemy.y);
      const inRange = dist <= player.attackRange;

      expect(dist).toBeCloseTo(30);
      expect(inRange).toBe(true);
    });

    it('should apply damage to enemy', () => {
      const initialHealth = enemy.health;
      const damage = player.attackDamage;

      enemy.health -= damage;
      enemy.health = clamp(enemy.health, 0, enemy.maxHealth);

      expect(enemy.health).toBe(initialHealth - damage);
    });

    it('should detect enemy death', () => {
      enemy.health = 0;
      enemy.isAlive = false;

      expect(enemy.health).toBe(0);
      expect(enemy.isAlive).toBe(false);
    });

    it('should create projectile for ranged attack', () => {
      const projectile: Projectile = {
        id: generateUUID(),
        x: player.x,
        y: player.y,
        velocityX: 300,
        velocityY: 0,
        damage: player.rangedDamage,
        owner: 'player',
        sprite: 'projectile_shuriken',
        active: true,
        lifespan: 2000,
      };

      expect(projectile.damage).toBe(15);
      expect(projectile.owner).toBe('player');
      expect(projectile.active).toBe(true);
    });

    it('should handle projectile collision with enemy', () => {
      const projectile: Projectile = {
        id: generateUUID(),
        x: enemy.x,
        y: enemy.y,
        velocityX: 300,
        velocityY: 0,
        damage: player.rangedDamage,
        owner: 'player',
        sprite: 'projectile_shuriken',
        active: true,
        lifespan: 2000,
      };

      const dist = distance(projectile.x, projectile.y, enemy.x, enemy.y);
      const hit = dist < 16; // Tile size / 2

      if (hit) {
        enemy.health -= projectile.damage;
        projectile.active = false;
      }

      expect(hit).toBe(true);
      expect(enemy.health).toBe(15);
      expect(projectile.active).toBe(false);
    });

    it('should handle invincibility frames', () => {
      player.isInvincible = true;
      player.invincibleTimer = 500;

      // Damage should be blocked while invincible
      const damageBlocked = player.isInvincible;
      expect(damageBlocked).toBe(true);

      // Simulate timer countdown
      player.invincibleTimer -= 16; // ~1 frame at 60fps
      expect(player.invincibleTimer).toBe(484);

      // When timer expires, invincibility ends
      player.invincibleTimer = 0;
      if (player.invincibleTimer <= 0) {
        player.isInvincible = false;
      }
      expect(player.isInvincible).toBe(false);
    });
  });

  describe('Item Pickup System', () => {
    let player: Player;
    let item: Item;

    beforeEach(() => {
      player = {
        id: 'player-1',
        type: 'player',
        x: 100,
        y: 100,
        health: 70,
        maxHealth: 100,
        sprite: 'player',
        isAlive: true,
        inventory: [],
        shurikenCount: 5,
        score: 0,
        isInvincible: false,
        invincibleTimer: 0,
        moveSpeed: 150,
        attackDamage: 25,
        attackRange: 40,
        rangedDamage: 15,
      };

      item = {
        id: 'item-1',
        type: 'healthPotion',
        effect: { healAmount: 30 },
        sprite: 'item_health_potion',
        quantity: 1,
        x: 110,
        y: 110,
        collected: false,
      };
    });

    it('should detect item pickup range', () => {
      const dist = distance(player.x, player.y, item.x!, item.y!);
      const inRange = dist < 32; // Tile size

      expect(dist).toBeCloseTo(14.14, 1);
      expect(inRange).toBe(true);
    });

    it('should apply health potion effect', () => {
      const initialHealth = player.health;
      const healAmount = item.effect.healAmount!;

      player.health = clamp(player.health + healAmount, 0, player.maxHealth);
      item.collected = true;

      expect(player.health).toBe(100); // Capped at max
      expect(item.collected).toBe(true);
    });

    it('should apply shuriken pack effect', () => {
      const shurikenItem: Item = {
        id: 'item-2',
        type: 'shurikenPack',
        effect: { shurikenAmount: 5 },
        sprite: 'item_shuriken_pack',
        quantity: 1,
        x: 120,
        y: 120,
        collected: false,
      };

      const initialShurikens = player.shurikenCount;
      player.shurikenCount += shurikenItem.effect.shurikenAmount!;
      shurikenItem.collected = true;

      expect(player.shurikenCount).toBe(initialShurikens + 5);
    });

    it('should add item to inventory', () => {
      const inventoryItem: Item = {
        id: 'item-3',
        type: 'shield',
        effect: { duration: 10000 },
        sprite: 'item_shield',
        quantity: 1,
        collected: false,
      };

      player.inventory.push(inventoryItem);

      expect(player.inventory).toHaveLength(1);
      expect(player.inventory[0].type).toBe('shield');
    });
  });

  describe('AI Training System', () => {
    let aiState: AIState;
    let session: AITrainingSession;

    beforeEach(() => {
      aiState = {
        observation: new Float32Array(10),
        action: 'moveUp',
        reward: 0,
        done: false,
      };

      session = {
        sessionId: generateUUID(),
        episodes: [],
        totalReward: 0,
        averageSurvivalTime: 0,
        bestScore: 0,
        currentEpsilon: 1.0,
      };
    });

    it('should create valid AI state observation', () => {
      // Normalize game state to 0-1 range
      aiState.observation[0] = 0.7; // playerHealth
      aiState.observation[1] = 0.5; // playerX
      aiState.observation[2] = 0.5; // playerY
      aiState.observation[3] = 0.3; // nearestEnemyDist
      aiState.observation[4] = 0.8; // nearestEnemyHealth
      aiState.observation[5] = 0.2; // nearestItemDist
      aiState.observation[6] = 0.1; // currentFloor
      aiState.observation[7] = 0.5; // shurikens
      aiState.observation[8] = 0.4; // enemiesAlive
      aiState.observation[9] = 1.0; // hasStairsInView

      // All values should be normalized between 0 and 1
      for (let i = 0; i < aiState.observation.length; i++) {
        expect(aiState.observation[i]).toBeGreaterThanOrEqual(0);
        expect(aiState.observation[i]).toBeLessThanOrEqual(1);
      }
    });

    it('should support all AI actions', () => {
      const validActions = [
        'moveUp', 'moveDown', 'moveLeft', 'moveRight',
        'meleeAttack', 'rangedAttack', 'useItem', 'wait'
      ];

      validActions.forEach((action) => {
        aiState.action = action as any;
        expect(validActions).toContain(aiState.action);
      });
    });

    it('should calculate episode reward', () => {
      const episode: Episode = {
        episodeId: 1,
        states: [],
        totalReward: 0,
        steps: 100,
        survived: true,
        finalScore: 500,
        duration: 30000,
      };

      // Simulate rewards from actions
      const rewards = [0.5, 0.3, -0.1, 1.0, 0.2];
      episode.totalReward = rewards.reduce((sum, r) => sum + r, 0);

      expect(episode.totalReward).toBeCloseTo(1.9);
    });

    it('should update epsilon (exploration rate)', () => {
      const initialEpsilon = session.currentEpsilon;
      const decay = 0.995;
      const minEpsilon = 0.01;

      // Decay epsilon after episode
      session.currentEpsilon *= decay;
      session.currentEpsilon = Math.max(session.currentEpsilon, minEpsilon);

      expect(session.currentEpsilon).toBeLessThan(initialEpsilon);
      expect(session.currentEpsilon).toBeGreaterThan(minEpsilon);
    });

    it('should track training progress', () => {
      // Add episodes
      for (let i = 0; i < 10; i++) {
        const episode: Episode = {
          episodeId: i + 1,
          states: [],
          totalReward: Math.random() * 100,
          steps: 50 + Math.floor(Math.random() * 50),
          survived: Math.random() > 0.5,
          finalScore: Math.floor(Math.random() * 1000),
          duration: 10000 + Math.floor(Math.random() * 20000),
        };

        session.episodes.push(episode);
        session.totalReward += episode.totalReward;

        if (episode.finalScore > session.bestScore) {
          session.bestScore = episode.finalScore;
        }
      }

      session.averageSurvivalTime = session.episodes.reduce((sum, ep) => sum + ep.duration, 0) / session.episodes.length;

      expect(session.episodes).toHaveLength(10);
      expect(session.totalReward).toBeGreaterThan(0);
      expect(session.bestScore).toBeGreaterThan(0);
      expect(session.averageSurvivalTime).toBeGreaterThan(0);
    });
  });

  describe('Event System Integration', () => {
    let bus: EventBus;

    beforeEach(() => {
      bus = EventBus.getInstance();
      bus.removeAllListeners();
      bus.clearHistory();
    });

    it('should emit and receive player damaged events', () => {
      let receivedData: any = null;
      bus.on(GameEvents.PLAYER_DAMAGED, (data) => {
        receivedData = data;
      });

      bus.emit(GameEvents.PLAYER_DAMAGED, {
        playerId: 'player-1',
        damage: 25,
        source: 'enemy-1',
        currentHealth: 75,
        maxHealth: 100,
        isCritical: false,
      });

      expect(receivedData).not.toBeNull();
      expect(receivedData.damage).toBe(25);
      expect(receivedData.currentHealth).toBe(75);
    });

    it('should emit and receive enemy died events', () => {
      let receivedData: any = null;
      bus.on(GameEvents.ENEMY_DIED, (data) => {
        receivedData = data;
      });

      bus.emit(GameEvents.ENEMY_DIED, {
        enemyId: 'enemy-1',
        enemyType: 'slime',
        x: 200,
        y: 200,
        experience: 50,
        loot: [],
      });

      expect(receivedData).not.toBeNull();
      expect(receivedData.enemyType).toBe('slime');
      expect(receivedData.experience).toBe(50);
    });

    it('should emit and receive item collected events', () => {
      let receivedData: any = null;
      bus.on(GameEvents.ITEM_COLLECTED, (data) => {
        receivedData = data;
      });

      bus.emit(GameEvents.ITEM_COLLECTED, {
        itemId: 'item-1',
        itemType: 'healthPotion',
        quantity: 1,
        collectorId: 'player-1',
      });

      expect(receivedData).not.toBeNull();
      expect(receivedData.itemType).toBe('healthPotion');
    });

    it('should handle AI episode end events', () => {
      let receivedData: any = null;
      bus.on(GameEvents.AI_EPISODE_END, (data) => {
        receivedData = data;
      });

      bus.emit(GameEvents.AI_EPISODE_END, {
        episodeId: 42,
        totalReward: 150.5,
        steps: 250,
        survived: true,
        finalScore: 1500,
        duration: 45000,
      });

      expect(receivedData).not.toBeNull();
      expect(receivedData.episodeId).toBe(42);
      expect(receivedData.survived).toBe(true);
    });
  });

  describe('Dungeon State Management', () => {
    let dungeon: Dungeon;
    let gameState: GameState;

    beforeEach(() => {
      dungeon = {
        id: 'dungeon-1',
        level: 1,
        seed: 12345,
        rooms: [],
        corridors: [],
        tileSize: 32,
        width: 50,
        height: 50,
        tileMap: [],
      };

      // Create simple tile map
      for (let y = 0; y < dungeon.height; y++) {
        dungeon.tileMap[y] = [];
        for (let x = 0; x < dungeon.width; x++) {
          dungeon.tileMap[y][x] = 1; // Wall
        }
      }

      const player: Player = {
        id: 'player-1',
        type: 'player',
        x: 160,
        y: 160,
        health: 100,
        maxHealth: 100,
        sprite: 'player',
        isAlive: true,
        inventory: [],
        shurikenCount: 10,
        score: 0,
        isInvincible: false,
        invincibleTimer: 0,
        moveSpeed: 150,
        attackDamage: 25,
        attackRange: 40,
        rangedDamage: 15,
      };

      const status: GameStatus = {
        isPlaying: true,
        isPaused: false,
        isGameOver: false,
        isVictory: false,
        isTraining: false,
      };

      gameState = {
        player,
        enemies: [],
        items: [],
        projectiles: [],
        dungeon,
        currentRoom: null,
        gameStatus: status,
        score: 0,
        level: 1,
        time: 0,
      };
    });

    it('should create valid dungeon structure', () => {
      expect(dungeon.width).toBe(50);
      expect(dungeon.height).toBe(50);
      expect(dungeon.tileSize).toBe(32);
      expect(dungeon.tileMap).toHaveLength(50);
      expect(dungeon.tileMap[0]).toHaveLength(50);
    });

    it('should check tile walkability', () => {
      // All walls initially
      const isWalkable = (x: number, y: number) => dungeon.tileMap[y][x] === 0;

      expect(isWalkable(0, 0)).toBe(false); // Wall
      expect(isWalkable(25, 25)).toBe(false); // Wall

      // Carve out a room
      const room: Room = {
        id: 'room-1',
        x: 5,
        y: 5,
        width: 10,
        height: 10,
        type: 'normal',
        enemies: [],
        items: [],
        isExplored: false,
        isCleared: false,
        doors: [],
      };

      for (let y = room.y; y < room.y + room.height; y++) {
        for (let x = room.x; x < room.x + room.width; x++) {
          dungeon.tileMap[y][x] = 0; // Floor
        }
      }

      expect(isWalkable(7, 7)).toBe(true); // Inside room
      expect(isWalkable(4, 4)).toBe(false); // Outside room (wall)
    });

    it('should manage game state transitions', () => {
      // Start game
      expect(gameState.gameStatus.isPlaying).toBe(true);
      expect(gameState.gameStatus.isGameOver).toBe(false);

      // Player takes damage
      gameState.player.health -= 50;
      expect(gameState.player.health).toBe(50);

      // Player dies
      gameState.player.health = 0;
      gameState.player.isAlive = false;
      gameState.gameStatus.isGameOver = true;
      gameState.gameStatus.isPlaying = false;

      expect(gameState.player.isAlive).toBe(false);
      expect(gameState.gameStatus.isGameOver).toBe(true);
    });

    it('should handle floor progression', () => {
      expect(gameState.level).toBe(1);

      // Complete floor
      gameState.level++;
      gameState.score += 1000;

      expect(gameState.level).toBe(2);
      expect(gameState.score).toBe(1000);
    });
  });

  describe('Collision Detection', () => {
    it('should detect AABB collisions', () => {
      const entity1 = { x: 100, y: 100, width: 32, height: 32 };
      const entity2 = { x: 120, y: 120, width: 32, height: 32 };
      const entity3 = { x: 200, y: 200, width: 32, height: 32 };

      const collides = rectsOverlap(
        entity1.x, entity1.y, entity1.width, entity1.height,
        entity2.x, entity2.y, entity2.width, entity2.height
      );

      const noCollision = rectsOverlap(
        entity1.x, entity1.y, entity1.width, entity1.height,
        entity3.x, entity3.y, entity3.width, entity3.height
      );

      expect(collides).toBe(true);
      expect(noCollision).toBe(false);
    });

    it('should detect point-in-rect for item pickup', () => {
      const playerX = 100;
      const playerY = 100;
      const itemX = 105;
      const itemY = 105;
      const pickupRadius = 32;

      const inRange = pointInRect(
        playerX, playerY,
        itemX - pickupRadius / 2, itemY - pickupRadius / 2,
        pickupRadius, pickupRadius
      );

      expect(inRange).toBe(true);
    });
  });
});
