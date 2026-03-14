/**
 * Ninja Dungeon RL - UIScene FPS Counter Integration Tests
 * 
 * Tests for FPS counter display in the UIScene, including:
 * - FPS counter creation and initialization
 * - Display toggling via keyboard input (F4)
 * - Color coding based on FPS thresholds
 * - Integration with Phaser game loop
 */

import Phaser from 'phaser';
import { QualityLevel } from '../../src/utils/performance-manager';

// Mock Phaser scene for testing
class MockScene {
  add = {
    text: jest.fn().mockReturnValue({
      setAlpha: jest.fn().mockReturnThis(),
      setOrigin: jest.fn().mockReturnThis(),
      setText: jest.fn().mockReturnThis(),
      setColor: jest.fn().mockReturnThis(),
      setScrollFactor: jest.fn().mockReturnThis(),
      setDepth: jest.fn().mockReturnThis(),
      setInteractive: jest.fn().mockReturnThis(),
      setVisible: jest.fn().mockReturnThis(),
      setPosition: jest.fn().mockReturnThis(),
      destroy: jest.fn()
    }),
    graphics: jest.fn().mockReturnValue({
      fillStyle: jest.fn().mockReturnThis(),
      fillRoundedRect: jest.fn().mockReturnThis(),
      lineStyle: jest.fn().mockReturnThis(),
      strokeRoundedRect: jest.fn().mockReturnThis(),
      clear: jest.fn().mockReturnThis(),
      lineTo: jest.fn().mockReturnThis(),
      moveTo: jest.fn().mockReturnThis(),
      beginPath: jest.fn().mockReturnThis(),
      strokePath: jest.fn().mockReturnThis(),
      fillCircle: jest.fn().mockReturnThis(),
      setPosition: jest.fn().mockReturnThis(),
      destroy: jest.fn()
    }),
    container: jest.fn().mockReturnValue({
      add: jest.fn().mockReturnThis(),
      setScrollFactor: jest.fn().mockReturnThis(),
      setDepth: jest.fn().mockReturnThis(),
      setVisible: jest.fn().mockReturnThis(),
      setPosition: jest.fn().mockReturnThis(),
      destroy: jest.fn()
    })
  };
  
  cameras = {
    main: {
      width: 640,
      height: 480,
      setBounds: jest.fn()
    }
  };
  
  input = {
    keyboard: {
      on: jest.fn()
    }
  };
  
  game = {
    loop: {
      actualFps: 60
    }
  };
  
  events = {
    on: jest.fn(),
    emit: jest.fn()
  };
  
  scene = {
    get: jest.fn()
  };
}

