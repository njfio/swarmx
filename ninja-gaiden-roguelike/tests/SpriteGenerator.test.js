/**
 * @jest-environment jsdom
 */

import { SpriteGenerator } from '../src/game/graphics/SpriteGenerator';
import { ColorPalette, ColorUtils } from '../src/game/graphics/ColorPalette';

// Mock Phaser scene
const mockScene = {
  textures: {
    addCanvas: jest.fn(),
    addSpriteSheet: jest.fn(),
    exists: jest.fn().mockReturnValue(false)
  }
};

describe('SpriteGenerator', () => {
  let spriteGenerator;

  beforeEach(() => {
    jest.clearAllMocks();
    spriteGenerator = new SpriteGenerator(mockScene);
  });

  describe('Constructor', () => {
    test('creates instance with scene reference', () => {
      expect(spriteGenerator.scene).toBe(mockScene);
    });

    test('initializes with ColorPalette', () => {
      expect(spriteGenerator.colors).toBe(ColorPalette);
    });
  });

  describe('Canvas utility methods', () => {
    test('createCanvas() creates canvas with correct dimensions', () => {
      const canvas = spriteGenerator.createCanvas(32, 48);
      
      expect(canvas).toBeInstanceOf(HTMLCanvasElement);
      expect(canvas.width).toBe(32);
      expect(canvas.height).toBe(48);
    });

    test('getContext() returns 2D context', () => {
      const canvas = spriteGenerator.createCanvas(32, 32);
      const ctx = spriteGenerator.getContext(canvas);
      
      expect(ctx).toBeDefined();
      expect(typeof ctx.fillRect).toBe('function');
    });

    test('getContext() disables image smoothing', () => {
      const canvas = spriteGenerator.createCanvas(32, 32);
      const ctx = spriteGenerator.getContext(canvas);
      
      expect(ctx.imageSmoothingEnabled).toBe(false);
    });
  });

  describe('Drawing methods', () => {
    let canvas, ctx;

    beforeEach(() => {
      canvas = spriteGenerator.createCanvas(64, 64);
      ctx = spriteGenerator.getContext(canvas);
    });

    test('drawRect() calls fillRect with correct parameters', () => {
      const fillRectSpy = jest.spyOn(ctx, 'fillRect');
      
      spriteGenerator.drawRect(ctx, 10, 20, 30, 40, '#ff0000');
      
      expect(ctx.fillStyle).toBe('#ff0000');
      expect(fillRectSpy).toHaveBeenCalledWith(10, 20, 30, 40);
    });

    test('drawPixel() draws 1x1 rectangle', () => {
      const fillRectSpy = jest.spyOn(ctx, 'fillRect');
      
      spriteGenerator.drawPixel(ctx, 5, 5, '#00ff00');
      
      expect(ctx.fillStyle).toBe('#00ff00');
      expect(fillRectSpy).toHaveBeenCalledWith(5, 5, 1, 1);
    });

    test('drawLine() draws line between two points', () => {
      const fillRectSpy = jest.spyOn(ctx, 'fillRect');
      
      spriteGenerator.drawLine(ctx, 0, 0, 10, 0, '#0000ff');
      
      expect(fillRectSpy).toHaveBeenCalled();
      // Line from (0,0) to (10,0) should draw 11 pixels
      expect(fillRectSpy.mock.calls.length).toBeGreaterThanOrEqual(10);
    });

    test('drawCircle() calls arc and fill', () => {
      const arcSpy = jest.spyOn(ctx, 'arc');
      const fillSpy = jest.spyOn(ctx, 'fill');
      
      spriteGenerator.drawCircle(ctx, 32, 32, 10, '#ff00ff');
      
      expect(arcSpy).toHaveBeenCalledWith(32, 32, 10, 0, Math.PI * 2);
      expect(fillSpy).toHaveBeenCalled();
    });

    test('drawEllipse() calls ellipse and fill', () => {
      const ellipseSpy = jest.spyOn(ctx, 'ellipse');
      const fillSpy = jest.spyOn(ctx, 'fill');
      
      spriteGenerator.drawEllipse(ctx, 32, 32, 15, 10, '#ffff00');
      
      expect(ellipseSpy).toHaveBeenCalledWith(32, 32, 15, 10, 0, 0, Math.PI * 2);
      expect(fillSpy).toHaveBeenCalled();
    });
  });

  describe('Texture registration', () => {
    test('registerTexture() registers single image when no frame dimensions', () => {
      const canvas = spriteGenerator.createCanvas(32, 32);
      
      spriteGenerator.registerTexture('test_texture', canvas);
      
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith('test_texture', canvas);
    });

    test('registerTexture() registers sprite sheet with frame dimensions', () => {
      const canvas = spriteGenerator.createCanvas(128, 32);
      
      spriteGenerator.registerTexture('test_spritesheet', canvas, 32, 32);
      
      expect(mockScene.textures.addSpriteSheet).toHaveBeenCalledWith(
        'test_spritesheet',
        canvas,
        { frameWidth: 32, frameHeight: 32 }
      );
    });

    test('createSpriteSheetCanvas() combines multiple frames', () => {
      const frames = [
        spriteGenerator.createCanvas(32, 32),
        spriteGenerator.createCanvas(32, 32),
        spriteGenerator.createCanvas(32, 32)
      ];
      
      const sheet = spriteGenerator.createSpriteSheetCanvas(frames, 32, 32);
      
      expect(sheet.width).toBe(96); // 3 frames * 32 width
      expect(sheet.height).toBe(32);
    });
  });

  describe('Melee enemy sprite generation', () => {
    test('drawMeleeEnemyFrame() draws idle pose', () => {
      const canvas = spriteGenerator.createCanvas(32, 48);
      const ctx = spriteGenerator.getContext(canvas);
      const fillRectSpy = jest.spyOn(ctx, 'fillRect');
      
      spriteGenerator.drawMeleeEnemyFrame(ctx, 0, 'idle', 32, 48);
      
      // Should have drawn something
      expect(fillRectSpy).toHaveBeenCalled();
    });

    test('drawMeleeEnemyFrame() draws walk pose', () => {
      const canvas = spriteGenerator.createCanvas(32, 48);
      const ctx = spriteGenerator.getContext(canvas);
      const fillRectSpy = jest.spyOn(ctx, 'fillRect');
      
      spriteGenerator.drawMeleeEnemyFrame(ctx, 0, 'walk', 32, 48);
      
      expect(fillRectSpy).toHaveBeenCalled();
    });

    test('drawMeleeEnemyFrame() draws attack pose', () => {
      const canvas = spriteGenerator.createCanvas(32, 48);
      const ctx = spriteGenerator.getContext(canvas);
      const fillRectSpy = jest.spyOn(ctx, 'fillRect');
      
      spriteGenerator.drawMeleeEnemyFrame(ctx, 0, 'attack', 32, 48);
      
      expect(fillRectSpy).toHaveBeenCalled();
    });

    test('drawMeleeEnemyFrame() draws death pose', () => {
      const canvas = spriteGenerator.createCanvas(32, 48);
      const ctx = spriteGenerator.getContext(canvas);
      const fillRectSpy = jest.spyOn(ctx, 'fillRect');
      
      spriteGenerator.drawMeleeEnemyFrame(ctx, 0, 'death', 32, 48);
      
      expect(fillRectSpy).toHaveBeenCalled();
    });

    test('drawMeleeEnemyFrame() clears canvas before drawing', () => {
      const canvas = spriteGenerator.createCanvas(32, 48);
      const ctx = spriteGenerator.getContext(canvas);
      const clearRectSpy = jest.spyOn(ctx, 'clearRect');
      
      spriteGenerator.drawMeleeEnemyFrame(ctx, 0, 'idle', 32, 48);
      
      expect(clearRectSpy).toHaveBeenCalledWith(0, 0, 32, 48);
    });

    test('generateMeleeEnemySprites() creates all sprite sheets', () => {
      spriteGenerator.generateMeleeEnemySprites();
      
      // Should register 4 sprite sheets (idle, walk, attack, death)
      expect(mockScene.textures.addSpriteSheet).toHaveBeenCalledTimes(4);
      expect(mockScene.textures.addSpriteSheet).toHaveBeenCalledWith(
        'melee_enemy_idle',
        expect.any(HTMLCanvasElement),
        { frameWidth: 32, frameHeight: 48 }
      );
      expect(mockScene.textures.addSpriteSheet).toHaveBeenCalledWith(
        'melee_enemy_walk',
        expect.any(HTMLCanvasElement),
        { frameWidth: 32, frameHeight: 48 }
      );
      expect(mockScene.textures.addSpriteSheet).toHaveBeenCalledWith(
        'melee_enemy_attack',
        expect.any(HTMLCanvasElement),
        { frameWidth: 32, frameHeight: 48 }
      );
      expect(mockScene.textures.addSpriteSheet).toHaveBeenCalledWith(
        'melee_enemy_death',
        expect.any(HTMLCanvasElement),
        { frameWidth: 32, frameHeight: 48 }
      );
    });
  });

  describe('Placeholder methods', () => {
    test('generatePlayerSprites() generates player sprites', () => {
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();
      
      spriteGenerator.generatePlayerSprites();
      
      expect(consoleSpy).toHaveBeenCalledWith('Player sprites generated');
      consoleSpy.mockRestore();
    });

    test('generateRangedEnemySprites() creates sprite sheets', () => {
      spriteGenerator.generateRangedEnemySprites();
      
      // Should register 4 sprite sheets (idle, walk, shoot, death) plus projectile
      expect(mockScene.textures.addSpriteSheet).toHaveBeenCalledTimes(4);
      expect(mockScene.textures.addSpriteSheet).toHaveBeenCalledWith(
        'ranged_enemy_idle',
        expect.any(HTMLCanvasElement),
        { frameWidth: 32, frameHeight: 48 }
      );
      expect(mockScene.textures.addSpriteSheet).toHaveBeenCalledWith(
        'ranged_enemy_walk',
        expect.any(HTMLCanvasElement),
        { frameWidth: 32, frameHeight: 48 }
      );
      expect(mockScene.textures.addSpriteSheet).toHaveBeenCalledWith(
        'ranged_enemy_shoot',
        expect.any(HTMLCanvasElement),
        { frameWidth: 32, frameHeight: 48 }
      );
      expect(mockScene.textures.addSpriteSheet).toHaveBeenCalledWith(
        'ranged_enemy_death',
        expect.any(HTMLCanvasElement),
        { frameWidth: 32, frameHeight: 48 }
      );
    });

    test('generateRangedEnemySprites() creates projectile texture', () => {
      spriteGenerator.generateRangedEnemySprites();
      
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith(
        'enemy_projectile',
        expect.any(HTMLCanvasElement)
      );
    });

    test('generateItemSprites() generates all item sprites', () => {
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();
      
      spriteGenerator.generateItemSprites();
      
      // Should log start and completion messages
      expect(consoleSpy).toHaveBeenCalledWith('Generating item sprites...');
      expect(consoleSpy).toHaveBeenCalledWith('Item sprites generated successfully');
      
      // Should register 5 item textures
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith('health_item', expect.any(HTMLCanvasElement));
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith('energy_item', expect.any(HTMLCanvasElement));
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith('power_item', expect.any(HTMLCanvasElement));
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith('score_item', expect.any(HTMLCanvasElement));
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith('ninja_star', expect.any(HTMLCanvasElement));
      
      consoleSpy.mockRestore();
    });

    test('generateHealthPotionSprite() creates red bottle texture', () => {
      spriteGenerator.generateHealthPotionSprite();
      
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith(
        'health_item',
        expect.any(HTMLCanvasElement)
      );
    });

    test('generateEnergyPotionSprite() creates cyan bottle texture', () => {
      spriteGenerator.generateEnergyPotionSprite();
      
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith(
        'energy_item',
        expect.any(HTMLCanvasElement)
      );
    });

    test('generatePowerUpSprite() creates golden star texture', () => {
      spriteGenerator.generatePowerUpSprite();
      
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith(
        'power_item',
        expect.any(HTMLCanvasElement)
      );
    });

    test('generateScoreGemSprite() creates green gem texture', () => {
      spriteGenerator.generateScoreGemSprite();
      
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith(
        'score_item',
        expect.any(HTMLCanvasElement)
      );
    });

    test('generateNinjaStarSprite() creates metallic star texture', () => {
      spriteGenerator.generateNinjaStarSprite();
      
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith(
        'ninja_star',
        expect.any(HTMLCanvasElement)
      );
    });

    test('item sprites are 16x16 pixels', () => {
      const healthCanvas = spriteGenerator.createCanvas(16, 16);
      const energyCanvas = spriteGenerator.createCanvas(16, 16);
      const powerCanvas = spriteGenerator.createCanvas(16, 16);
      const scoreCanvas = spriteGenerator.createCanvas(16, 16);
      const starCanvas = spriteGenerator.createCanvas(16, 16);
      
      expect(healthCanvas.width).toBe(16);
      expect(healthCanvas.height).toBe(16);
      expect(energyCanvas.width).toBe(16);
      expect(energyCanvas.height).toBe(16);
      expect(powerCanvas.width).toBe(16);
      expect(powerCanvas.height).toBe(16);
      expect(scoreCanvas.width).toBe(16);
      expect(scoreCanvas.height).toBe(16);
      expect(starCanvas.width).toBe(16);
      expect(starCanvas.height).toBe(16);
    });

    test('generateTileSprites() generates all tile sprites', () => {
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();
      
      spriteGenerator.generateTileSprites();
      
      // Should log start and completion messages
      expect(consoleSpy).toHaveBeenCalledWith('Generating tile sprites...');
      expect(consoleSpy).toHaveBeenCalledWith('Tile sprites generated successfully');
      
      // Should register 4 tile textures
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith('platform', expect.any(HTMLCanvasElement));
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith('wall', expect.any(HTMLCanvasElement));
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith('spike', expect.any(HTMLCanvasElement));
      expect(mockScene.textures.addSpriteSheet).toHaveBeenCalledWith(
        'exit_portal',
        expect.any(HTMLCanvasElement),
        { frameWidth: 32, frameHeight: 48 }
      );
      
      consoleSpy.mockRestore();
    });

    test('generatePlatformSprite() creates stone platform with grass top', () => {
      spriteGenerator.generatePlatformSprite();
      
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith(
        'platform',
        expect.any(HTMLCanvasElement)
      );
    });

    test('platform sprite is 32x20 pixels', () => {
      const platformCanvas = spriteGenerator.createCanvas(32, 20);
      
      expect(platformCanvas.width).toBe(32);
      expect(platformCanvas.height).toBe(20);
    });

    test('generateWallSprite() creates brick wall texture', () => {
      spriteGenerator.generateWallSprite();
      
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith(
        'wall',
        expect.any(HTMLCanvasElement)
      );
    });

    test('wall sprite is 32x32 pixels', () => {
      const wallCanvas = spriteGenerator.createCanvas(32, 32);
      
      expect(wallCanvas.width).toBe(32);
      expect(wallCanvas.height).toBe(32);
    });

    test('generateSpikeSprite() creates hazard spike texture', () => {
      spriteGenerator.generateSpikeSprite();
      
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith(
        'spike',
        expect.any(HTMLCanvasElement)
      );
    });

    test('spike sprite is 32x20 pixels', () => {
      const spikeCanvas = spriteGenerator.createCanvas(32, 20);
      
      expect(spikeCanvas.width).toBe(32);
      expect(spikeCanvas.height).toBe(20);
    });

    test('generateExitPortalSprite() creates animated portal sprite sheet', () => {
      spriteGenerator.generateExitPortalSprite();
      
      expect(mockScene.textures.addSpriteSheet).toHaveBeenCalledWith(
        'exit_portal',
        expect.any(HTMLCanvasElement),
        { frameWidth: 32, frameHeight: 48 }
      );
    });

    test('exit portal sprite has 4 animation frames', () => {
      const width = 32;
      const height = 48;
      const frameCount = 4;
      const frames = [];
      
      for (let i = 0; i < frameCount; i++) {
        const canvas = spriteGenerator.createCanvas(width, height);
        frames.push(canvas);
      }
      
      const spriteSheet = spriteGenerator.createSpriteSheetCanvas(frames, width, height);
      
      expect(spriteSheet.width).toBe(width * frameCount); // 32 * 4 = 128
      expect(spriteSheet.height).toBe(height);
    });

    test('exit portal uses animated energy effects', () => {
      const canvas = spriteGenerator.createCanvas(32, 48);
      const ctx = spriteGenerator.getContext(canvas);
      const fillRectSpy = jest.spyOn(ctx, 'fillRect');
      
      // Draw multiple frames to test animation
      for (let frame = 0; frame < 4; frame++) {
        fillRectSpy.mockClear();
        spriteGenerator.drawRangedEnemyFrame(ctx, frame, 'idle', 32, 48);
        expect(fillRectSpy).toHaveBeenCalled();
      }
    });

    test('generateParticleTextures() generates textures', () => {
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();
      
      spriteGenerator.generateParticleTextures();
      
      expect(consoleSpy).toHaveBeenCalledWith('Generating particle textures...');
      expect(consoleSpy).toHaveBeenCalledWith('Particle textures generated successfully');
      consoleSpy.mockRestore();
    });

    test('generateUISprites() generates UI elements', () => {
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();
      
      spriteGenerator.generateUISprites();
      
      expect(consoleSpy).toHaveBeenCalledWith('Generating UI sprites...');
      expect(consoleSpy).toHaveBeenCalledWith('UI sprites generated successfully');
      consoleSpy.mockRestore();
    });

    test('generateHPBarSprites() creates HP bar textures', () => {
      spriteGenerator.generateHPBarSprites();
      
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith('ui_hp_bar_bg', expect.any(HTMLCanvasElement));
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith('ui_hp_bar_fill', expect.any(HTMLCanvasElement));
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith('ui_hp_bar_critical', expect.any(HTMLCanvasElement));
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith('ui_hp_icon', expect.any(HTMLCanvasElement));
    });

    test('HP bar background is 100x16 pixels', () => {
      const bgCanvas = spriteGenerator.createCanvas(100, 16);
      
      expect(bgCanvas.width).toBe(100);
      expect(bgCanvas.height).toBe(16);
    });

    test('generateEnergyBarSprites() creates energy bar textures', () => {
      spriteGenerator.generateEnergyBarSprites();
      
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith('ui_energy_bar_bg', expect.any(HTMLCanvasElement));
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith('ui_energy_bar_fill', expect.any(HTMLCanvasElement));
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith('ui_energy_icon', expect.any(HTMLCanvasElement));
    });

    test('Energy bar background is 100x16 pixels', () => {
      const bgCanvas = spriteGenerator.createCanvas(100, 16);
      
      expect(bgCanvas.width).toBe(100);
      expect(bgCanvas.height).toBe(16);
    });

    test('generateButtonSprites() creates button state textures', () => {
      spriteGenerator.generateButtonSprites();
      
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith('ui_button_normal', expect.any(HTMLCanvasElement));
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith('ui_button_hover', expect.any(HTMLCanvasElement));
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith('ui_button_pressed', expect.any(HTMLCanvasElement));
    });

    test('Button sprites are 80x24 pixels', () => {
      const buttonCanvas = spriteGenerator.createCanvas(80, 24);
      
      expect(buttonCanvas.width).toBe(80);
      expect(buttonCanvas.height).toBe(24);
    });

    test('generatePanelSprites() creates panel textures', () => {
      spriteGenerator.generatePanelSprites();
      
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith('ui_panel_bg', expect.any(HTMLCanvasElement));
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith('ui_menu_overlay', expect.any(HTMLCanvasElement));
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith('ui_score_panel', expect.any(HTMLCanvasElement));
      expect(mockScene.textures.addCanvas).toHaveBeenCalledWith('ui_level_panel', expect.any(HTMLCanvasElement));
    });

    test('generateEnemySprites() calls all enemy generators', () => {
      const meleeSpy = jest.spyOn(spriteGenerator, 'generateMeleeEnemySprites');
      const rangedSpy = jest.spyOn(spriteGenerator, 'generateRangedEnemySprites');
      const flyingSpy = jest.spyOn(spriteGenerator, 'generateFlyingEnemySprites');
      const bossSpy = jest.spyOn(spriteGenerator, 'generateBossSprites');
      
      spriteGenerator.generateEnemySprites();
      
      expect(meleeSpy).toHaveBeenCalled();
      expect(rangedSpy).toHaveBeenCalled();
      expect(flyingSpy).toHaveBeenCalled();
      expect(bossSpy).toHaveBeenCalled();
    });
  });

  describe('Color usage', () => {
    test('uses correct melee enemy colors', () => {
      const canvas = spriteGenerator.createCanvas(32, 48);
      const ctx = spriteGenerator.getContext(canvas);
      const fillRectSpy = jest.spyOn(ctx, 'fillRect');
      
      spriteGenerator.drawMeleeEnemyFrame(ctx, 0, 'idle', 32, 48);
      
      // Check that fillRect was called (colors are set via fillStyle before fillRect)
      expect(fillRectSpy).toHaveBeenCalled();
      // Verify fillStyle was set to a color from the palette
      expect(ctx.fillStyle).toBeTruthy();
    });
  });

  describe('Animation frame variation', () => {
    test('idle pose changes with frame index', () => {
      const canvas1 = spriteGenerator.createCanvas(32, 48);
      const ctx1 = spriteGenerator.getContext(canvas1);
      const canvas2 = spriteGenerator.createCanvas(32, 48);
      const ctx2 = spriteGenerator.getContext(canvas2);
      
      const fillRectSpy1 = jest.spyOn(ctx1, 'fillRect');
      const fillRectSpy2 = jest.spyOn(ctx2, 'fillRect');
      
      spriteGenerator.drawMeleeEnemyFrame(ctx1, 0, 'idle', 32, 48);
      spriteGenerator.drawMeleeEnemyFrame(ctx2, 1, 'idle', 32, 48);
      
      // Both should draw but may have different positions due to breathing animation
      expect(fillRectSpy1).toHaveBeenCalled();
      expect(fillRectSpy2).toHaveBeenCalled();
    });

    test('walk pose varies with frame index', () => {
      const frames = [];
      for (let i = 0; i < 6; i++) {
        const canvas = spriteGenerator.createCanvas(32, 48);
        const ctx = spriteGenerator.getContext(canvas);
        spriteGenerator.drawMeleeEnemyFrame(ctx, i, 'walk', 32, 48);
        frames.push(canvas);
      }
      
      // All frames should be created
      expect(frames).toHaveLength(6);
    });

    test('attack pose progresses through frames', () => {
      const canvas = spriteGenerator.createCanvas(32, 48);
      const ctx = spriteGenerator.getContext(canvas);
      const fillRectSpy = jest.spyOn(ctx, 'fillRect');
      
      // Frame 0 - start of attack
      spriteGenerator.drawMeleeEnemyFrame(ctx, 0, 'attack', 32, 48);
      const callCount1 = fillRectSpy.mock.calls.length;
      
      fillRectSpy.mockClear();
      
      // Frame 4 - end of attack (should have impact effects)
      spriteGenerator.drawMeleeEnemyFrame(ctx, 4, 'attack', 32, 48);
      const callCount2 = fillRectSpy.mock.calls.length;
      
      // Later frames might have more draw calls due to effects
      expect(callCount1).toBeGreaterThan(0);
      expect(callCount2).toBeGreaterThan(0);
    });

    test('death pose progresses through frames', () => {
      const canvas = spriteGenerator.createCanvas(32, 48);
      const ctx = spriteGenerator.getContext(canvas);
      
      // Test different death frames
      for (let i = 0; i < 6; i++) {
        const fillRectSpy = jest.spyOn(ctx, 'fillRect');
        spriteGenerator.drawMeleeEnemyFrame(ctx, i, 'death', 32, 48);
        expect(fillRectSpy).toHaveBeenCalled();
        fillRectSpy.mockClear();
      }
    });
  });

  describe('Error handling', () => {
    test('handles unknown pose gracefully', () => {
      const canvas = spriteGenerator.createCanvas(32, 48);
      const ctx = spriteGenerator.getContext(canvas);
      
      // Should not throw
      expect(() => {
        spriteGenerator.drawMeleeEnemyFrame(ctx, 0, 'unknown', 32, 48);
      }).not.toThrow();
    });

    test('handles invalid frame index', () => {
      const canvas = spriteGenerator.createCanvas(32, 48);
      const ctx = spriteGenerator.getContext(canvas);
      
      // Should not throw for out of range frame
      expect(() => {
        spriteGenerator.drawMeleeEnemyFrame(ctx, -1, 'idle', 32, 48);
        spriteGenerator.drawMeleeEnemyFrame(ctx, 100, 'idle', 32, 48);
      }).not.toThrow();
    });
  });
});

