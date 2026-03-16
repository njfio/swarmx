/**
 * Unit tests for entity types and validation
 */
import { describe, it, expect } from 'vitest';
import type {
  BaseEntity,
  Player,
  Enemy,
  Boss,
  Item,
  Projectile,
  Dungeon,
  Room,
  GameState,
  GameStatus,
} from '../src/types/entities';

describe('Entity Types', () => {
  describe('BaseEntity', () => {
    it('should have required properties', () => {
      const entity: BaseEntity = {
        id: 'test-1',
        type: 'player',
        x: 100,
        y: 100,
        health: 100,
        maxHealth: 100,
        sprite: 'player',
        isAlive: true,
      };

      expect(entity.id).toBe('test-1');
      expect(entity.type).toBe('player');
      expect(entity.x).toBe(100);
      expect(entity.y).toBe(100);
      expect(entity.health).toBe(100);
      expect(entity.maxHealth).toBe(100);
      expect(entity.sprite).toBe('player');
      expect(entity.isAlive).toBe(true);
    });

    it('should support all entity types', () => {
      const types: Array<BaseEntity['type']> = ['player', 'enemy', 'item', 'projectile'];
      types.forEach((type) => {
        expect(['player', 'enemy', 'item', 'projectile']).toContain(type);
      });
    });
  });

  describe('Player', () => {
    it('should extend BaseEntity with player-specific properties', () => {
      const player: Player = {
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

      expect(player.type).toBe('player');
      expect(player.inventory).toEqual([]);
      expect(player.shurikenCount).toBe(10);
      expect(player.score).toBe(0);
      expect(player.moveSpeed).toBe(150);
      expect(player.attackDamage).toBe(25);
    });
  });

  describe('Enemy', () => {
    it('should have enemy-specific properties', () => {
      const enemy: Enemy = {
        id: 'enemy-1',
        type: 'enemy',
        x: 200,
        y: 200,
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

      expect(enemy.type).toBe('enemy');
      expect(enemy.behaviorType).toBe('chase');
      expect(enemy.detectionRange).toBe(150);
      expect(enemy.attackDamage).toBe(10);
      expect(enemy.currentState).toBe('idle');
    });

    it('should support all behavior types', () => {
      const behaviors: Array<Enemy['behaviorType']> = ['patrol', 'chase', 'attack', 'boss', 'ranged'];
      behaviors.forEach((behavior) => {
        expect(['patrol', 'chase', 'attack', 'boss', 'ranged']).toContain(behavior);
      });
    });

    it('should support all AI states', () => {
      const states: Array<Enemy['currentState']> = ['idle', 'patrolling', 'chasing', 'attacking', 'stunned', 'dead', 'fleeing'];
      states.forEach((state) => {
        expect(['idle', 'patrolling', 'chasing', 'attacking', 'stunned', 'dead', 'fleeing']).toContain(state);
      });
    });
  });

  describe('Boss', () => {
    it('should extend Enemy with boss-specific properties', () => {
      const boss: Boss = {
        id: 'boss-1',
        type: 'enemy',
        x: 400,
        y: 400,
        health: 300,
        maxHealth: 300,
        sprite: 'enemy_boss',
        isAlive: true,
        behaviorType: 'boss',
        detectionRange: 300,
        attackDamage: 40,
        attackCooldown: 500,
        currentCooldown: 0,
        moveSpeed: 70,
        lootTable: [],
        currentState: 'idle',
        patrolIndex: 0,
        stunTimer: 0,
        isBoss: true,
        phase: 1,
        specialAttackCooldown: 2000,
        enrageThreshold: 0.3,
        isEnraged: false,
      };

      expect(boss.isBoss).toBe(true);
      expect(boss.phase).toBe(1);
      expect(boss.enrageThreshold).toBe(0.3);
      expect(boss.isEnraged).toBe(false);
    });
  });

  describe('Item', () => {
    it('should have item properties', () => {
      const item: Item = {
        id: 'item-1',
        type: 'healthPotion',
        effect: { healAmount: 30 },
        sprite: 'item_health_potion',
        quantity: 1,
        x: 150,
        y: 150,
        collected: false,
      };

      expect(item.type).toBe('healthPotion');
      expect(item.effect.healAmount).toBe(30);
      expect(item.quantity).toBe(1);
      expect(item.collected).toBe(false);
    });

    it('should support all item types', () => {
      const types: Array<Item['type']> = ['healthPotion', 'shurikenPack', 'powerUp', 'speedBoost', 'shield', 'key'];
      types.forEach((type) => {
        expect(['healthPotion', 'shurikenPack', 'powerUp', 'speedBoost', 'shield', 'key']).toContain(type);
      });
    });
  });

  describe('Projectile', () => {
    it('should have projectile properties', () => {
      const projectile: Projectile = {
        id: 'proj-1',
        x: 100,
        y: 100,
        velocityX: 300,
        velocityY: 0,
        damage: 15,
        owner: 'player',
        sprite: 'projectile_shuriken',
        active: true,
        lifespan: 2000,
      };

      expect(projectile.velocityX).toBe(300);
      expect(projectile.damage).toBe(15);
      expect(projectile.owner).toBe('player');
      expect(projectile.active).toBe(true);
    });
  });

  describe('Dungeon', () => {
    it('should have dungeon properties', () => {
      const dungeon: Dungeon = {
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

      expect(dungeon.level).toBe(1);
      expect(dungeon.width).toBe(50);
      expect(dungeon.height).toBe(50);
      expect(dungeon.tileSize).toBe(32);
    });
  });

  describe('Room', () => {
    it('should have room properties', () => {
      const room: Room = {
        id: 'room-1',
        x: 5,
        y: 5,
        width: 8,
        height: 8,
        type: 'normal',
        enemies: [],
        items: [],
        isExplored: false,
        isCleared: false,
        doors: [],
      };

      expect(room.type).toBe('normal');
      expect(room.isExplored).toBe(false);
      expect(room.isCleared).toBe(false);
    });

    it('should support all room types', () => {
      const types: Array<Room['type']> = ['start', 'normal', 'treasure', 'boss', 'shop', 'secret'];
      types.forEach((type) => {
        expect(['start', 'normal', 'treasure', 'boss', 'shop', 'secret']).toContain(type);
      });
    });
  });

  describe('GameState', () => {
    it('should have complete game state structure', () => {
      const player: Player = {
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

      const dungeon: Dungeon = {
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

      const status: GameStatus = {
        isPlaying: true,
        isPaused: false,
        isGameOver: false,
        isVictory: false,
        isTraining: false,
      };

      const gameState: GameState = {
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

      expect(gameState.player.id).toBe('player-1');
      expect(gameState.dungeon.level).toBe(1);
      expect(gameState.gameStatus.isPlaying).toBe(true);
      expect(gameState.score).toBe(0);
    });
  });
});
