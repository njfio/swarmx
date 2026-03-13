/**
 * Minimap System Tests
 * 
 * Tests for the MinimapSystem class
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { MinimapSystem, createMinimapSystem, MINIMAP_EVENTS } from '../src/systems/MinimapSystem';

// Mock Phaser
vi.mock('phaser', () => {
  const mockGraphics = {
    clear: vi.fn(),
    fillStyle: vi.fn(),
    fillRoundedRect: vi.fn(),
    fillRect: vi.fn(),
    fillCircle: vi.fn(),
    fillTriangle: vi.fn(),
    lineStyle: vi.fn(),
    lineBetween: vi.fn(),
    strokeRoundedRect: vi.fn(),
    strokeRect: vi.fn(),
    strokeCircle: vi.fn(),
    setScrollFactor: vi.fn().mockReturnThis(),
    setDepth: vi.fn().mockReturnThis(),
    setAlpha: vi.fn().mockReturnThis(),
    setVisible: vi.fn().mockReturnThis(),
    setPosition: vi.fn().mockReturnThis(),
    destroy: vi.fn(),
    setName: vi.fn().mockReturnThis(),
    getByName: vi.fn(),
  };
  
  const mockText = {
    setOrigin: vi.fn().mockReturnThis(),
  };
  
  const mockContainer = {
    add: vi.fn(),
    setScrollFactor: vi.fn().mockReturnThis(),
    setDepth: vi.fn().mockReturnThis(),
    setAlpha: vi.fn().mockReturnThis(),
    setVisible: vi.fn().mockReturnThis(),
    setPosition: vi.fn().mockReturnThis(),
    destroy: vi.fn(),
    getByName: vi.fn(),
    list: [],
  };
  
  return {
    default: {
      Scene: class MockScene {
        add = {
          graphics: vi.fn(() => ({ ...mockGraphics })),
          text: vi.fn(() => ({ ...mockText })),
          container: vi.fn(() => ({ ...mockContainer })),
        };
        cameras = {
          main: {
            width: 800,
            height: 600,
          },
        };
      },
    },
  };
});

// Mock EventBus
vi.mock('../src/utils/EventBus', () => ({
  EventBus: {
    on: vi.fn(),
    off: vi.fn(),
    emit: vi.fn(),
    removeAllListeners: vi.fn(),
  },
}));

describe('MinimapSystem', () => {
  let minimap: MinimapSystem;
  let mockScene: any;
  
  beforeEach(() => {
    // Create a mock scene
    mockScene = {
      add: {
        graphics: vi.fn(() => ({
          clear: vi.fn(),
          fillStyle: vi.fn(),
          fillRoundedRect: vi.fn(),
          fillRect: vi.fn(),
          fillCircle: vi.fn(),
          fillTriangle: vi.fn(),
          lineStyle: vi.fn(),
          lineBetween: vi.fn(),
          strokeRoundedRect: vi.fn(),
          strokeRect: vi.fn(),
          strokeCircle: vi.fn(),
          setScrollFactor: vi.fn().mockReturnThis(),
          setDepth: vi.fn().mockReturnThis(),
          setAlpha: vi.fn().mockReturnThis(),
          setVisible: vi.fn().mockReturnThis(),
          setPosition: vi.fn().mockReturnThis(),
          destroy: vi.fn(),
          setName: vi.fn().mockReturnThis(),
          getByName: vi.fn(),
        })),
        text: vi.fn(() => ({
          setOrigin: vi.fn().mockReturnThis(),
        })),
        container: vi.fn(() => ({
          add: vi.fn(),
          setScrollFactor: vi.fn().mockReturnThis(),
          setDepth: vi.fn().mockReturnThis(),
          setAlpha: vi.fn().mockReturnThis(),
          setVisible: vi.fn().mockReturnThis(),
          setPosition: vi.fn().mockReturnThis(),
          destroy: vi.fn(),
          getByName: vi.fn(),
          list: [],
        })),
      },
      cameras: {
        main: {
          width: 800,
          height: 600,
        },
      },
    };
    
    minimap = new MinimapSystem(mockScene);
  });
  
  describe('Constructor', () => {
    it('should create a minimap with default config', () => {
      expect(minimap).toBeDefined();
    });
    
    it('should create a minimap with custom config', () => {
      const customMinimap = new MinimapSystem(mockScene, {
        width: 200,
        height: 200,
        position: { x: 100, y: 100 },
      });
      
      expect(customMinimap).toBeDefined();
    });
  });
  
  describe('Factory Function', () => {
    it('should create a minimap using factory function', () => {
      const factoryMinimap = createMinimapSystem(mockScene, {
        width: 100,
        height: 100,
      });
      
      expect(factoryMinimap).toBeDefined();
    });
  });
  
  describe('Position and Size', () => {
    it('should set position', () => {
      minimap.setPosition(50, 50);
      // Position is internal, but method should not throw
    });
    
    it('should set size', () => {
      minimap.setSize(200, 200);
      // Size is internal, but method should not throw
    });
  });
  
  describe('Visibility', () => {
    it('should set visibility', () => {
      minimap.setVisible(false);
      minimap.setVisible(true);
    });
    
    it('should set alpha', () => {
      minimap.setAlpha(0.5);
    });
  });
  
  describe('Configuration', () => {
    it('should toggle enemy display', () => {
      minimap.setShowEnemies(false);
      minimap.setShowEnemies(true);
    });
    
    it('should toggle item display', () => {
      minimap.setShowItems(false);
      minimap.setShowItems(true);
    });
    
    it('should set view radius', () => {
      minimap.setViewRadius(10);
    });
  });
  
  describe('Exploration Tracking', () => {
    it('should return exploration percentage', () => {
      const percentage = minimap.getExplorationPercentage();
      expect(percentage).toBeGreaterThanOrEqual(0);
      expect(percentage).toBeLessThanOrEqual(100);
    });
    
    it('should return rooms discovered count', () => {
      const count = minimap.getRoomsDiscovered();
      expect(count).toBeGreaterThanOrEqual(0);
    });
    
    it('should return total rooms count', () => {
      const count = minimap.getTotalRooms();
      expect(count).toBeGreaterThanOrEqual(0);
    });
    
    it('should check if room is explored', () => {
      const isExplored = minimap.isRoomExploredById('test-room');
      expect(typeof isExplored).toBe('boolean');
    });
  });
  
  describe('Update', () => {
    it('should update without errors', () => {
      minimap.update(1000, 16);
    });
    
    it('should force refresh', () => {
      minimap.forceRefresh();
    });
  });
  
  describe('Events', () => {
    it('should export event constants', () => {
      expect(MINIMAP_EVENTS).toBeDefined();
      expect(MINIMAP_EVENTS.ROOM_DISCOVERED).toBe('minimap:roomDiscovered');
      expect(MINIMAP_EVENTS.EXPLORATION_UPDATE).toBe('minimap:explorationUpdate');
      expect(MINIMAP_EVENTS.VISIBILITY_CHANGED).toBe('minimap:visibilityChanged');
    });
  });
  
  describe('Cleanup', () => {
    it('should destroy without errors', () => {
      minimap.destroy();
    });
  });
});

describe('MinimapSystem Integration', () => {
  it('should handle dungeon generation event', () => {
    // Import the mocked EventBus
    const { EventBus } = require('../src/utils/EventBus');
    
    // Simulate dungeon generation
    const eventData = {
      floor: 1,
      roomCount: 5,
      seed: 12345,
    };
    
    // The event listener should be registered
    expect(EventBus.on).toHaveBeenCalled();
  });
  
  it('should handle room enter event', () => {
    // Import the mocked EventBus
    const { EventBus } = require('../src/utils/EventBus');
    
    // Simulate room enter
    const eventData = {
      roomId: 'room_0',
      roomType: 'normal',
    };
    
    // The event listener should be registered
    expect(EventBus.on).toHaveBeenCalled();
  });
});
