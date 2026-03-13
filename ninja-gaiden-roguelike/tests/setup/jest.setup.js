// Jest setup file
// Add any global test setup here

// Create a mock canvas context with all required methods
const createMockContext = () => {
  const mockGradient = {
    addColorStop: () => {}
  };
  
  return {
    fillRect: () => {},
    clearRect: () => {},
    getImageData: (x, y, w, h) => ({
      data: new Array(w * h * 4),
    }),
    putImageData: () => {},
    createImageData: () => [],
    setTransform: () => {},
    drawImage: () => {},
    save: () => {},
    fillText: () => {},
    restore: () => {},
    beginPath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    closePath: () => {},
    stroke: () => {},
    translate: () => {},
    scale: () => {},
    rotate: () => {},
    arc: () => {},
    fill: () => {},
    measureText: () => ({ width: 0 }),
    transform: () => {},
    rect: () => {},
    clip: () => {},
    ellipse: () => {},
    // Gradient support
    createLinearGradient: () => mockGradient,
    createRadialGradient: () => mockGradient,
    // Curve support
    quadraticCurveTo: () => {},
    bezierCurveTo: () => {},
    arcTo: () => {},
    // State
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    imageSmoothingEnabled: false
  };
};

// Mock canvas for Phaser tests
global.HTMLCanvasElement.prototype.getContext = () => createMockContext();

// Mock requestAnimationFrame
global.requestAnimationFrame = (cb) => setTimeout(cb, 0);
global.cancelAnimationFrame = (id) => clearTimeout(id);

// Mock ResizeObserver
global.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// Mock WebGL
global.WebGLRenderingContext = function() {};

// Mock Image
global.Image = class Image {
  constructor() {
    this.onload = null;
    this.onerror = null;
  }
};

// Suppress console errors during tests
const originalConsoleError = console.error;
console.error = (...args) => {
  // Suppress Phaser WebGL warnings in tests
  if (args[0]?.includes?.('WebGL')) return;
  originalConsoleError(...args);
};
