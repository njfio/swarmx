/**
 * @jest-environment jsdom
 */

import { ColorPalette, ColorUtils, withAlpha, hexToNumber, lightenColor, darkenColor, getEntityPalette } from '../src/game/graphics/ColorPalette';

describe('ColorPalette', () => {
  describe('Player Colors', () => {
    test('has all required player color properties', () => {
      expect(ColorPalette.player).toBeDefined();
      expect(ColorPalette.player.primary).toBeDefined();
      expect(ColorPalette.player.secondary).toBeDefined();
      expect(ColorPalette.player.accent).toBeDefined();
      expect(ColorPalette.player.skin).toBeDefined();
      expect(ColorPalette.player.hair).toBeDefined();
      expect(ColorPalette.player.eyes).toBeDefined();
      expect(ColorPalette.player.sword).toBeDefined();
      expect(ColorPalette.player.swordGlow).toBeDefined();
    });

    test('player colors are valid hex strings', () => {
      const hexRegex = /^#[0-9A-Fa-f]{6}$/;
      Object.values(ColorPalette.player).forEach(color => {
        expect(color).toMatch(hexRegex);
      });
    });

    test('player has classic blue ninja colors', () => {
      expect(ColorPalette.player.primary).toBe('#1a237e'); // Deep blue
      expect(ColorPalette.player.accent).toBe('#e94560'); // Red headband
    });
  });

  describe('Enemy Colors', () => {
    test('melee enemy has all required colors', () => {
      expect(ColorPalette.meleeEnemy).toBeDefined();
      expect(ColorPalette.meleeEnemy.primary).toBeDefined();
      expect(ColorPalette.meleeEnemy.secondary).toBeDefined();
      expect(ColorPalette.meleeEnemy.accent).toBeDefined();
      expect(ColorPalette.meleeEnemy.skin).toBeDefined();
      expect(ColorPalette.meleeEnemy.eyes).toBeDefined();
    });

    test('ranged enemy has all required colors', () => {
      expect(ColorPalette.rangedEnemy).toBeDefined();
      expect(ColorPalette.rangedEnemy.primary).toBeDefined();
      expect(ColorPalette.rangedEnemy.projectile).toBeDefined();
      expect(ColorPalette.rangedEnemy.projectileGlow).toBeDefined();
    });

    test('flying enemy has all required colors', () => {
      expect(ColorPalette.flyingEnemy).toBeDefined();
      expect(ColorPalette.flyingEnemy.primary).toBeDefined();
      expect(ColorPalette.flyingEnemy.wings).toBeDefined();
      expect(ColorPalette.flyingEnemy.eyes).toBeDefined();
    });

    test('boss has all required colors', () => {
      expect(ColorPalette.boss).toBeDefined();
      expect(ColorPalette.boss.primary).toBeDefined();
      expect(ColorPalette.boss.secondary).toBeDefined();
      expect(ColorPalette.boss.accent).toBeDefined();
      expect(ColorPalette.boss.eyes).toBeDefined();
      expect(ColorPalette.boss.aura).toBeDefined();
    });
  });

  describe('Item Colors', () => {
    test('health potion has all required colors', () => {
      expect(ColorPalette.items.healthPotion).toBeDefined();
      expect(ColorPalette.items.healthPotion.bottle).toBeDefined();
      expect(ColorPalette.items.healthPotion.liquid).toBeDefined();
      expect(ColorPalette.items.healthPotion.glow).toBeDefined();
    });

    test('energy potion has all required colors', () => {
      expect(ColorPalette.items.energyPotion).toBeDefined();
      expect(ColorPalette.items.energyPotion.bottle).toBeDefined();
      expect(ColorPalette.items.energyPotion.liquid).toBeDefined();
      expect(ColorPalette.items.energyPotion.glow).toBeDefined();
    });

    test('power up has all required colors', () => {
      expect(ColorPalette.items.powerUp).toBeDefined();
      expect(ColorPalette.items.powerUp.core).toBeDefined();
      expect(ColorPalette.items.powerUp.aura).toBeDefined();
      expect(ColorPalette.items.powerUp.glow).toBeDefined();
    });

    test('score gem has all required colors', () => {
      expect(ColorPalette.items.scoreGem).toBeDefined();
      expect(ColorPalette.items.scoreGem.gem).toBeDefined();
      expect(ColorPalette.items.scoreGem.facet).toBeDefined();
      expect(ColorPalette.items.scoreGem.glow).toBeDefined();
    });
  });

  describe('Effect Colors', () => {
    test('hit effect colors are defined', () => {
      expect(ColorPalette.effects.hit).toBeDefined();
      expect(ColorPalette.effects.hit.spark).toBe('#ffffff');
      expect(ColorPalette.effects.hit.sparkYellow).toBe('#ffeb3b');
      expect(ColorPalette.effects.hit.sparkOrange).toBe('#ff9800');
    });

    test('slash effect colors are defined', () => {
      expect(ColorPalette.effects.slash).toBeDefined();
      expect(ColorPalette.effects.slash.blade).toBe('#80deea');
      expect(ColorPalette.effects.slash.trail).toBe('#ffffff');
    });

    test('death effect colors are defined', () => {
      expect(ColorPalette.effects.death).toBeDefined();
      expect(ColorPalette.effects.death.smoke).toBe('#9e9e9e');
      expect(ColorPalette.effects.death.smokeDark).toBe('#616161');
      expect(ColorPalette.effects.death.ember).toBe('#ff5722');
      expect(ColorPalette.effects.death.emberGlow).toBe('#ff9800');
    });

    test('double jump effect colors are defined', () => {
      expect(ColorPalette.effects.doubleJump).toBeDefined();
      expect(ColorPalette.effects.doubleJump.ring).toBe('#80deea');
      expect(ColorPalette.effects.doubleJump.particles).toBe('#ffffff');
    });

    test('energy effect colors are defined', () => {
      expect(ColorPalette.effects.energy).toBeDefined();
      expect(ColorPalette.effects.energy.glow).toBe('#00e5ff');
      expect(ColorPalette.effects.energy.glowLight).toBe('#84ffff');
    });

    test('particle dust colors are defined for landing effect', () => {
      expect(ColorPalette.effects.particle).toBeDefined();
      expect(ColorPalette.effects.particle.dust).toBe('#d4c4a8');
      expect(ColorPalette.effects.particle.dustDark).toBe('#a08060');
    });
  });

  describe('Tile Colors', () => {
    test('platform colors are defined', () => {
      expect(ColorPalette.tiles.platform).toBeDefined();
      expect(ColorPalette.tiles.platform.top).toBeDefined();
      expect(ColorPalette.tiles.platform.front).toBeDefined();
      expect(ColorPalette.tiles.platform.side).toBeDefined();
    });

    test('portal colors are defined', () => {
      expect(ColorPalette.tiles.portal).toBeDefined();
      expect(ColorPalette.tiles.portal.core).toBe('#e040fb');
      expect(ColorPalette.tiles.portal.energy).toBe('#7c4dff');
      expect(ColorPalette.tiles.portal.rune).toBe('#00e5ff');
    });
  });

  describe('UI Colors', () => {
    test('HP bar colors are defined', () => {
      expect(ColorPalette.ui.hpBar).toBeDefined();
      expect(ColorPalette.ui.hpBar.fill).toBe('#f44336');
      expect(ColorPalette.ui.hpBar.background).toBe('#424242');
      expect(ColorPalette.ui.hpBar.border).toBe('#212121');
    });

    test('energy bar colors are defined', () => {
      expect(ColorPalette.ui.energyBar).toBeDefined();
      expect(ColorPalette.ui.energyBar.fill).toBe('#2196f3');
      expect(ColorPalette.ui.energyBar.background).toBe('#424242');
    });

    test('menu colors are defined', () => {
      expect(ColorPalette.ui.menu).toBeDefined();
      expect(ColorPalette.ui.menu.background).toBe('#1a1a2e');
      expect(ColorPalette.ui.menu.border).toBe('#e94560');
      expect(ColorPalette.ui.menu.text).toBe('#ffffff');
    });
  });

  describe('Theme Colors', () => {
    test('castle theme is defined', () => {
      expect(ColorPalette.themes.castle).toBeDefined();
      expect(ColorPalette.themes.castle.primary).toBeDefined();
      expect(ColorPalette.themes.castle.secondary).toBeDefined();
    });

    test('forest theme is defined', () => {
      expect(ColorPalette.themes.forest).toBeDefined();
      expect(ColorPalette.themes.forest.primary).toBeDefined();
      expect(ColorPalette.themes.forest.secondary).toBeDefined();
    });

    test('cave theme is defined', () => {
      expect(ColorPalette.themes.cave).toBeDefined();
      expect(ColorPalette.themes.cave.primary).toBeDefined();
      expect(ColorPalette.themes.cave.secondary).toBeDefined();
    });

    test('hell theme is defined', () => {
      expect(ColorPalette.themes.hell).toBeDefined();
      expect(ColorPalette.themes.hell.primary).toBeDefined();
      expect(ColorPalette.themes.hell.secondary).toBeDefined();
    });
  });
});

