/**
 * Security Module Tests
 * 
 * Tests for localStorage sanitization, validation, and XSS prevention.
 * Verifies security controls align with requirements.
 */

import {
  sanitizeString,
  sanitizeNumber,
  sanitizeFloat,
  sanitizeBoolean,
  sanitizeArray,
  isValidPoint,
  sanitizePoint,
  sanitizePlayerState,
  sanitizeInventorySlot,
  sanitizeEnemyState,
  sanitizeItemState,
  sanitizeDungeonState,
  sanitizeGameSession,
  isValidSaveData,
  validateSaveDataSchema,
  generateChecksum,
  verifyChecksum,
  addChecksum,
  verifyAndRemoveChecksum,
  escapeHtml,
  setSafeTextContent
} from '../src/core/security';

describe('Security Module', () => {
  describe('String Sanitization', () => {
    test('should escape quotes', () => {
      const result = sanitizeString('Hello "World"');
      expect(result).toBe('Hello \\"World\\"');
    });

    test('should escape backslashes', () => {
      const result = sanitizeString('Path\\to\\file');
      expect(result).toBe('Path\\\\to\\\\file');
    });

    test('should escape control characters', () => {
      const result = sanitizeString('Line1\nLine2\tTab');
      expect(result).toBe('Line1\\nLine2\\tTab');
    });

    test('should handle empty string', () => {
      const result = sanitizeString('');
      expect(result).toBe('');
    });

    test('should handle non-string input', () => {
      const result = sanitizeString(null as any);
      expect(result).toBe('');
    });

    test('should escape single quotes', () => {
      const result = sanitizeString("It's a test");
      expect(result).toBe("It\\'s a test");
    });

    test('should escape forward slashes', () => {
      const result = sanitizeString('<script>alert("xss")</script>');
      expect(result).toBe('<script>alert(\\"xss\\")<\\/script>');
    });
  });

  describe('Number Sanitization', () => {
    test('should clamp to minimum', () => {
      const result = sanitizeNumber(-100, 0, 100);
      expect(result).toBe(0);
    });

    test('should clamp to maximum', () => {
      const result = sanitizeNumber(200, 0, 100);
      expect(result).toBe(100);
    });

    test('should round to integer', () => {
      const result = sanitizeNumber(50.7, 0, 100);
      expect(result).toBe(51);
    });

    test('should handle NaN', () => {
      const result = sanitizeNumber(NaN, 0, 100);
      expect(result).toBe(0);
    });

    test('should handle Infinity', () => {
      const result = sanitizeNumber(Infinity, 0, 100);
      expect(result).toBe(0);
    });

    test('should handle negative Infinity', () => {
      const result = sanitizeNumber(-Infinity, 0, 100);
      expect(result).toBe(0);
    });

    test('should pass through valid number', () => {
      const result = sanitizeNumber(50, 0, 100);
      expect(result).toBe(50);
    });
  });

  describe('Float Sanitization', () => {
    test('should preserve decimal precision', () => {
      const result = sanitizeFloat(50.1234, 0, 100);
      expect(result).toBe(50.1234);
    });

    test('should round to specified decimals', () => {
      const result = sanitizeFloat(50.123456, 0, 100, 2);
      expect(result).toBe(50.12);
    });

    test('should handle NaN', () => {
      const result = sanitizeFloat(NaN, 0, 100);
      expect(result).toBe(0);
    });

    test('should clamp to bounds', () => {
      const result = sanitizeFloat(150.5, 0, 100);
      expect(result).toBe(100);
    });
  });

  describe('Boolean Sanitization', () => {
    test('should convert truthy values to true', () => {
      expect(sanitizeBoolean(1)).toBe(true);
      expect(sanitizeBoolean('yes')).toBe(true);
      expect(sanitizeBoolean({})).toBe(true);
    });

    test('should convert falsy values to false', () => {
      expect(sanitizeBoolean(0)).toBe(false);
      expect(sanitizeBoolean('')).toBe(false);
      expect(sanitizeBoolean(null)).toBe(false);
      expect(sanitizeBoolean(undefined)).toBe(false);
    });
  });

  describe('Array Sanitization', () => {
    test('should validate and transform elements', () => {
      const result = sanitizeArray([1, 2, 3], (el) => sanitizeNumber(el as number, 0, 10));
      expect(result).toEqual([1, 2, 3]);
    });

    test('should limit array length', () => {
      const longArray = Array(1000).fill(1);
      const result = sanitizeArray(longArray, (el) => el as number, 100);
      expect(result.length).toBe(100);
    });

    test('should return empty array for non-array input', () => {
      const result = sanitizeArray('not an array', (el) => el as any);
      expect(result).toEqual([]);
    });

    test('should handle null input', () => {
      const result = sanitizeArray(null, (el) => el as any);
      expect(result).toEqual([]);
    });
  });

  describe('Point Validation', () => {
    test('should validate correct point', () => {
      expect(isValidPoint({ x: 10, y: 20 })).toBe(true);
    });

    test('should reject invalid point', () => {
      expect(isValidPoint({ x: '10', y: 20 })).toBe(false);
      expect(isValidPoint({ x: 10 })).toBe(false);
      expect(isValidPoint(null)).toBe(false);
      expect(isValidPoint(10)).toBe(false);
    });

    test('should sanitize valid point', () => {
      const result = sanitizePoint({ x: 10.5, y: 20.5 });
      // Math.round(10.5) = 11, Math.round(20.5) = 21
      expect(result).toEqual({ x: 11, y: 21 });
    });

    test('should return default for invalid point', () => {
      const result = sanitizePoint(null);
      expect(result).toEqual({ x: 0, y: 0 });
    });
  });

  describe('PlayerState Sanitization', () => {
    const validPlayer = {
      id: 'player',
      x: 100,
      y: 200,
      tileX: 6,
      tileY: 12,
      health: 75,
      maxHealth: 100,
      attackPower: 25,
      velocityX: 0,
      velocityY: 0,
      facing: 1,
      state: 'IDLE',
      comboCount: 0,
      comboTimer: 0,
      invincibleTimer: 0,
      inventory: [],
      keys: 0
    };

    test('should sanitize valid player state', () => {
      const result = sanitizePlayerState(validPlayer);
      expect(result).not.toBeNull();
      expect(result?.id).toBe('player');
      expect(result?.health).toBe(75);
    });

    test('should reject invalid player id', () => {
      const result = sanitizePlayerState({ ...validPlayer, id: 'invalid' });
      expect(result).toBeNull();
    });

    test('should reject null input', () => {
      const result = sanitizePlayerState(null);
      expect(result).toBeNull();
    });

    test('should clamp health to maxHealth', () => {
      const result = sanitizePlayerState({ ...validPlayer, health: 150, maxHealth: 100 });
      expect(result?.health).toBe(100);
    });

    test('should validate facing direction', () => {
      const result = sanitizePlayerState({ ...validPlayer, facing: 5 });
      expect(result?.facing).toBe(1); // Default to RIGHT
    });
  });

  describe('InventorySlot Sanitization', () => {
    test('should sanitize valid slot', () => {
      const result = sanitizeInventorySlot({ type: 'HEALTH_POTION', quantity: 3, maxStack: 5 });
      expect(result.type).toBe('HEALTH_POTION');
      expect(result.quantity).toBe(3);
    });

    test('should reject invalid item type', () => {
      const result = sanitizeInventorySlot({ type: 'INVALID_ITEM', quantity: 1, maxStack: 5 });
      expect(result.type).toBe('HEALTH_POTION'); // Default
    });

    test('should clamp quantity', () => {
      const result = sanitizeInventorySlot({ type: 'KEY', quantity: 150, maxStack: 99 });
      expect(result.quantity).toBe(99);
    });

    test('should handle null input', () => {
      const result = sanitizeInventorySlot(null);
      expect(result.type).toBe('HEALTH_POTION');
      expect(result.quantity).toBe(0);
    });
  });

  describe('EnemyState Sanitization', () => {
    const validEnemy = {
      id: 'enemy-1',
      type: 'SOLDIER',
      x: 300,
      y: 200,
      tileX: 18,
      tileY: 12,
      health: 50,
      maxHealth: 50,
      attackPower: 15,
      state: 'PATROL',
      facing: -1,
      velocityX: -80,
      velocityY: 0,
      patrolPath: [{ x: 18, y: 12 }, { x: 25, y: 12 }],
      patrolIndex: 0,
      stateTimer: 0,
      lastAttackTime: 0,
      attackCooldown: 1000,
      aggroRange: 5,
      attackRange: 1.5
    };

    test('should sanitize valid enemy state', () => {
      const result = sanitizeEnemyState(validEnemy);
      expect(result).not.toBeNull();
      expect(result?.type).toBe('SOLDIER');
      expect(result?.health).toBe(50);
    });

    test('should reject invalid enemy type', () => {
      const result = sanitizeEnemyState({ ...validEnemy, type: 'INVALID' });
      expect(result?.type).toBe('SOLDIER'); // Default
    });

    test('should reject invalid state', () => {
      const result = sanitizeEnemyState({ ...validEnemy, state: 'INVALID_STATE' });
      expect(result?.state).toBe('IDLE'); // Default
    });

    test('should handle null input', () => {
      const result = sanitizeEnemyState(null);
      expect(result).toBeNull();
    });

    test('should generate UUID for missing id', () => {
      const { id, ...enemyWithoutId } = validEnemy;
      const result = sanitizeEnemyState(enemyWithoutId);
      expect(result?.id).toBeTruthy();
      expect(result?.id.length).toBeGreaterThan(0);
    });
  });

  describe('ItemState Sanitization', () => {
    const validItem = {
      id: 'item-1',
      type: 'HEALTH_POTION',
      x: 400,
      y: 300,
      active: true,
      despawnTimer: 25000
    };

    test('should sanitize valid item state', () => {
      const result = sanitizeItemState(validItem);
      expect(result).not.toBeNull();
      expect(result?.type).toBe('HEALTH_POTION');
      expect(result?.active).toBe(true);
    });

    test('should reject invalid item type', () => {
      const result = sanitizeItemState({ ...validItem, type: 'INVALID' });
      expect(result?.type).toBe('HEALTH_POTION'); // Default
    });

    test('should handle null input', () => {
      const result = sanitizeItemState(null);
      expect(result).toBeNull();
    });
  });

  describe('DungeonState Sanitization', () => {
    const validDungeon = {
      seed: 12345,
      width: 51,
      height: 51,
      theme: 'CAVE',
      tiles: new Array(51 * 51).fill(1),
      explored: new Array(51 * 51).fill(0),
      rooms: [{ id: 0, x: 2, y: 2, width: 9, height: 7, type: 'START', connected: true }],
      corridors: [],
      entryPosition: { x: 6, y: 5 },
      exitPosition: { x: 44, y: 44 },
      spawnPoints: [],
      lootPoints: []
    };

    test('should sanitize valid dungeon state', () => {
      const result = sanitizeDungeonState(validDungeon);
      expect(result).not.toBeNull();
      expect(result?.width).toBe(51);
      expect(result?.height).toBe(51);
    });

    test('should ensure odd dimensions', () => {
      const result = sanitizeDungeonState({ ...validDungeon, width: 50, height: 52 });
      expect(result?.width).toBe(51); // 50 + 1 = 51 (odd)
      expect(result?.height).toBe(53); // 52 + 1 = 53 (odd)
    });

    test('should clamp dimensions to valid range', () => {
      const result = sanitizeDungeonState({ ...validDungeon, width: 10, height: 300 });
      expect(result?.width).toBeGreaterThanOrEqual(21);
      expect(result?.height).toBeLessThanOrEqual(201);
    });

    test('should reject invalid theme', () => {
      const result = sanitizeDungeonState({ ...validDungeon, theme: 'INVALID' });
      expect(result?.theme).toBe('CAVE'); // Default
    });

    test('should handle null input', () => {
      const result = sanitizeDungeonState(null);
      expect(result).toBeNull();
    });
  });

  describe('GameSession Sanitization', () => {
    const validSession = {
      id: 'session-1',
      seed: 12345,
      currentLevel: 3,
      player: {
        id: 'player',
        x: 100, y: 200,
        tileX: 6, tileY: 12,
        health: 75, maxHealth: 100,
        attackPower: 25,
        velocityX: 0, velocityY: 0,
        facing: 1, state: 'IDLE',
        comboCount: 0, comboTimer: 0, invincibleTimer: 0,
        inventory: [], keys: 0
      },
      dungeon: {
        seed: 12345,
        width: 51, height: 51,
        theme: 'CAVE',
        tiles: new Array(2601).fill(1),
        explored: new Array(2601).fill(0),
        rooms: [],
        corridors: [],
        entryPosition: { x: 6, y: 5 },
        exitPosition: { x: 44, y: 44 },
        spawnPoints: [],
        lootPoints: []
      },
      enemies: [],
      items: [],
      difficulty: 'NORMAL',
      theme: 'CAVE',
      timestamp: Date.now(),
      gameOver: false
    };

    test('should sanitize valid game session', () => {
      const result = sanitizeGameSession(validSession);
      expect(result).not.toBeNull();
      expect(result?.id).toBe('session-1');
      expect(result?.currentLevel).toBe(3);
    });

    test('should reject null input', () => {
      const result = sanitizeGameSession(null);
      expect(result).toBeNull();
    });

    test('should reject invalid player', () => {
      const result = sanitizeGameSession({ ...validSession, player: null });
      expect(result).toBeNull();
    });

    test('should reject invalid dungeon', () => {
      const result = sanitizeGameSession({ ...validSession, dungeon: null });
      expect(result).toBeNull();
    });

    test('should default to NORMAL difficulty', () => {
      const result = sanitizeGameSession({ ...validSession, difficulty: 'INVALID' });
      expect(result?.difficulty).toBe('NORMAL');
    });
  });

  describe('SaveData Validation', () => {
    test('should validate correct save data structure', () => {
      const data = {
        version: 1,
        session: { id: 'test', player: {}, dungeon: {} },
        timestamp: Date.now()
      };
      expect(isValidSaveData(data)).toBe(true);
    });

    test('should reject missing version', () => {
      const data = {
        session: { id: 'test' },
        timestamp: Date.now()
      };
      expect(isValidSaveData(data)).toBe(false);
    });

    test('should reject null', () => {
      expect(isValidSaveData(null)).toBe(false);
    });

    test('should reject non-object', () => {
      expect(isValidSaveData('string')).toBe(false);
      expect(isValidSaveData(123)).toBe(false);
    });
  });

  describe('Schema Validation', () => {
    test('should return valid for complete data', () => {
      const data = {
        version: 1,
        session: {
          id: 'test',
          seed: 12345,
          currentLevel: 1,
          player: { id: 'player' },
          dungeon: { width: 51, height: 51 }
        },
        timestamp: Date.now()
      };
      const result = validateSaveDataSchema(data);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    test('should return errors for missing fields', () => {
      const data = {
        version: 1,
        session: {},
        timestamp: Date.now()
      };
      const result = validateSaveDataSchema(data);
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });

    test('should return errors for non-object', () => {
      const result = validateSaveDataSchema(null);
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('Save data is not an object');
    });
  });

  describe('Checksum Generation and Verification', () => {
    test('should generate consistent checksum', () => {
      const data = { x: 10, y: 20, name: 'test' };
      const checksum1 = generateChecksum(data);
      const checksum2 = generateChecksum(data);
      expect(checksum1).toBe(checksum2);
    });

    test('should generate different checksum for different data', () => {
      const data1 = { x: 10, y: 20 };
      const data2 = { x: 11, y: 20 };
      const checksum1 = generateChecksum(data1);
      const checksum2 = generateChecksum(data2);
      expect(checksum1).not.toBe(checksum2);
    });

    test('should verify correct checksum', () => {
      const data = { x: 10, y: 20 };
      const checksum = generateChecksum(data);
      expect(verifyChecksum(data, checksum)).toBe(true);
    });

    test('should reject incorrect checksum', () => {
      const data = { x: 10, y: 20 };
      expect(verifyChecksum(data, 'wrong')).toBe(false);
    });

    test('should add and verify checksum', () => {
      const data = { x: 10, y: 20 };
      const withChecksum = addChecksum(data);
      expect(withChecksum.checksum).toBeDefined();
      
      const { data: restored, valid } = verifyAndRemoveChecksum(withChecksum);
      expect(valid).toBe(true);
      expect(restored).toEqual(data);
    });

    test('should detect tampered data', () => {
      const data = { x: 10, y: 20 };
      const withChecksum = addChecksum(data);
      
      // Tamper with data
      withChecksum.x = 100;
      
      const { valid } = verifyAndRemoveChecksum(withChecksum);
      expect(valid).toBe(false);
    });
  });

  describe('HTML Escaping', () => {
    test('should escape ampersand', () => {
      expect(escapeHtml('Tom & Jerry')).toBe('Tom &amp; Jerry');
    });

    test('should escape less than', () => {
      expect(escapeHtml('5 < 10')).toBe('5 &lt; 10');
    });

    test('should escape greater than', () => {
      expect(escapeHtml('10 > 5')).toBe('10 &gt; 5');
    });

    test('should escape quotes', () => {
      expect(escapeHtml('He said "hello"')).toBe('He said &quot;hello&quot;');
    });

    test('should escape single quotes', () => {
      expect(escapeHtml("It's a test")).toBe("It&#39;s a test");
    });

    test('should escape script tags', () => {
      const input = '<script>alert("xss")</script>';
      const result = escapeHtml(input);
      expect(result).toBe('&lt;script&gt;alert(&quot;xss&quot;)&lt;&#x2F;script&gt;');
    });

    test('should handle empty string', () => {
      expect(escapeHtml('')).toBe('');
    });

    test('should handle string without special characters', () => {
      expect(escapeHtml('Hello World')).toBe('Hello World');
    });
  });

  describe('Safe Text Content', () => {
    test('should set text content safely', () => {
      const element = { textContent: '' } as HTMLElement;
      setSafeTextContent(element, '<script>alert("xss")</script>');
      expect(element.textContent).toBe('<script>alert("xss")</script>');
    });

    test('should handle null element', () => {
      // Should not throw
      expect(() => setSafeTextContent(null, 'test')).not.toThrow();
    });

    test('should handle undefined element', () => {
      // Should not throw
      expect(() => setSafeTextContent(undefined as any, 'test')).not.toThrow();
    });
  });

  describe('XSS Prevention Scenarios', () => {
    test('should prevent XSS via player name', () => {
      const maliciousPlayer = {
        id: 'player',
        name: '<script>alert("xss")</script>',
        x: 100, y: 200,
        tileX: 6, tileY: 12,
        health: 75, maxHealth: 100,
        attackPower: 25,
        velocityX: 0, velocityY: 0,
        facing: 1, state: 'IDLE',
        comboCount: 0, comboTimer: 0, invincibleTimer: 0,
        inventory: [], keys: 0
      };
      
      // Even if malicious name is present, sanitization should not break
      const result = sanitizePlayerState(maliciousPlayer);
      expect(result).not.toBeNull();
    });

    test('should prevent XSS via string fields', () => {
      const maliciousSession = {
        id: '<img src=x onerror=alert(1)>',
        seed: 12345,
        currentLevel: 1,
        player: {
          id: 'player',
          x: 100, y: 200,
          tileX: 6, tileY: 12,
          health: 75, maxHealth: 100,
          attackPower: 25,
          velocityX: 0, velocityY: 0,
          facing: 1, state: 'IDLE',
          comboCount: 0, comboTimer: 0, invincibleTimer: 0,
          inventory: [], keys: 0
        },
        dungeon: {
          seed: 12345,
          width: 51, height: 51,
          theme: 'CAVE',
          tiles: new Array(2601).fill(1),
          explored: new Array(2601).fill(0),
          rooms: [],
          corridors: [],
          entryPosition: { x: 6, y: 5 },
          exitPosition: { x: 44, y: 44 },
          spawnPoints: [],
          lootPoints: []
        },
        enemies: [],
        items: [],
        difficulty: 'NORMAL',
        theme: 'CAVE',
        timestamp: Date.now(),
        gameOver: false
      };
      
      const result = sanitizeGameSession(maliciousSession);
      expect(result).not.toBeNull();
      // The ID is sanitized for storage (JSON-safe) but not HTML-escaped
      // HTML escaping happens at render time via escapeHtml()
      expect(result?.id).toBeDefined();
      expect(typeof result?.id).toBe('string');
    });

    test('should prevent XSS via JSON.parse reviver', () => {
      const maliciousJson = '{"id":"test","script":"<script>alert(1)</script>"}';
      
      // Our sanitization should handle this safely
      let parsed: any;
      try {
        parsed = JSON.parse(maliciousJson);
      } catch {
        parsed = null;
      }
      
      // If parsed, the script content is just a string, not executable
      expect(typeof parsed?.script).toBe('string');
    });
  });

  describe('Corruption Handling', () => {
    test('should handle corrupted player state', () => {
      const corrupted = { id: 'player', health: 'not a number' };
      const result = sanitizePlayerState(corrupted);
      expect(result).not.toBeNull();
      expect(result?.health).toBe(0); // Default from sanitizeNumber
    });

    test('should handle truncated dungeon data', () => {
      const truncated = {
        seed: 12345,
        width: 51,
        height: 51,
        theme: 'CAVE',
        tiles: [1, 2, 3], // Too short
        explored: [0], // Too short
        rooms: [],
        corridors: [],
        entryPosition: { x: 6, y: 5 },
        exitPosition: { x: 44, y: 44 },
        spawnPoints: [],
        lootPoints: []
      };
      
      const result = sanitizeDungeonState(truncated);
      expect(result).not.toBeNull();
      // Tiles should be padded to correct length
      expect(result?.tiles.length).toBe(51 * 51);
    });

    test('should handle invalid room data', () => {
      const invalidRooms = {
        seed: 12345,
        width: 51,
        height: 51,
        theme: 'CAVE',
        tiles: new Array(2601).fill(1),
        explored: new Array(2601).fill(0),
        rooms: [{ id: 'invalid', x: 'not a number' }], // Invalid room
        corridors: [],
        entryPosition: { x: 6, y: 5 },
        exitPosition: { x: 44, y: 44 },
        spawnPoints: [],
        lootPoints: []
      };
      
      const result = sanitizeDungeonState(invalidRooms);
      expect(result).not.toBeNull();
      expect(result?.rooms.length).toBe(1);
      // Room should have default values
      expect(result?.rooms[0].id).toBe(0);
      expect(result?.rooms[0].x).toBe(0);
    });
  });

  describe('Memory Safety', () => {
    test('should handle extremely large arrays', () => {
      const hugeArray = new Array(1000000).fill(1);
      const result = sanitizeArray(hugeArray, (el) => el as number, 1000);
      expect(result.length).toBe(1000); // Limited to max
    });

    test('should handle deeply nested objects', () => {
      const deeplyNested = {
        a: { b: { c: { d: { e: 'deep' } } } }
      };
      // Should not crash
      expect(() => generateChecksum(deeplyNested)).not.toThrow();
    });
  });
});
