// Test setup file for vitest
// Provides global mocks and setup for testing

// Mock Phaser global (needed for imports that reference Phaser)
global.Phaser = {
  Math: {
    Distance: {
      Between: (x1: number, y1: number, x2: number, y2: number) => {
        const dx = x2 - x1;
        const dy = y2 - y1;
        return Math.sqrt(dx * dx + dy * dy);
      },
    },
    Angle: {
      Between: (x1: number, y1: number, x2: number, y2: number) => {
        return Math.atan2(y2 - y1, x2 - x1);
      },
    },
    Clamp: (value: number, min: number, max: number) => {
      return Math.min(Math.max(value, min), max);
    },
    SnapTo: (value: number, gap: number, start?: number) => {
      const _s = start ?? 0;
      return Math.round((value - _s) / gap) * gap + _s;
    },
  },
  Utils: {
    String: {
      Pad: (str: string, len: number, pad: string, dir: number) => {
        while (str.length < len) {
          str = dir === 0 ? pad + str : str + pad;
        }
        return str;
      },
    },
  },
} as any;

// Mock localStorage for browser environment tests
const localStorageMock = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
  clear: () => {},
  length: 0,
  key: () => null,
};
global.localStorage = localStorageMock as Storage;

// Mock IndexedDB for storage tests
global.indexedDB = {
  open: () => ({
    onsuccess: null,
    onerror: null,
    onupgradeneeded: null,
    result: null,
  }),
  deleteDatabase: () => ({
    onsuccess: null,
    onerror: null,
  }),
} as any;

console.log('Test environment initialized');