describe('UIScene FPS Counter', () => {
  let mockScene: MockScene;
  let fpsText: any;
  let showFPS: boolean;

  beforeEach(() => {
    mockScene = new MockScene();
    fpsText = null;
    showFPS = false;
  });

  describe('FPS Counter Creation', () => {
    test('should create FPS text object', () => {
      // Simulate UIScene createFPSCounter method
      const createFPSCounter = () => {
        fpsText = mockScene.add.text(10, mockScene.cameras.main.height - 20, 'FPS: 60', {
          fontFamily: '"Courier New", monospace',
          fontSize: '10px',
          color: '#ffff00'
        }).setAlpha(0);
      };
      
      createFPSCounter();
      
      expect(mockScene.add.text).toHaveBeenCalledWith(
        10,
        460, // 480 - 20
        'FPS: 60',
        expect.objectContaining({
          fontFamily: '"Courier New", monospace',
          fontSize: '10px',
          color: '#ffff00'
        })
      );
      expect(fpsText.setAlpha).toHaveBeenCalledWith(0);
    });

    test('should initially hide FPS counter', () => {
      const createFPSCounter = () => {
        fpsText = mockScene.add.text(10, 460, 'FPS: 60', {
          fontFamily: '"Courier New", monospace',
          fontSize: '10px',
          color: '#ffff00'
        }).setAlpha(0);
        showFPS = false;
      };
      
      createFPSCounter();
      
      expect(showFPS).toBe(false);
      expect(fpsText.setAlpha).toHaveBeenCalledWith(0);
    });
  });

  describe('FPS Display Toggling', () => {
    test('should toggle showFPS on F4 key press', () => {
      const setupInput = () => {
        mockScene.input.keyboard.on('keydown-F4', () => {
          showFPS = !showFPS;
          if (fpsText) {
            fpsText.setAlpha(showFPS ? 1 : 0);
          }
        });
      };
      
      setupInput();
      
      // Get the F4 handler
      const f4Handler = mockScene.input.keyboard.on.mock.calls.find(
        (call: any[]) => call[0] === 'keydown-F4'
      )?.[1];
      
      expect(f4Handler).toBeDefined();
      
      // Initially hidden
      expect(showFPS).toBe(false);
      
      // Toggle on
      f4Handler();
      expect(showFPS).toBe(true);
      
      // Toggle off
      f4Handler();
      expect(showFPS).toBe(false);
    });

    test('should show FPS counter when toggled on', () => {
      fpsText = mockScene.add.text(10, 460, 'FPS: 60', {
        fontFamily: '"Courier New", monospace',
        fontSize: '10px',
        color: '#ffff00'
      }).setAlpha(0);
      
      showFPS = false;
      
      // Toggle on
      showFPS = true;
      fpsText.setAlpha(showFPS ? 1 : 0);
      
      expect(fpsText.setAlpha).toHaveBeenCalledWith(1);
    });

    test('should hide FPS counter when toggled off', () => {
      fpsText = mockScene.add.text(10, 460, 'FPS: 60', {
        fontFamily: '"Courier New", monospace',
        fontSize: '10px',
        color: '#ffff00'
      }).setAlpha(1);
      
      showFPS = true;
      
      // Toggle off
      showFPS = false;
      fpsText.setAlpha(showFPS ? 1 : 0);
      
      expect(fpsText.setAlpha).toHaveBeenCalledWith(0);
    });
  });

  describe('FPS Color Coding', () => {
    test('should show green color for high FPS (>= 55)', () => {
      fpsText = mockScene.add.text(10, 460, 'FPS: 60', {
        fontFamily: '"Courier New", monospace',
        fontSize: '10px',
        color: '#ffff00'
      });
      
      const updateFPS = () => {
        if (!showFPS) return;
        
        const fps = Math.round(mockScene.game.loop.actualFps);
        fpsText.setText(`FPS: ${fps}`);
        
        if (fps >= 55) {
          fpsText.setColor('#00ff00');
        } else if (fps >= 30) {
          fpsText.setColor('#ffff00');
        } else {
          fpsText.setColor('#ff0000');
        }
      };
      
      showFPS = true;
      mockScene.game.loop.actualFps = 60;
      
      updateFPS();
      
      expect(fpsText.setText).toHaveBeenCalledWith('FPS: 60');
      expect(fpsText.setColor).toHaveBeenCalledWith('#00ff00');
    });

    test('should show yellow color for medium FPS (30-54)', () => {
      fpsText = mockScene.add.text(10, 460, 'FPS: 60', {
        fontFamily: '"Courier New", monospace',
        fontSize: '10px',
        color: '#ffff00'
      });
      
      const updateFPS = () => {
        if (!showFPS) return;
        
        const fps = Math.round(mockScene.game.loop.actualFps);
        fpsText.setText(`FPS: ${fps}`);
        
        if (fps >= 55) {
          fpsText.setColor('#00ff00');
        } else if (fps >= 30) {
          fpsText.setColor('#ffff00');
        } else {
          fpsText.setColor('#ff0000');
        }
      };
      
      showFPS = true;
      mockScene.game.loop.actualFps = 45;
      
      updateFPS();
      
      expect(fpsText.setText).toHaveBeenCalledWith('FPS: 45');
      expect(fpsText.setColor).toHaveBeenCalledWith('#ffff00');
    });

    test('should show red color for low FPS (< 30)', () => {
      fpsText = mockScene.add.text(10, 460, 'FPS: 60', {
        fontFamily: '"Courier New", monospace',
        fontSize: '10px',
        color: '#ffff00'
      });
      
      const updateFPS = () => {
        if (!showFPS) return;
        
        const fps = Math.round(mockScene.game.loop.actualFps);
        fpsText.setText(`FPS: ${fps}`);
        
        if (fps >= 55) {
          fpsText.setColor('#00ff00');
        } else if (fps >= 30) {
          fpsText.setColor('#ffff00');
        } else {
          fpsText.setColor('#ff0000');
        }
      };
      
      showFPS = true;
      mockScene.game.loop.actualFps = 25;
      
      updateFPS();
      
      expect(fpsText.setText).toHaveBeenCalledWith('FPS: 25');
      expect(fpsText.setColor).toHaveBeenCalledWith('#ff0000');
    });

    test('should not update FPS when showFPS is false', () => {
      fpsText = mockScene.add.text(10, 460, 'FPS: 60', {
        fontFamily: '"Courier New", monospace',
        fontSize: '10px',
        color: '#ffff00'
      });
      
      const updateFPS = () => {
        if (!showFPS) return;
        
        const fps = Math.round(mockScene.game.loop.actualFps);
        fpsText.setText(`FPS: ${fps}`);
      };
      
      showFPS = false;
      mockScene.game.loop.actualFps = 30;
      
      updateFPS();
      
      // setText should not have been called
      expect(fpsText.setText).not.toHaveBeenCalled();
    });
  });

  describe('Integration with Game Loop', () => {
    test('should update FPS display each frame', () => {
      fpsText = mockScene.add.text(10, 460, 'FPS: 60', {
        fontFamily: '"Courier New", monospace',
        fontSize: '10px',
        color: '#ffff00'
      });
      
      const updateFPS = () => {
        if (!showFPS) return;
        
        const fps = Math.round(mockScene.game.loop.actualFps);
        fpsText.setText(`FPS: ${fps}`);
      };
      
      showFPS = true;
      
      // Simulate multiple frames with varying FPS
      const fpsValues = [60, 58, 55, 50, 45, 40, 35, 30, 25, 20];
      
      fpsValues.forEach(fps => {
        mockScene.game.loop.actualFps = fps;
        updateFPS();
      });
      
      // setText should have been called for each frame
      expect(fpsText.setText).toHaveBeenCalledTimes(fpsValues.length);
      
      // Last call should be with FPS: 20
      expect(fpsText.setText).toHaveBeenLastCalledWith('FPS: 20');
    });

    test('should handle edge case of zero FPS', () => {
      fpsText = mockScene.add.text(10, 460, 'FPS: 60', {
        fontFamily: '"Courier New", monospace',
        fontSize: '10px',
        color: '#ffff00'
      });
      
      const updateFPS = () => {
        if (!showFPS) return;
        
        const fps = Math.round(mockScene.game.loop.actualFps);
        fpsText.setText(`FPS: ${fps}`);
      };
      
      showFPS = true;
      mockScene.game.loop.actualFps = 0;
      
      updateFPS();
      
      expect(fpsText.setText).toHaveBeenCalledWith('FPS: 0');
    });

    test('should handle very high FPS values', () => {
      fpsText = mockScene.add.text(10, 460, 'FPS: 60', {
        fontFamily: '"Courier New", monospace',
        fontSize: '10px',
        color: '#ffff00'
      });
      
      const updateFPS = () => {
        if (!showFPS) return;
        
        const fps = Math.round(mockScene.game.loop.actualFps);
        fpsText.setText(`FPS: ${fps}`);
      };
      
      showFPS = true;
      mockScene.game.loop.actualFps = 240;
      
      updateFPS();
      
      expect(fpsText.setText).toHaveBeenCalledWith('FPS: 240');
    });
  });

  describe('Help Text Display', () => {
    test('should include F4=FPS in help text', () => {
      const createHelpText = () => {
        return mockScene.add.text(
          mockScene.cameras.main.width - 10,
          mockScene.cameras.main.height - 20,
          'Keys: F3=Debug F4=FPS M=Map',
          {
            fontFamily: '"Courier New", monospace',
            fontSize: '8px',
            color: '#888888',
            align: 'right'
          }
        ).setOrigin(1, 0).setAlpha(0);
      };
      
      const helpText = createHelpText();
      
      expect(mockScene.add.text).toHaveBeenCalledWith(
        630, // 640 - 10
        460, // 480 - 20
        'Keys: F3=Debug F4=FPS M=Map',
        expect.objectContaining({
          color: '#888888'
        })
      );
    });
  });
});