describe('ColorUtils', () => {
  describe('withAlpha', () => {
    test('converts hex to RGBA number', () => {
      const result = withAlpha('#ff0000', 0.5);
      expect(typeof result).toBe('number');
    });

    test('handles full opacity', () => {
      const result = withAlpha('#00ff00', 1);
      expect(typeof result).toBe('number');
    });

    test('handles zero opacity', () => {
      const result = withAlpha('#0000ff', 0);
      expect(typeof result).toBe('number');
    });
  });

  describe('hexToNumber', () => {
    test('converts hex string to number', () => {
      expect(hexToNumber('#ff0000')).toBe(0xff0000);
      expect(hexToNumber('#00ff00')).toBe(0x00ff00);
      expect(hexToNumber('#0000ff')).toBe(0x0000ff);
    });

    test('handles white color', () => {
      expect(hexToNumber('#ffffff')).toBe(0xffffff);
    });

    test('handles black color', () => {
      expect(hexToNumber('#000000')).toBe(0x000000);
    });
  });

  describe('lightenColor', () => {
    test('lightens a dark color', () => {
      const result = lightenColor('#000000', 50);
      expect(result).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(result).not.toBe('#000000');
    });

    test('does not exceed white', () => {
      const result = lightenColor('#ffffff', 100);
      expect(result).toBe('#ffffff');
    });
  });

  describe('darkenColor', () => {
    test('darkens a light color', () => {
      const result = darkenColor('#ffffff', 50);
      expect(result).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(result).not.toBe('#ffffff');
    });

    test('does not go below black', () => {
      const result = darkenColor('#000000', 100);
      expect(result).toBe('#000000');
    });
  });

  describe('getEntityPalette', () => {
    test('returns player palette for player type', () => {
      const palette = getEntityPalette('player');
      expect(palette).toBe(ColorPalette.player);
    });

    test('returns melee enemy palette for melee types', () => {
      expect(getEntityPalette('meleeEnemy')).toBe(ColorPalette.meleeEnemy);
      expect(getEntityPalette('melee')).toBe(ColorPalette.meleeEnemy);
    });

    test('returns ranged enemy palette for ranged types', () => {
      expect(getEntityPalette('rangedEnemy')).toBe(ColorPalette.rangedEnemy);
      expect(getEntityPalette('ranged')).toBe(ColorPalette.rangedEnemy);
    });

    test('returns flying enemy palette for flying types', () => {
      expect(getEntityPalette('flyingEnemy')).toBe(ColorPalette.flyingEnemy);
      expect(getEntityPalette('flying')).toBe(ColorPalette.flyingEnemy);
    });

    test('returns boss palette for boss type', () => {
      const palette = getEntityPalette('boss');
      expect(palette).toBe(ColorPalette.boss);
    });

    test('returns player palette for unknown type', () => {
      const palette = getEntityPalette('unknown');
      expect(palette).toBe(ColorPalette.player);
    });
  });
});

