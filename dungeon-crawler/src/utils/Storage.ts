// IndexedDB wrapper for persistent storage

const DB_NAME = 'DungeonCrawlerDB';
const DB_VERSION = 1;

interface StoreSchema {
  name: string;
  keyPath: string;
  indexes?: Array<{ name: string; keyPath: string; unique?: boolean }>;
}

const STORE_SCHEMAS: StoreSchema[] = [
  {
    name: 'training_sessions',
    keyPath: 'sessionId',
    indexes: [
      { name: 'createdAt', keyPath: 'createdAt' },
      { name: 'totalReward', keyPath: 'totalReward' },
    ],
  },
  {
    name: 'episodes',
    keyPath: 'episodeId',
    indexes: [
      { name: 'sessionId', keyPath: 'sessionId' },
      { name: 'totalReward', keyPath: 'totalReward' },
    ],
  },
  {
    name: 'game_saves',
    keyPath: 'saveId',
    indexes: [
      { name: 'timestamp', keyPath: 'timestamp' },
      { name: 'level', keyPath: 'level' },
    ],
  },
  {
    name: 'settings',
    keyPath: 'key',
  },
  {
    name: 'high_scores',
    keyPath: 'id',
    indexes: [
      { name: 'score', keyPath: 'score' },
      { name: 'date', keyPath: 'date' },
    ],
  },
];

export class Storage {
  private static instance: Storage;
  private db: IDBDatabase | null = null;
  private initPromise: Promise<void> | null = null;

  private constructor() {}

  static getInstance(): Storage {
    if (!Storage.instance) {
      Storage.instance = new Storage();
    }
    return Storage.instance;
  }