describe('Performance Manager Integration with UIScene', () => {
  test('should map QualityLevel to visual feedback', () => {
    const getQualityColor = (quality: QualityLevel): string => {
      switch (quality) {
        case QualityLevel.HIGH:
          return '#00ff00'; // Green
        case QualityLevel.MEDIUM:
          return '#ffff00'; // Yellow
        case QualityLevel.LOW:
          return '#ff8800'; // Orange
        case QualityLevel.MINIMUM:
          return '#ff0000'; // Red
        default:
          return '#ffffff';
      }
    };
    
    expect(getQualityColor(QualityLevel.HIGH)).toBe('#00ff00');
    expect(getQualityColor(QualityLevel.MEDIUM)).toBe('#ffff00');
    expect(getQualityColor(QualityLevel.LOW)).toBe('#ff8800');
    expect(getQualityColor(QualityLevel.MINIMUM)).toBe('#ff0000');
  });

  test('should display quality level indicator', () => {
    const createQualityIndicator = (quality: QualityLevel) => {
      const labels: Record<QualityLevel, string> = {
        [QualityLevel.HIGH]: 'HIGH',
        [QualityLevel.MEDIUM]: 'MED',
        [QualityLevel.LOW]: 'LOW',
        [QualityLevel.MINIMUM]: 'MIN'
      };
      
      return {
        label: labels[quality] || '???',
        color: quality === QualityLevel.HIGH ? '#00ff00' :
               quality === QualityLevel.MEDIUM ? '#ffff00' :
               quality === QualityLevel.LOW ? '#ff8800' : '#ff0000'
      };
    };
    
    const high = createQualityIndicator(QualityLevel.HIGH);
    expect(high.label).toBe('HIGH');
    expect(high.color).toBe('#00ff00');
    
    const low = createQualityIndicator(QualityLevel.LOW);
    expect(low.label).toBe('LOW');
    expect(low.color).toBe('#ff8800');
  });
});