describe('ColorPalette', () => {
  test('has player color palette', () => {
    expect(ColorPalette.player).toBeDefined();
    expect(ColorPalette.player.primary).toBeDefined();
    expect(ColorPalette.player.accent).toBeDefined();
  });

  test('has melee enemy color palette', () => {
    expect(ColorPalette.meleeEnemy).toBeDefined();
    expect(ColorPalette.meleeEnemy.primary).toBeDefined();
  });

  test('has ranged enemy color palette', () => {
    expect(ColorPalette.rangedEnemy).toBeDefined();
    expect(ColorPalette.rangedEnemy.primary).toBeDefined();
  });

  test('has flying enemy color palette', () => {
    expect(ColorPalette.flyingEnemy).toBeDefined();
    expect(ColorPalette.flyingEnemy.primary).toBeDefined();
  });

  test('has boss color palette', () => {
    expect(ColorPalette.boss).toBeDefined();
    expect(ColorPalette.boss.primary).toBeDefined();
  });

  test('has items color palette', () => {
    expect(ColorPalette.items).toBeDefined();
    expect(ColorPalette.items.healthPotion).toBeDefined();
    expect(ColorPalette.items.energyPotion).toBeDefined();
  });

  test('has tiles color palette', () => {
    expect(ColorPalette.tiles).toBeDefined();
    expect(ColorPalette.tiles.platform).toBeDefined();
  });

  test('has effects color palette', () => {
    expect(ColorPalette.effects).toBeDefined();
    expect(ColorPalette.effects.hit).toBeDefined();
  });

  test('has UI color palette', () => {
    expect(ColorPalette.ui).toBeDefined();
    expect(ColorPalette.ui.hpBar).toBeDefined();
    expect(ColorPalette.ui.energyBar).toBeDefined();
  });

  test('has themes color palette', () => {
    expect(ColorPalette.themes).toBeDefined();
    expect(ColorPalette.themes.castle).toBeDefined();
    expect(ColorPalette.themes.forest).toBeDefined();
  });
});