  /**
   * Initialize the database
   */
  async initialize(): Promise<void> {
    if (this.db) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onerror = () => {
        reject(new Error(`Failed to open database: ${request.error?.message}`));
      };

      request.onsuccess = () => {
        this.db = request.result;
        resolve();
      };

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        this.createStores(db);
      };
    });

    return this.initPromise;
  }

  private createStores(db: IDBDatabase): void {
    for (const schema of STORE_SCHEMAS) {
      if (!db.objectStoreNames.contains(schema.name)) {
        const store = db.createObjectStore(schema.name, {
          keyPath: schema.keyPath,
        });

        if (schema.indexes) {
          for (const index of schema.indexes) {
            store.createIndex(index.name, index.keyPath, {
              unique: index.unique ?? false,
            });
          }
        }
      }
    }
  }

  private async ensureInitialized(): Promise<void> {
    if (!this.db) {
      await this.initialize();
    }
  }

  /**
   * Get a value from a store
   */
  async get<T>(storeName: string, key: IDBValidKey): Promise<T | null> {
    await this.ensureInitialized();

    return new Promise((resolve, reject) => {
      const transaction = this.db!.transaction(storeName, 'readonly');
      const store = transaction.objectStore(storeName);
      const request = store.get(key);

      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result ?? null);
    });
  }

  /**
   * Get all values from a store
   */
  async getAll<T>(storeName: string): Promise<T[]> {
    await this.ensureInitialized();

    return new Promise((resolve, reject) => {
      const transaction = this.db!.transaction(storeName, 'readonly');
      const store = transaction.objectStore(storeName);
      const request = store.getAll();

      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result ?? []);
    });
  }

  /**
   * Put (add or update) a value in a store
   */
  async put<T>(storeName: string, value: T): Promise<void> {
    await this.ensureInitialized();

    return new Promise((resolve, reject) => {
      const transaction = this.db!.transaction(storeName, 'readwrite');
      const store = transaction.objectStore(storeName);
      const request = store.put(value);

      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve();
    });
  }

  /**
   * Add a value to a store (fails if key exists)
   */
  async add<T>(storeName: string, value: T): Promise<void> {
    await this.ensureInitialized();

    return new Promise((resolve, reject) => {
      const transaction = this.db!.transaction(storeName, 'readwrite');
      const store = transaction.objectStore(storeName);
      const request = store.add(value);

      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve();
    });
  }

  /**
   * Delete a value from a store
   */
  async delete(storeName: string, key: IDBValidKey): Promise<void> {
    await this.ensureInitialized();

    return new Promise((resolve, reject) => {
      const transaction = this.db!.transaction(storeName, 'readwrite');
      const store = transaction.objectStore(storeName);
      const request = store.delete(key);

      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve();
    });
  }

  /**
   * Clear all values from a store
   */
  async clear(storeName: string): Promise<void> {
    await this.ensureInitialized();

    return new Promise((resolve, reject) => {
      const transaction = this.db!.transaction(storeName, 'readwrite');
      const store = transaction.objectStore(storeName);
      const request = store.clear();

      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve();
    });
  }

  /**
   * Count values in a store
   */
  async count(storeName: string): Promise<number> {
    await this.ensureInitialized();

    return new Promise((resolve, reject) => {
      const transaction = this.db!.transaction(storeName, 'readonly');
      const store = transaction.objectStore(storeName);
      const request = store.count();

      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
    });
  }

  /**
   * Query by index
   */
  async getByIndex<T>(
    storeName: string,
    indexName: string,
    value: IDBValidKey
  ): Promise<T[]> {
    await this.ensureInitialized();

    return new Promise((resolve, reject) => {
      const transaction = this.db!.transaction(storeName, 'readonly');
      const store = transaction.objectStore(storeName);
      const index = store.index(indexName);
      const request = index.getAll(value);

      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result ?? []);
    });
  }

  /**
   * Get values within a range
   */
  async getRange<T>(
    storeName: string,
    indexName: string,
    lower: IDBValidKey,
    upper: IDBValidKey
  ): Promise<T[]> {
    await this.ensureInitialized();

    return new Promise((resolve, reject) => {
      const transaction = this.db!.transaction(storeName, 'readonly');
      const store = transaction.objectStore(storeName);
      const index = store.index(indexName);
      const range = IDBKeyRange.bound(lower, upper);
      const request = index.getAll(range);

      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result ?? []);
    });
  }

  /**
   * Batch put multiple values
   */
  async putBatch<T>(storeName: string, values: T[]): Promise<void> {
    await this.ensureInitialized();

    return new Promise((resolve, reject) => {
      const transaction = this.db!.transaction(storeName, 'readwrite');
      const store = transaction.objectStore(storeName);

      transaction.onerror = () => reject(transaction.error);
      transaction.oncomplete = () => resolve();

      for (const value of values) {
        store.put(value);
      }
    });
  }

  /**
   * Execute a transaction with multiple operations
   */
  async transaction<T>(
    storeName: string,
    mode: IDBTransactionMode,
    callback: (store: IDBObjectStore) => Promise<T>
  ): Promise<T> {
    await this.ensureInitialized();

    const transaction = this.db!.transaction(storeName, mode);
    const store = transaction.objectStore(storeName);

    return callback(store);
  }

  /**
   * Export database to JSON
   */
  async exportData(): Promise<Record<string, unknown[]>> {
    await this.ensureInitialized();

    const data: Record<string, unknown[]> = {};

    for (const schema of STORE_SCHEMAS) {
      data[schema.name] = await this.getAll(schema.name);
    }

    return data;
  }

  /**
   * Import data from JSON
   */
  async importData(data: Record<string, unknown[]>): Promise<void> {
    await this.ensureInitialized();

    for (const [storeName, values] of Object.entries(data)) {
      await this.clear(storeName);
      await this.putBatch(storeName, values);
    }
  }

  /**
   * Close the database connection
   */
  close(): void {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }
}

// Export singleton instance
export const storage = Storage.getInstance();

// Helper functions for common operations

export async function saveGameSettings(settings: Record<string, unknown>): Promise<void> {
  for (const [key, value] of Object.entries(settings)) {
    await storage.put('settings', { key, value });
  }
}

export async function loadGameSettings(): Promise<Record<string, unknown>> {
  const settings = await storage.getAll<{ key: string; value: unknown }>('settings');
  return settings.reduce((acc, { key, value }) => {
    acc[key] = value;
    return acc;
  }, {} as Record<string, unknown>);
}

export async function saveHighScore(score: number, level: number, playerName: string = 'Player'): Promise<void> {
  await storage.add('high_scores', {
    id: `score_${Date.now()}`,
    score,
    level,
    playerName,
    date: new Date().toISOString(),
  });
}

export async function getHighScores(limit: number = 10): Promise<Array<{ score: number; level: number; playerName: string; date: string }>> {
  const scores = await storage.getAll<{ score: number; level: number; playerName: string; date: string }>('high_scores');
  return scores.sort((a, b) => b.score - a.score).slice(0, limit);
}
