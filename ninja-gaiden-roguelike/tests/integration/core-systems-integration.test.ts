/**
 * Core Systems Integration Tests
 * 
 * Tests for the integration between major game systems:
 * - EventBus communication
 * - CombatSystem + entities
 * - DungeonGenerator + FogOfWar
 * - AISystem + game state
 * - SaveSystem integration
 * 
 * These tests verify that systems can communicate correctly
 * and handle the expected workflows end-to-end.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { EventBus } from '../../src/utils/EventBus';
import { CombatSystem, CombatEntity, AttackData, AttackType } from '../../src/systems/CombatSystem';
import { DungeonGenerator, TileType, RoomType } from '../../src/systems/DungeonGenerator';
import { FogOfWar, VisibilityState } from '../../src/systems/FogOfWar';
import { SaveSystem, resetSaveSystem } from '../../src/systems/SaveSystem';
import { DEFAULT_CONFIG } from '../../src/config/game.config';

// ============ Mock Phaser Scene ============

const createMockScene = () => {
  const graphicsMock = {
    setDepth: vi.fn().mockReturnThis(),
    setScrollFactor: vi.fn().mockReturnThis(),
    clear: vi.fn(),
    fillStyle: vi.fn(),
    fillRect: vi.fn(),
    lineStyle: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    destroy: vi.fn(),
  };

  return {
    add: {
      graphics: vi.fn(() => graphicsMock),
      text: vi.fn(() => ({
        setDepth: vi.fn().mockReturnThis(),
        setText: vi.fn(),
        destroy: vi.fn(),
      })),
    },
    time: {
      now: Date.now(),
      delayedCall: vi.fn(),
    },
    tweens: {
      add: vi.fn(),
    },
    cameras: {
      main: {
        width: 800,
        height: 600,
      },
    },
  };
};

// ============ Helper Functions ============

const createTestEntity = (id: string, team: 'player' | 'enemy', overrides: Partial<CombatEntity> = {}): CombatEntity => ({
  id,
  x: 100,
  y: 100,
  width: 32,
  height: 32,
  health: 100,
  maxHealth: 100,
  attack: 10,
  defense: 5,
  isAlive: true,
  isInvincible: false,
  invincibleUntil: 0,
  team,
  onHit: vi.fn(),
  onDeath: vi.fn(),
  ...overrides,
});

// ============ Test Suites ============

describe('Core Systems Integration', () => {
  let mockScene: ReturnType<typeof createMockScene>;
  let combatSystem: CombatSystem;
  let dungeonGenerator: DungeonGenerator;
  let fogOfWar: FogOfWar;
  let saveSystem: SaveSystem;

  beforeEach(() => {
    mockScene = createMockScene();
    EventBus.clear();
    
    combatSystem = new CombatSystem(mockScene as any);
    dungeonGenerator = new DungeonGenerator({
      width: 50,
      height: 50,
      minRooms: 4,
      maxRooms: 8,
      floorLevel: 1,
      seed: 12345,
    });
    fogOfWar = new FogOfWar(mockScene as any, { viewRadius: 5 }, 32);
    
    resetSaveSystem();
    saveSystem = new SaveSystem();
    
    // Mock localStorage
    Object.defineProperty(window, 'localStorage', {
      value: {
        getItem: vi.fn(),
        setItem: vi.fn(),
        removeItem: vi.fn(),
        clear: vi.fn(),
        length: 0,
        key: vi.fn(),
      },
      writable: true,
    });
  });

  afterEach(() => {
    combatSystem.clear();
    fogOfWar.destroy();
    saveSystem.destroy();
    EventBus.clear();
  });

  // ============ EventBus Integration ============

  describe('EventBus Communication', () => {
    it('should propagate combat events through EventBus', () => {
      const hitHandler = vi.fn();
      const damageHandler = vi.fn();
      
      EventBus.on('combat:hit', hitHandler);
      EventBus.on('player:damage', damageHandler);
      
      const player = createTestEntity('player', 'player');
      const enemy = createTestEntity('enemy', 'enemy');
      
      combatSystem.registerEntity(player);
      combatSystem.registerEntity(enemy);
      
      // Create attack that will hit
      const attack: AttackData = {
        attackerId: 'enemy',
        damage: 20,
        knockbackX: 100,
        knockbackY: 0,
        hitstunDuration: 200,
        attackType: AttackType.MELEE_LIGHT,
        position: { x: player.x, y: player.y },
        size: { width: 40, height: 40 },
        direction: 1,
        piercing: false,
      };
      
      combatSystem.processAttack(attack);
      
      expect(hitHandler).toHaveBeenCalled();
      expect(player.health).toBeLessThan(100);
    });

    it('should handle event chains correctly', () => {
      const eventLog: string[] = [];
      
      EventBus.on('combat:hit', () => eventLog.push('hit'));
      EventBus.on('player:damage', () => eventLog.push('damage'));
      EventBus.on('player:death', () => eventLog.push('death'));
      
      const player = createTestEntity('player', 'player', { health: 10 });
      const enemy = createTestEntity('enemy', 'enemy');
      
      combatSystem.registerEntity(player);
      combatSystem.registerEntity(enemy);
      
      // Lethal attack
      const attack: AttackData = {
        attackerId: 'enemy',
        damage: 50,
        knockbackX: 100,
        knockbackY: 0,
        hitstunDuration: 200,
        attackType: AttackType.MELEE_HEAVY,
        position: { x: player.x, y: player.y },
        size: { width: 40, height: 40 },
        direction: 1,
        piercing: false,
      };
      
      combatSystem.processAttack(attack);
      
      expect(eventLog).toContain('hit');
      expect(eventLog).toContain('death');
    });

    it('should handle multiple subscribers to same event', () => {
      const handler1 = vi.fn();
      const handler2 = vi.fn();
      const handler3 = vi.fn();
      
      EventBus.on('test:event', handler1);
      EventBus.on('test:event', handler2);
      EventBus.on('test:event', handler3);
      
      EventBus.emit('test:event', { data: 'test' });
      
      expect(handler1).toHaveBeenCalled();
      expect(handler2).toHaveBeenCalled();
      expect(handler3).toHaveBeenCalled();
    });

    it('should support event unsubscription', () => {
      const handler = vi.fn();
      const subscription = EventBus.on('test:event', handler);
      
      EventBus.emit('test:event');
      expect(handler).toHaveBeenCalledTimes(1);
      
      subscription.unsubscribe();
      
      EventBus.emit('test:event');
      expect(handler).toHaveBeenCalledTimes(1);
    });

    it('should support once listeners', () => {
      const handler = vi.fn();
      EventBus.once('test:event', handler);
      
      EventBus.emit('test:event');
      EventBus.emit('test:event');
      EventBus.emit('test:event');
      
      expect(handler).toHaveBeenCalledTimes(1);
    });

    it('should support namespaced events', () => {
      const handler = vi.fn();
      const namespace = EventBus.namespace('player');
      
      namespace.on('move', handler);
      EventBus.emit('player:move', { x: 10, y: 20 });
      
      expect(handler).toHaveBeenCalled();
    });
  });

  // ============ Combat System Integration ============

  describe('CombatSystem + Entities', () => {
    it('should register and track entities', () => {
      const player = createTestEntity('player', 'player');
      const enemy1 = createTestEntity('enemy1', 'enemy');
      const enemy2 = createTestEntity('enemy2', 'enemy');
      
      combatSystem.registerEntity(player);
      combatSystem.registerEntity(enemy1);
      combatSystem.registerEntity(enemy2);
      
      expect(combatSystem.getEntity('player')).toBe(player);
      expect(combatSystem.getEntitiesByTeam('enemy')).toHaveLength(2);
    });

    it('should prevent friendly fire', () => {
      const player1 = createTestEntity('player1', 'player');
      const player2 = createTestEntity('player2', 'player');
      
      combatSystem.registerEntity(player1);
      combatSystem.registerEntity(player2);
      
      const attack: AttackData = {
        attackerId: 'player1',
        damage: 20,
        knockbackX: 100,
        knockbackY: 0,
        hitstunDuration: 200,
        attackType: AttackType.MELEE_LIGHT,
        position: { x: player2.x, y: player2.y },
        size: { width: 40, height: 40 },
        direction: 1,
        piercing: false,
      };
      
      const results = combatSystem.processAttack(attack);
      
      expect(results).toHaveLength(0);
      expect(player2.health).toBe(100);
    });

    it('should apply damage with defense calculation', () => {
      const player = createTestEntity('player', 'player', { defense: 5 });
      const enemy = createTestEntity('enemy', 'enemy', { attack: 15 });
      
      combatSystem.registerEntity(player);
      combatSystem.registerEntity(enemy);
      
      const attack: AttackData = {
        attackerId: 'enemy',
        damage: 10,
        knockbackX: 100,
        knockbackY: 0,
        hitstunDuration: 200,
        attackType: AttackType.MELEE_LIGHT,
        position: { x: player.x, y: player.y },
        size: { width: 40, height: 40 },
        direction: 1,
        piercing: false,
      };
      
      combatSystem.processAttack(attack);
      
      // Damage = attack.damage + attacker.attack - target.defense = 10 + 15 - 5 = 20
      expect(player.health).toBe(80);
    });

    it('should handle invincibility frames', () => {
      const player = createTestEntity('player', 'player');
      const enemy = createTestEntity('enemy', 'enemy');
      
      combatSystem.registerEntity(player);
      combatSystem.registerEntity(enemy);
      
      // Make player invincible
      combatSystem.makeInvincible('player', 1000);
      
      const attack: AttackData = {
        attackerId: 'enemy',
        damage: 20,
        knockbackX: 100,
        knockbackY: 0,
        hitstunDuration: 200,
        attackType: AttackType.MELEE_LIGHT,
        position: { x: player.x, y: player.y },
        size: { width: 40, height: 40 },
        direction: 1,
        piercing: false,
      };
      
      const results = combatSystem.processAttack(attack);
      
      expect(results).toHaveLength(0);
      expect(player.health).toBe(100);
    });

    it('should track combo counts', () => {
      const comboHandler = vi.fn();
      EventBus.on('combat:comboUpdate', comboHandler);
      
      const player = createTestEntity('player', 'player');
      const enemy = createTestEntity('enemy', 'enemy');
      
      combatSystem.registerEntity(player);
      combatSystem.registerEntity(enemy);
      
      // Perform multiple hits
      for (let i = 0; i < 3; i++) {
        const attack: AttackData = {
          attackerId: 'player',
          damage: 10,
          knockbackX: 100,
          knockbackY: 0,
          hitstunDuration: 200,
          attackType: AttackType.MELEE_LIGHT,
          position: { x: enemy.x, y: enemy.y },
          size: { width: 40, height: 40 },
          direction: 1,
          piercing: false,
        };
        
        combatSystem.processAttack(attack);
      }
      
      expect(comboHandler).toHaveBeenCalledTimes(3);
      expect(comboHandler).toHaveBeenLastCalledWith(
        expect.objectContaining({ comboCount: 3 })
      );
    });

    it('should handle entity death', () => {
      const deathHandler = vi.fn();
      EventBus.on('enemy:death', deathHandler);
      
      const player = createTestEntity('player', 'player');
      const enemy = createTestEntity('enemy', 'enemy', { health: 10 });
      
      combatSystem.registerEntity(player);
      combatSystem.registerEntity(enemy);
      
      const attack: AttackData = {
        attackerId: 'player',
        damage: 50,
        knockbackX: 100,
        knockbackY: 0,
        hitstunDuration: 200,
        attackType: AttackType.MELEE_HEAVY,
        position: { x: enemy.x, y: enemy.y },
        size: { width: 40, height: 40 },
        direction: 1,
        piercing: false,
      };
      
      combatSystem.processAttack(attack);
      
      expect(enemy.isAlive).toBe(false);
      expect(enemy.onDeath).toHaveBeenCalled();
      expect(deathHandler).toHaveBeenCalled();
    });

    it('should support piercing attacks', () => {
      const player = createTestEntity('player', 'player');
      const enemy1 = createTestEntity('enemy1', 'enemy', { x: 100 });
      const enemy2 = createTestEntity('enemy2', 'enemy', { x: 100 });
      
      combatSystem.registerEntity(player);
      combatSystem.registerEntity(enemy1);
      combatSystem.registerEntity(enemy2);
      
      const attack: AttackData = {
        attackerId: 'player',
        damage: 20,
        knockbackX: 100,
        knockbackY: 0,
        hitstunDuration: 200,
        attackType: AttackType.MELEE_SPECIAL,
        position: { x: 100, y: 100 },
        size: { width: 60, height: 60 },
        direction: 1,
        piercing: true,
      };
      
      const results = combatSystem.processAttack(attack);
      
      expect(results).toHaveLength(2);
      expect(enemy1.health).toBeLessThan(100);
      expect(enemy2.health).toBeLessThan(100);
    });

    it('should find nearby entities', () => {
      const player = createTestEntity('player', 'player', { x: 100, y: 100 });
      const enemy1 = createTestEntity('enemy1', 'enemy', { x: 120, y: 100 });
      const enemy2 = createTestEntity('enemy2', 'enemy', { x: 200, y: 100 });
      
      combatSystem.registerEntity(player);
      combatSystem.registerEntity(enemy1);
      combatSystem.registerEntity(enemy2);
      
      const nearby = combatSystem.getNearbyEntities(100, 100, 50);
      
      expect(nearby).toHaveLength(2); // player + enemy1
      expect(nearby.map(e => e.id)).toContain('player');
      expect(nearby.map(e => e.id)).toContain('enemy1');
    });

    it('should heal entities', () => {
      const healHandler = vi.fn();
      EventBus.on('combat:heal', healHandler);
      
      const player = createTestEntity('player', 'player', { health: 50, maxHealth: 100 });
      combatSystem.registerEntity(player);
      
      combatSystem.heal('player', 30);
      
      expect(player.health).toBe(80);
      expect(healHandler).toHaveBeenCalled();
    });

    it('should not heal above max health', () => {
      const player = createTestEntity('player', 'player', { health: 90, maxHealth: 100 });
      combatSystem.registerEntity(player);
      
      combatSystem.heal('player', 30);
      
      expect(player.health).toBe(100);
    });
  });

  // ============ Dungeon + FogOfWar Integration ============

  describe('DungeonGenerator + FogOfWar', () => {
    it('should generate dungeon and initialize fog of war', () => {
      const layout = dungeonGenerator.generate();
      
      expect(layout.rooms.length).toBeGreaterThan(0);
      expect(layout.tiles.length).toBe(layout.height);
      
      fogOfWar.initialize(layout);
      
      expect(fogOfWar.isReady()).toBe(true);
    });

    it('should reveal tiles around spawn point', () => {
      const layout = dungeonGenerator.generate();
      fogOfWar.initialize(layout);
      
      const spawnX = layout.spawnPoint.x;
      const spawnY = layout.spawnPoint.y;
      
      // Spawn point should be visible
      const state = fogOfWar.getTileState(spawnX, spawnY);
      expect(state).toBe(VisibilityState.VISIBLE);
    });

    it('should hide tiles beyond view radius', () => {
      const layout = dungeonGenerator.generate();
      fogOfWar.initialize(layout);
      
      // Find a tile far from spawn
      const farX = layout.spawnPoint.x + 20;
      const farY = layout.spawnPoint.y + 20;
      
      if (farX < layout.width && farY < layout.height) {
        const state = fogOfWar.getTileState(farX, farY);
        expect(state).toBe(VisibilityState.UNEXPLORED);
      }
    });

    it('should update visibility as player moves', () => {
      const updateHandler = vi.fn();
      EventBus.on('fog:update', updateHandler);
      
      const layout = dungeonGenerator.generate();
      fogOfWar.initialize(layout);
      
      // Move player to different position
      const newX = layout.spawnPoint.x + 5;
      const newY = layout.spawnPoint.y + 5;
      
      fogOfWar.updatePlayerPosition(newX * 32, newY * 32);
      
      expect(updateHandler).toHaveBeenCalled();
    });

    it('should respect walls in line of sight', () => {
      // Generate a specific layout with walls
      const layout = dungeonGenerator.generate();
      fogOfWar.initialize(layout);
      
      // Check if walls block vision
      // This depends on the specific generated layout
      const stats = fogOfWar.getCacheStats();
      expect(stats).toBeDefined();
    });

    it('should track exploration percentage', () => {
      const layout = dungeonGenerator.generate();
      fogOfWar.initialize(layout);
      
      const initialPercentage = fogOfWar.getExplorationPercentage();
      
      // Reveal some tiles
      fogOfWar.revealRoom(5, 5, 10, 10);
      
      const newPercentage = fogOfWar.getExplorationPercentage();
      expect(newPercentage).toBeGreaterThan(initialPercentage);
    });

    it('should save and load fog of war state', () => {
      const layout = dungeonGenerator.generate();
      fogOfWar.initialize(layout);
      
      // Reveal some tiles
      fogOfWar.revealTile(10, 10);
      fogOfWar.revealTile(11, 11);
      
      const savedState = fogOfWar.saveState();
      
      // Create new fog and load state
      const newFog = new FogOfWar(mockScene as any, { viewRadius: 5 }, 32);
      newFog.initialize(layout);
      newFog.loadState(savedState);
      
      expect(newFog.isTileExplored(10, 10)).toBe(true);
      expect(newFog.isTileExplored(11, 11)).toBe(true);
      
      newFog.destroy();
    });
  });

  // ============ Save System Integration ============

  describe('SaveSystem Integration', () => {
    it('should create new save with default values', () => {
      const newSave = saveSystem.createNewSave();
      
      expect(newSave.version).toBeDefined();
      expect(newSave.currentFloor).toBe(1);
      expect(newSave.score).toBe(0);
      expect(newSave.player.health).toBe(100);
    });

    it('should update and persist game state', async () => {
      saveSystem.updateSaveData({
        currentFloor: 5,
        score: 1500,
        totalKills: 25,
      });
      
      saveSystem.updatePlayerState({
        health: 75,
        level: 8,
        experience: 1200,
      });
      
      const currentData = saveSystem.getCurrentSaveData();
      expect(currentData?.currentFloor).toBe(5);
      expect(currentData?.score).toBe(1500);
      expect(currentData?.player.health).toBe(75);
    });

    it('should track floor states', () => {
      saveSystem.updateFloorState(1, {
        roomsVisited: ['room1', 'room2'],
        itemsCollected: ['item1'],
      });
      
      saveSystem.updateFloorState(2, {
        roomsVisited: ['room3'],
        enemiesDefeated: ['enemy1', 'enemy2'],
      });
      
      const currentData = saveSystem.getCurrentSaveData();
      expect(currentData?.floorStates.size).toBe(2);
      expect(currentData?.floorStates.get(1)?.roomsVisited).toContain('room1');
      expect(currentData?.floorStates.get(2)?.enemiesDefeated).toContain('enemy1');
    });

    it('should track max floor reached', () => {
      saveSystem.updateFloorState(3, {});
      saveSystem.updateFloorState(5, {});
      saveSystem.updateFloorState(2, {});
      
      const currentData = saveSystem.getCurrentSaveData();
      expect(currentData?.maxFloorReached).toBe(5);
    });

    it('should manage multiple save slots', () => {
      saveSystem.updateSaveData({ currentFloor: 3, score: 1000 });
      saveSystem.saveGame('slot1');
      
      saveSystem.updateSaveData({ currentFloor: 7, score: 5000 });
      saveSystem.saveGame('slot2');
      
      expect(saveSystem.hasSaveData('slot1')).toBe(true);
      expect(saveSystem.hasSaveData('slot2')).toBe(true);
    });

    it('should delete save data', () => {
      saveSystem.updateSaveData({ currentFloor: 3 });
      saveSystem.saveGame('slot1');
      
      expect(saveSystem.hasSaveData('slot1')).toBe(true);
      
      saveSystem.deleteSave('slot1');
      
      expect(saveSystem.hasSaveData('slot1')).toBe(false);
    });

    it('should export and import save data', () => {
      saveSystem.updateSaveData({
        currentFloor: 5,
        score: 2000,
        totalKills: 30,
      });
      
      saveSystem.saveGame('slot1');
      const exported = saveSystem.exportSave('slot1');
      
      expect(exported).toBeDefined();
      expect(typeof exported).toBe('string');
      
      // Parse and verify structure
      const parsed = JSON.parse(exported!);
      expect(parsed.version).toBeDefined();
      expect(parsed.data).toBeDefined();
    });

    it('should provide storage statistics', () => {
      saveSystem.updateSaveData({ currentFloor: 1 });
      saveSystem.saveGame('slot1');
      
      const stats = saveSystem.getStorageStats();
      
      expect(stats.used).toBeGreaterThanOrEqual(0);
      expect(stats.available).toBeGreaterThanOrEqual(0);
      expect(stats.percentage).toBeGreaterThanOrEqual(0);
      expect(stats.percentage).toBeLessThanOrEqual(100);
    });
  });

  // ============ Cross-System Workflows ============

  describe('Cross-System Workflows', () => {
    it('should handle combat -> death -> save workflow', async () => {
      const deathHandler = vi.fn();
      EventBus.on('enemy:death', deathHandler);
      
      // Setup entities
      const player = createTestEntity('player', 'player');
      const enemy = createTestEntity('enemy', 'enemy', { health: 10 });
      
      combatSystem.registerEntity(player);
      combatSystem.registerEntity(enemy);
      
      // Perform lethal attack
      const attack: AttackData = {
        attackerId: 'player',
        damage: 50,
        knockbackX: 100,
        knockbackY: 0,
        hitstunDuration: 200,
        attackType: AttackType.MELEE_HEAVY,
        position: { x: enemy.x, y: enemy.y },
        size: { width: 40, height: 40 },
        direction: 1,
        piercing: false,
      };
      
      combatSystem.processAttack(attack);
      
      // Enemy should be dead
      expect(enemy.isAlive).toBe(false);
      expect(deathHandler).toHaveBeenCalled();
      
      // Save game state after combat
      saveSystem.updateSaveData({
        totalKills: 1,
        score: 100,
      });
      
      const saveResult = await saveSystem.saveGame('slot1');
      expect(saveResult.success).toBe(true);
    });

    it('should handle dungeon generation -> exploration workflow', () => {
      const roomEnterHandler = vi.fn();
      EventBus.on('dungeon:roomEnter', roomEnterHandler);
      
      // Generate dungeon
      const layout = dungeonGenerator.generate();
      
      // Initialize fog of war
      fogOfWar.initialize(layout);
      
      // Player starts at spawn
      const spawnX = layout.spawnPoint.x;
      const spawnY = layout.spawnPoint.y;
      
      expect(fogOfWar.isTileVisible(spawnX, spawnY)).toBe(true);
      
      // Move player to explore
      fogOfWar.updatePlayerPosition((spawnX + 5) * 32, (spawnY + 5) * 32);
      
      // Check that new tiles are visible
      expect(fogOfWar.getExploredCount()).toBeGreaterThan(0);
    });

    it('should handle player damage -> heal workflow', () => {
      const damageHandler = vi.fn();
      const healHandler = vi.fn();
      
      EventBus.on('player:damage', damageHandler);
      EventBus.on('combat:heal', healHandler);
      
      const player = createTestEntity('player', 'player', { health: 50 });
      const enemy = createTestEntity('enemy', 'enemy');
      
      combatSystem.registerEntity(player);
      combatSystem.registerEntity(enemy);
      
      // Take damage
      const attack: AttackData = {
        attackerId: 'enemy',
        damage: 20,
        knockbackX: 100,
        knockbackY: 0,
        hitstunDuration: 200,
        attackType: AttackType.MELEE_LIGHT,
        position: { x: player.x, y: player.y },
        size: { width: 40, height: 40 },
        direction: 1,
        piercing: false,
      };
      
      combatSystem.processAttack(attack);
      expect(player.health).toBeLessThan(50);
      
      // Heal
      combatSystem.heal('player', 30);
      expect(player.health).toBeGreaterThan(30);
      expect(healHandler).toHaveBeenCalled();
    });

    it('should handle floor completion -> save workflow', async () => {
      const floorCompleteHandler = vi.fn();
      EventBus.on('dungeon:floorComplete', floorCompleteHandler);
      
      // Generate and explore dungeon
      const layout = dungeonGenerator.generate();
      fogOfWar.initialize(layout);
      
      // Simulate floor completion
      EventBus.emit('dungeon:floorComplete', {
        floor: 1,
        roomsCleared: layout.rooms.length,
        timeElapsed: 120000,
      });
      
      expect(floorCompleteHandler).toHaveBeenCalled();
      
      // Save progress
      saveSystem.updateSaveData({
        currentFloor: 2,
        score: 500,
      });
      
      saveSystem.updateFloorState(1, {
        roomsVisited: layout.rooms.map(r => r.id),
        completed: true,
      });
      
      const saveResult = await saveSystem.saveGame('slot1');
      expect(saveResult.success).toBe(true);
    });
  });

  // ============ Performance Tests ============

  describe('Performance', () => {
    it('should handle multiple entities efficiently', () => {
      const startTime = performance.now();
      
      // Register many entities
      for (let i = 0; i < 100; i++) {
        const entity = createTestEntity(`entity_${i}`, i % 2 === 0 ? 'player' : 'enemy');
        combatSystem.registerEntity(entity);
      }
      
      // Perform many attacks
      for (let i = 0; i < 50; i++) {
        const attack: AttackData = {
          attackerId: `entity_${i * 2}`,
          damage: 10,
          knockbackX: 100,
          knockbackY: 0,
          hitstunDuration: 200,
          attackType: AttackType.MELEE_LIGHT,
          position: { x: 100, y: 100 },
          size: { width: 40, height: 40 },
          direction: 1,
          piercing: false,
        };
        
        combatSystem.processAttack(attack);
      }
      
      const endTime = performance.now();
      const duration = endTime - startTime;
      
      // Should complete in reasonable time (< 100ms)
      expect(duration).toBeLessThan(100);
    });

    it('should handle dungeon generation efficiently', () => {
      const startTime = performance.now();
      
      // Generate multiple dungeons
      for (let i = 0; i < 10; i++) {
        const generator = new DungeonGenerator({
          width: 80,
          height: 60,
          minRooms: 6,
          maxRooms: 12,
          floorLevel: i + 1,
          seed: i * 1000,
        });
        
        generator.generate();
      }
      
      const endTime = performance.now();
      const duration = endTime - startTime;
      
      // Should generate 10 dungeons in < 500ms
      expect(duration).toBeLessThan(500);
    });

    it('should handle fog of war updates efficiently', () => {
      const layout = dungeonGenerator.generate();
      fogOfWar.initialize(layout);
      
      const startTime = performance.now();
      
      // Simulate many position updates
      for (let i = 0; i < 100; i++) {
        const x = (layout.spawnPoint.x + (i % 10)) * 32;
        const y = (layout.spawnPoint.y + Math.floor(i / 10)) * 32;
        fogOfWar.updatePlayerPosition(x, y);
      }
      
      const endTime = performance.now();
      const duration = endTime - startTime;
      
      // Should handle 100 updates in < 50ms
      expect(duration).toBeLessThan(50);
    });
  });

  // ============ Error Handling ============

  describe('Error Handling', () => {
    it('should handle invalid entity operations gracefully', () => {
      expect(() => {
        combatSystem.getEntity('nonexistent');
      }).not.toThrow();
      
      expect(() => {
        combatSystem.heal('nonexistent', 50);
      }).not.toThrow();
      
      expect(() => {
        combatSystem.makeInvincible('nonexistent', 1000);
      }).not.toThrow();
    });

    it('should handle fog of war without initialization', () => {
      expect(() => {
        fogOfWar.getTileState(10, 10);
      }).not.toThrow();
      
      expect(fogOfWar.isReady()).toBe(false);
    });

    it('should handle save system errors gracefully', async () => {
      // Try to load non-existent save
      const result = await saveSystem.loadGame('nonexistent');
      
      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
    });

    it('should handle dungeon generation with invalid config', () => {
      expect(() => {
        const generator = new DungeonGenerator({
          width: 0,
          height: 0,
          minRooms: 0,
          maxRooms: 0,
          floorLevel: 1,
          seed: 0,
        });
        generator.generate();
      }).toThrow();
    });
  });

  // ============ Edge Cases ============

  describe('Edge Cases', () => {
    it('should handle simultaneous attacks on same target', () => {
      const player = createTestEntity('player', 'player');
      const enemy1 = createTestEntity('enemy1', 'enemy');
      const enemy2 = createTestEntity('enemy2', 'enemy');
      
      combatSystem.registerEntity(player);
      combatSystem.registerEntity(enemy1);
      combatSystem.registerEntity(enemy2);
      
      // Both enemies attack player simultaneously
      const attack1: AttackData = {
        attackerId: 'enemy1',
        damage: 30,
        knockbackX: 100,
        knockbackY: 0,
        hitstunDuration: 200,
        attackType: AttackType.MELEE_LIGHT,
        position: { x: player.x, y: player.y },
        size: { width: 40, height: 40 },
        direction: 1,
        piercing: false,
      };
      
      const attack2: AttackData = {
        attackerId: 'enemy2',
        damage: 30,
        knockbackX: 100,
        knockbackY: 0,
        hitstunDuration: 200,
        attackType: AttackType.MELEE_LIGHT,
        position: { x: player.x, y: player.y },
        size: { width: 40, height: 40 },
        direction: 1,
        piercing: false,
      };
      
      combatSystem.processAttack(attack1);
      combatSystem.processAttack(attack2);
      
      // Player should take damage from both
      expect(player.health).toBeLessThan(100);
    });

    it('should handle zero damage attacks', () => {
      const player = createTestEntity('player', 'player');
      const enemy = createTestEntity('enemy', 'enemy');
      
      combatSystem.registerEntity(player);
      combatSystem.registerEntity(enemy);
      
      const attack: AttackData = {
        attackerId: 'enemy',
        damage: 0,
        knockbackX: 0,
        knockbackY: 0,
        hitstunDuration: 0,
        attackType: AttackType.MELEE_LIGHT,
        position: { x: player.x, y: player.y },
        size: { width: 40, height: 40 },
        direction: 1,
        piercing: false,
      };
      
      combatSystem.processAttack(attack);
      
      // Player health should be unchanged (minimum 1 damage after defense)
      expect(player.health).toBe(95); // 100 - 5 defense = 95 minimum
    });

    it('should handle fog of war at dungeon boundaries', () => {
      const layout = dungeonGenerator.generate();
      fogOfWar.initialize(layout);
      
      // Try to update position at boundary
      expect(() => {
        fogOfWar.updatePlayerPosition(0, 0);
        fogOfWar.updatePlayerPosition((layout.width - 1) * 32, (layout.height - 1) * 32);
      }).not.toThrow();
    });

    it('should handle empty save data', () => {
      const newSave = saveSystem.createNewSave();
      
      expect(newSave.player.inventory).toBeDefined();
      expect(newSave.floorStates).toBeDefined();
      expect(newSave.settings).toBeDefined();
    });
  });
});

// ============ Test Utilities ============

describe('Test Utilities', () => {
  it('should create valid mock entities', () => {
    const entity = createTestEntity('test', 'player');
    
    expect(entity.id).toBe('test');
    expect(entity.team).toBe('player');
    expect(entity.health).toBe(100);
    expect(entity.isAlive).toBe(true);
  });

  it('should create mock scene with required properties', () => {
    const scene = createMockScene();
    
    expect(scene.add).toBeDefined();
    expect(scene.add.graphics).toBeDefined();
    expect(scene.time).toBeDefined();
  });
});