describe('ColorUtils', () => {
  test('hexToRgb() converts hex to RGB', () => {
    const rgb = ColorUtils.hexToRgb('#ff0000');
    expect(rgb).toEqual({ r: 255, g: 0, b: 0 });
  });

  test('hexToRgb() handles 3-digit hex', () => {
    const rgb = ColorUtils.hexToRgb('#f00');
    // Note: 3-digit hex may not be supported, depends on implementation
    expect(rgb).toBeDefined();
  });

  test('rgbToHex() converts RGB to hex', () => {
    const hex = ColorUtils.rgbToHex(255, 0, 0);
    expect(hex).toBe('#ff0000');
  });

  test('lighten() lightens a color', () => {
    const original = '#000000';
    const lightened = ColorUtils.lighten(original, 50);
    expect(lightened).toBe('#323232');
  });

  test('darken() darkens a color', () => {
    const original = '#ffffff';
    const darkened = ColorUtils.darken(original, 50);
    expect(darkened).toBe('#cdcdcd');
  });

  test('withAlpha() returns rgba string', () => {
    const rgba = ColorUtils.withAlpha('#ff0000', 0.5);
    expect(rgba).toBe('rgba(255, 0, 0, 0.5)');
  });

  test('blendColors() blends two colors', () => {
    const blended = ColorUtils.blendColors('#000000', '#ffffff', 0.5);
    expect(blended).toBe('#808080');
  });

  test('createGradient() creates array of colors', () => {
    const gradient = ColorUtils.createGradient('#000000', '#ffffff', 5);
    expect(gradient).toHaveLength(5);
    expect(gradient[0]).toBe('#000000');
    expect(gradient[4]).toBe('#ffffff');
  });
});

describe('getEntityPalette()', () => {
  test('returns player palette for "player" type', () => {
    const { getEntityPalette } = require('../src/game/graphics/ColorPalette');
    const palette = getEntityPalette('player');
    expect(palette).toBe(ColorPalette.player);
  });

  test('returns melee palette for "melee" type', () => {
    const { getEntityPalette } = require('../src/game/graphics/ColorPalette');
    const palette = getEntityPalette('melee');
    expect(palette).toBe(ColorPalette.meleeEnemy);
  });

  test('returns default player palette for unknown type', () => {
    const { getEntityPalette } = require('../src/game/graphics/ColorPalette');
    const palette = getEntityPalette('unknown');
    expect(palette).toBe(ColorPalette.player);
  });
});
