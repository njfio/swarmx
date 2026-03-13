# Troubleshooting Guide

Common issues and solutions for Ninja Gaiden Roguelike.

## Table of Contents

- [Game Won't Start](#game-wont-start)
- [Performance Issues](#performance-issues)
- [AI Not Working](#ai-not-working)
- [Controls Not Responding](#controls-not-responding)
- [Audio Problems](#audio-problems)
- [Dungeon Generation Issues](#dungeon-generation-issues)
- [Save Data Problems](#save-data-problems)
- [Browser-Specific Issues](#browser-specific-issues)

## Game Won't Start

### Symptom: Blank screen or loading stuck

**Possible Causes:**
1. WebGL not supported
2. JavaScript disabled
3. Old browser version

**Solutions:**

1. **Check WebGL support:**
   - Visit [webglreport.com](https://webglreport.com)
   - Ensure WebGL 2.0 is supported
   - Update graphics drivers

2. **Enable JavaScript:**
   - Chrome: Settings → Privacy & Security → Site Settings → JavaScript
   - Firefox: about:config → javascript.enabled = true

3. **Update browser:**
   - Chrome 90+, Firefox 88+, Safari 14+, Edge 90+

### Symptom: Console errors on startup

**Common Errors:**

```
Error: Failed to load module script
```
**Solution:** Ensure server is running with correct MIME types. Use `npm run dev`.

```
TypeError: Cannot read property 'getContext' of null
```
**Solution:** Canvas element not found. Check `index.html` has `<div id="game-container">`.

```
Uncaught ReferenceError: Phaser is not defined
```
**Solution:** Phaser not loaded. Run `npm install` again.

## Performance Issues

### Symptom: Low frame rate (< 30 FPS)

**Diagnostic Steps:**

1. Open browser DevTools (F12)
2. Go to Performance tab
3. Record 5 seconds of gameplay
4. Check for:
   - Long JavaScript tasks (> 16ms)
   - Memory spikes
   - Excessive DOM updates

**Solutions:**

1. **Reduce particle effects:**
   - Edit `GAME_CONFIG` in `game.config.ts`
   - Decrease `particleCount` values

2. **Lower dungeon size:**
   ```typescript
   export const DUNGEON_CONFIG = {
     minRooms: 4,
     maxRooms: 6,
     roomMinSize: 6,
     roomMaxSize: 10,
   };
   ```

3. **Disable AI dashboard:**
   - Dashboard updates can be expensive
   - Close dashboard when not needed

4. **Check for memory leaks:**
   - Monitor memory usage in DevTools
   - Should stay under 512MB

### Symptom: Stuttering during combat

**Causes:**
- Too many collision checks
- Particle overload
- Enemy AI calculations

**Solutions:**

1. Limit enemy count per room:
   ```typescript
   const maxEnemies = 5; // Reduce from default
   ```

2. Simplify collision detection:
   - Use spatial partitioning (already implemented)
   - Reduce collision check frequency

## AI Not Working

### Symptom: AI doesn't learn or improve

**Diagnostic:**

1. Open AI Dashboard from menu
2. Check metrics:
   - Episode count increasing?
   - Exploration rate decaying?
   - Loss decreasing?

**Solutions:**

1. **Reset AI model:**
   - AI Dashboard → Reset Model button
   - Or clear localStorage: `localStorage.clear()`

2. **Adjust learning parameters:**
   ```typescript
   // In ai.config.ts
   export const AI_CONFIG = {
     learningRate: 0.001,      // Try 0.0005 - 0.01
     explorationDecay: 0.995,  // Try 0.99 - 0.999
     batchSize: 32,            // Try 16 - 64
   };
   ```

3. **Check reward function:**
   - Open browser console
   - Look for reward values
   - Should be positive for good actions

### Symptom: AI gets stuck in loops

**Common Patterns:**
- Moving back and forth
- Jumping repeatedly
- Ignoring enemies

**Solutions:**

1. **Increase exploration:**
   - Higher exploration prevents getting stuck
   - Reset model to restart exploration

2. **Add anti-stuck penalty:**
   - Already implemented in `RewardSystem`
   - Check `IDLE_TOO_LONG` reward

3. **Improve state representation:**
   - Add more features to `StateEncoder`
   - Include velocity history

### Symptom: AI actions seem random

**Cause:** High exploration rate or untrained model

**Solutions:**

1. Let AI train for 50+ episodes
2. Check exploration rate in dashboard
3. Should be below 50% after training

## Controls Not Responding

### Symptom: Keyboard input not working

**Solutions:**

1. **Check focus:**
   - Click on game canvas
   - Ensure game window has focus

2. **Verify key bindings:**
   - Default: WASD or Arrow keys
   - Jump: Space, W, or Up
   - Attack: Z or J
   - Shuriken: X or K

3. **Browser shortcuts conflict:**
   - Some browsers use Ctrl+W, Ctrl+T
   - Use different key bindings if needed

### Symptom: Gamepad not detected

**Solutions:**

1. **Connect before loading:**
   - Connect gamepad before opening game
   - Press any button to activate

2. **Check browser support:**
   - Chrome: Full support
   - Firefox: Good support
   - Safari: Limited support

3. **Verify gamepad works:**
   - Visit [gamepadtester.com](https://gamepadtester.com)
   - Ensure all buttons respond

## Audio Problems

### Symptom: No sound

**Common Cause:** Browser autoplay policy

**Solutions:**

1. **Interact with page first:**
   - Click anywhere on game
   - Audio context requires user gesture

2. **Check browser settings:**
   - Chrome: Site Settings → Sound → Allow
   - Firefox: Page Info → Permissions → Autoplay

3. **Try different browser:**
   - Some browsers are stricter

### Symptom: Distorted or crackling audio

**Solutions:**

1. **Reduce audio quality:**
   - Not currently configurable
   - May indicate hardware issue

2. **Check system audio:**
   - Ensure no other apps using audio
   - Update audio drivers

## Dungeon Generation Issues

### Symptom: Rooms overlap

**Cause:** Generation algorithm edge case

**Solutions:**

1. **Increase padding:**
   ```typescript
   // In DungeonGenerator.ts
   const padding = 3; // Increase from 2
   ```

2. **Reduce room count:**
   - Fewer rooms = less chance of overlap

3. **Regenerate:**
   - Start new game to try again

### Symptom: Exit unreachable

**Cause:** Corridor generation failed

**Solutions:**

1. This is very rare (1% of games)
2. Start new game
3. If persistent, report as bug

### Symptom: Player spawns in wall

**Cause:** Spawn point calculation error

**Solutions:**

1. Start new game (will respawn correctly)
2. If persistent:
   ```typescript
   // Add validation in GameScene.ts
   if (this.isWallTile(spawnX, spawnY)) {
     // Find nearest floor tile
   }
   ```

## Save Data Problems

### Symptom: High scores not saving

**Cause:** localStorage unavailable or full

**Solutions:**

1. **Check private browsing:**
   - Private/incognito mode blocks localStorage
   - Use normal browsing mode

2. **Clear storage:**
   ```javascript
   // In browser console
   localStorage.clear();
   ```

3. **Check quota:**
   ```javascript
   // In browser console
   console.log(localStorage.length);
   ```

### Symptom: AI model not persisting

**Solutions:**

1. **Verify storage:**
   ```javascript
   console.log(localStorage.getItem('ninja_gaiden_ai_model'));
   ```

2. **Export model:**
   - AI Dashboard → Export button
   - Save as backup

3. **Import if needed:**
   - AI Dashboard → Import button

## Browser-Specific Issues

### Chrome

**Issue:** "Aw, Snap" error
- **Solution:** Disable extensions, clear cache

**Issue:** Memory limit
- **Solution:** Close other tabs

### Firefox

**Issue:** Slower performance
- **Solution:** Enable hardware acceleration in settings

**Issue:** Gamepad issues
- **Solution:** Enable `dom.gamepad.enabled` in about:config

### Safari

**Issue:** Audio not playing
- **Solution:** Must interact with page first

**Issue:** WebGL warnings
- **Solution:** Update to latest Safari version

### Edge

**Issue:** Same as Chrome (Chromium-based)
- **Solutions:** Same as Chrome

## Getting Help

### Before Asking for Help

1. Check browser console for errors (F12)
2. Try in different browser
3. Clear cache and cookies
4. Disable browser extensions
5. Try incognito/private mode

### Information to Include

When reporting issues, include:

1. **Browser and version:**
   ```
   Chrome 120.0.6099.130 (64-bit)
   ```

2. **Operating system:**
   ```
   Windows 11 Pro 22H2
   ```

3. **Console errors:**
   ```
   Copy/paste any red errors
   ```

4. **Steps to reproduce:**
   ```
   1. Start game
   2. Select AI mode
   3. Wait 30 seconds
   4. Game freezes
   ```

5. **Expected vs actual behavior**

### Reporting Bugs

Open an issue on GitHub with:
- Clear title
- Description of problem
- Steps to reproduce
- Browser/OS info
- Console errors
- Screenshots if applicable

## FAQ

**Q: Can I play on mobile?**
A: Basic support exists but touch controls are limited. Desktop is recommended.

**Q: Does the AI learn between sessions?**
A: Yes! The model is saved to localStorage and loads automatically.

**Q: How long until AI learns to play well?**
A: Usually 50-100 episodes to show basic survival skills.

**Q: Can I adjust game difficulty?**
A: Edit `DUNGEON_CONFIG` and `GAME_CONFIG` in config files.

**Q: Why are there no sound effects?**
A: Audio is planned for future updates. Currently visual-only.

**Q: How do I reset everything?**
A: Open browser console and run `localStorage.clear()`, then refresh.

**Q: Can I export my AI model?**
A: Yes, use the AI Dashboard → Export button.

**Q: What's the max score?**
A: No hard limit. Scores in millions are possible with skilled play.
