/**
 * Jest test setup file
 * Configures global test environment for Ninja Dungeon RL
 */

// Mock Phaser for testing
global.Phaser = {
  AUTO: 0,
  Scale: {
    FIT: 'FIT',
    CENTER_BOTH: 'CENTER_BOTH'
  },
  Game: jest.fn().mockImplementation(() => ({
    events: { on: jest.fn() },
    scene: { scenes: [] },
    destroy: jest.fn()
  })),
  Scene: class MockScene {
    constructor() {}
  },
  Types: {
    Core: {
      GameConfig: {}
    }
  }
} as any;

// Mock TensorFlow.js for testing
global.tf = {
  sequential: jest.fn(() => ({
    add: jest.fn(),
    compile: jest.fn(),
    predict: jest.fn(),
    fit: jest.fn(),
    getWeights: jest.fn(() => []),
    setWeights: jest.fn(),
    dispose: jest.fn()
  })),
  layers: {
    dense: jest.fn()
  },
  train: {
    adam: jest.fn()
  },
  tensor: jest.fn(),
  tensor2d: jest.fn(),
  tidy: jest.fn((fn) => fn()),
  dispose: jest.fn(),
  memory: jest.fn(() => ({ numTensors: 0, numBytes: 0 })),
  ready: jest.fn(() => Promise.resolve())
} as any;

// Mock localStorage
const localStorageMock = {
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
  clear: jest.fn(),
  length: 0,
  key: jest.fn()
};
global.localStorage = localStorageMock;

// Mock requestAnimationFrame
global.requestAnimationFrame = jest.fn((cb) => setTimeout(cb, 16));
global.cancelAnimationFrame = jest.fn();

// Mock performance
global.performance = {
  now: jest.fn(() => Date.now()),
  mark: jest.fn(),
  measure: jest.fn(),
  clearMarks: jest.fn(),
  clearMeasures: jest.fn()
} as any;

// Suppress console output during tests unless DEBUG is set
if (!process.env.DEBUG) {
  global.console = {
    ...console,
    log: jest.fn(),
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn()
  };
}

// Clean up after each test
afterEach(() => {
  jest.clearAllMocks();
});