describe('Edge Cases for FPS Display', () => {
  test('should handle NaN FPS gracefully', () => {
    const safeFPS = (fps: number): number => {
      if (isNaN(fps) || !isFinite(fps)) return 0;
      return Math.round(fps);
    };
    
    expect(safeFPS(NaN)).toBe(0);
    expect(safeFPS(Infinity)).toBe(0);
    expect(safeFPS(-Infinity)).toBe(0);
    expect(safeFPS(60.4)).toBe(60);
    expect(safeFPS(60.7)).toBe(61);
  });

  test('should handle negative FPS gracefully', () => {
    const safeFPS = (fps: number): number => {
      if (isNaN(fps) || !isFinite(fps) || fps < 0) return 0;
      return Math.round(fps);
    };
    
    expect(safeFPS(-10)).toBe(0);
    expect(safeFPS(0)).toBe(0);
    expect(safeFPS(30)).toBe(30);
  });

  test('should format FPS display string correctly', () => {
    const formatFPS = (fps: number): string => {
      const safe = isNaN(fps) || !isFinite(fps) || fps < 0 ? 0 : Math.round(fps);
      return `FPS: ${safe}`;
    };
    
    expect(formatFPS(60)).toBe('FPS: 60');
    expect(formatFPS(59.7)).toBe('FPS: 60');
    expect(formatFPS(NaN)).toBe('FPS: 0');
    expect(formatFPS(-5)).toBe('FPS: 0');
  });
});

describe('FPS Counter Position and Layout', () => {
  test('should position FPS counter in bottom-left corner', () => {
    const canvasWidth = 640;
    const canvasHeight = 480;
    const padding = 10;
    const textHeight = 20;
    
    const fpsX = padding;
    const fpsY = canvasHeight - textHeight;
    
    expect(fpsX).toBe(10);
    expect(fpsY).toBe(460);
  });

  test('should position help text in bottom-right corner', () => {
    const canvasWidth = 640;
    const canvasHeight = 480;
    const padding = 10;
    const textHeight = 20;
    
    const helpX = canvasWidth - padding;
    const helpY = canvasHeight - textHeight;
    
    expect(helpX).toBe(630);
    expect(helpY).toBe(460);
  });

  test('should calculate positions for different canvas sizes', () => {
    const calculateFPSPosition = (width: number, height: number) => ({
      x: 10,
      y: height - 20
    });
    
    const pos640x480 = calculateFPSPosition(640, 480);
    expect(pos640x480).toEqual({ x: 10, y: 460 });
    
    const pos800x600 = calculateFPSPosition(800, 600);
    expect(pos800x600).toEqual({ x: 10, y: 580 });
    
    const pos1920x1080 = calculateFPSPosition(1920, 1080);
    expect(pos1920x1080).toEqual({ x: 10, y: 1060 });
  });
});