describe('ColorPalette Integration with Particles', () => {
  test('all particle effect colors exist in ColorPalette', () => {
    // Verify all colors referenced in Particles.js exist
    expect(ColorPalette.effects.hit.spark).toBeDefined();
    expect(ColorPalette.effects.hit.sparkYellow).toBeDefined();
    expect(ColorPalette.effects.hit.sparkOrange).toBeDefined();
    
    expect(ColorPalette.effects.slash.blade).toBeDefined();
    expect(ColorPalette.effects.slash.trail).toBeDefined();
    
    expect(ColorPalette.effects.death.smoke).toBeDefined();
    expect(ColorPalette.effects.death.smokeDark).toBeDefined();
    expect(ColorPalette.effects.death.ember).toBeDefined();
    expect(ColorPalette.effects.death.emberGlow).toBeDefined();
    
    expect(ColorPalette.effects.doubleJump.ring).toBeDefined();
    expect(ColorPalette.effects.doubleJump.particles).toBeDefined();
    
    expect(ColorPalette.effects.particle.dust).toBeDefined();
    expect(ColorPalette.effects.particle.dustDark).toBeDefined();
    
    expect(ColorPalette.effects.energy.glow).toBeDefined();
    expect(ColorPalette.effects.energy.glowLight).toBeDefined();
    
    expect(ColorPalette.items.healthPotion.liquid).toBeDefined();
    expect(ColorPalette.items.healthPotion.bottleLight).toBeDefined();
    expect(ColorPalette.items.energyPotion.liquid).toBeDefined();
    expect(ColorPalette.items.energyPotion.bottleLight).toBeDefined();
    expect(ColorPalette.items.powerUp.core).toBeDefined();
    expect(ColorPalette.items.powerUp.aura).toBeDefined();
    expect(ColorPalette.items.scoreGem.gem).toBeDefined();
    expect(ColorPalette.items.scoreGem.facet).toBeDefined();
    
    expect(ColorPalette.rangedEnemy.projectile).toBeDefined();
    expect(ColorPalette.rangedEnemy.projectileGlow).toBeDefined();
    
    expect(ColorPalette.tiles.portal.energy).toBeDefined();
    expect(ColorPalette.tiles.portal.rune).toBeDefined();
    expect(ColorPalette.tiles.portal.core).toBeDefined();
  });

  test('all colors are valid hex format', () => {
    const hexRegex = /^#[0-9A-Fa-f]{6}$/;
    
    // Check effect colors
    Object.values(ColorPalette.effects).forEach(effectGroup => {
      Object.values(effectGroup).forEach(color => {
        expect(color).toMatch(hexRegex);
      });
    });
    
    // Check item colors
    Object.values(ColorPalette.items).forEach(itemGroup => {
      Object.values(itemGroup).forEach(color => {
        expect(color).toMatch(hexRegex);
      });
    });
  });
});