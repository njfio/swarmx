# Troubleshooting Guide

Common issues and solutions for Ninja Gaiden Roguelike.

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
   - Chrome: Settings → Privacy → Site Settings → JavaScript
   - Firefox: about:config → javascript.enabled = true

3. **Update browser:**
   - Chrome 90+, Firefox 88+, Safari 14+, Edge 90+

### Symptom: Console errors on startup

```
Error: Failed to load module script
```
**Solution:** Ensure server is running with `npm run dev`

```
TypeError: Cannot read property 'getContext' of null
```
**Solution:** Canvas element not found. Check `index.html` has `<div id="game-container">`

## Performance Issues

### Symptom: Low frame rate (< 30 FPS)

**Solutions:**

1. **Reduce dungeon size:**
   ```typescript
   // In src/config/dungeon.config.ts
   minRooms: 4,
   maxRooms: 6,
   roomMinSize: 6,
   roomMaxSize: 10
   ```

2. **Limit enemy count:**
   Fewer enemies per room reduces collision checks

3. **Close AI Dashboard:**
   Dashboard updates can be expensive

### Symptom: Stuttering during combat

**Causes:**
- Too many collision checks
- Particle overload

**Solutions:**
- Reduce max enemies per room to 5
- Lower particle effects in combat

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

2. **Let it train:**
   - AI needs 50-100 episodes to show improvement
   - Exploration rate should drop below 50%

### Symptom: AI gets stuck in loops

**Common Patterns:**
- Moving back and forth
- Jumping repeatedly
- Ignoring enemies

**Solutions:**
1. Reset model to restart exploration
2. Check IDLE_TOO_LONG reward is working
3. Ensure state encoder includes velocity

### Symptom: AI actions seem random

**Cause:** High exploration rate or untrained model

**Solution:** Let AI train for 50+ episodes. Exploration should drop below 50%.

## Controls Not Responding

### Symptom: Keyboard input not working

**Solutions:**

1. **Click on game canvas** to ensure focus

2. **Verify key bindings:**
   - Movement: WASD or Arrow keys
   - Jump: Space, W, or Up
   - Attack: Z or J
   - Shuriken: X or K

### Symptom: Gamepad not detected

**Solutions:**
1. Connect gamepad before loading game
2. Press any button to activate
3. Test at [gamepadtester.com](https://gamepadtester.com)

## Audio Problems

### Symptom: No sound

**Cause:** Browser autoplay policy

**Solutions:**
1. Click anywhere on game first (audio requires user gesture)
2. Check browser audio permissions
3. Try different browser

## Dungeon Generation Issues

### Symptom: Rooms overlap

**Cause:** Generation algorithm edge case

**Solution:** Start new game (rare occurrence)

### Symptom: Player spawns in wall

**Solution:** Start new game (will respawn correctly)

## Save Data Problems

### Symptom: High scores not saving

**Cause:** Private browsing mode blocks localStorage

**Solution:** Use normal browsing mode

### Symptom: AI model not persisting

**Solutions:**
1. Verify storage: `console.log(localStorage.getItem('ninja_gaiden_ai_model'))`
2. Export model from dashboard as backup
3. Clear storage if corrupted: `localStorage.clear()`

## Browser-Specific Issues

### Chrome
- Ensure WebGL is enabled
- Disable extensions if issues persist

### Firefox
- Enable hardware acceleration in settings
- Check `dom.gamepad.enabled` in about:config

### Safari
- Audio requires user interaction first
- Update to latest version

### Mobile
- Touch controls are limited
- Desktop is recommended

## FAQ

**Q: Can I play on mobile?**
A: Basic support exists but touch controls are limited. Desktop is recommended.

**Q: Does the AI learn between sessions?**
A: Yes! The model is saved to localStorage and loads automatically.

**Q: How long until AI learns to play well?**
A: Usually 50-100 episodes to show basic survival skills.

**Q: How do I reset everything?**
A: Open browser console and run `localStorage.clear()`, then refresh.

**Q: Can I export my AI model?**
A: Yes, use the AI Dashboard → Export button.

## Getting Help

When reporting issues, include:

1. **Browser and version:**
   ```
   Chrome 120.0.6099.130 (64-bit)
   ```

2. **Console errors:**
   ```
   Copy/paste any red errors from F12 console
   ```

3. **Steps to reproduce**

Open an issue on GitHub with this information.
