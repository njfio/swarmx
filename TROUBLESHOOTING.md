# 🔧 Troubleshooting Guide - Ninja Dungeon RL

Solutions for common issues, error messages, and performance problems.

## Table of Contents

- [Installation Issues](#installation-issues)
- [Game Won't Start](#game-wont-start)
- [Performance Problems](#performance-problems)
- [Control Issues](#control-issues)
- [Save/Load Problems](#saveload-problems)
- [AI Training Issues](#ai-training-issues)
- [Visual/Rendering Issues](#visualrendering-issues)
- [Audio Issues](#audio-issues)
- [Browser-Specific Issues](#browser-specific-issues)
- [Error Messages](#error-messages)

---

## Installation Issues

### `npm install` fails

**Error**: `npm ERR! code ERESOLVE`

**Solution**:
```bash
# Clear npm cache
npm cache clean --force

# Delete node_modules and lock file
rm -rf node_modules package-lock.json

# Reinstall
npm install
```

### Node.js version mismatch

**Error**: `The engine "node" is incompatible`

**Solution**:
```bash
# Check your version
node --version

# Install Node.js 18+ from https://nodejs.org
# Or use nvm:
nvm install 18
nvm use 18
```

### TypeScript compilation errors

**Error**: Multiple TypeScript errors during build

**Solution**:
```bash
# Check TypeScript version
npx tsc --version

# Clean and rebuild
npm run clean
npm run build:dev
```

---

## Game Won't Start

### Blank screen after launch

**Symptoms**: Page loads but shows blank/white screen

**Solutions**:

1. **Check browser console** (F12 → Console tab)
   - Look for red error messages
   - Common: WebGL not supported

2. **Enable hardware acceleration**:
   - Chrome: Settings → System → Use hardware acceleration
   - Firefox: Settings → Performance → Use hardware acceleration

3. **Try different browser**:
   - Chrome/Edge (recommended)
   - Firefox 88+
   - Safari 14+

4. **Clear browser cache**:
   - Chrome: Ctrl+Shift+Delete → Cached images and files
   - Firefox: Ctrl+Shift+Delete → Cache

### Stuck on loading screen

**Symptoms**: Loading bar doesn't complete

**Solutions**:

1. **Wait longer** - First load generates all sprites (may take 5-10 seconds)

2. **Check network** - Ensure no firewall blocking local assets

3. **Check console for errors**:
   ```
   Failed to load resource: net::ERR_FILE_NOT_FOUND
   ```

4. **Try incognito/private mode** - Rules out extension conflicts

### Game crashes immediately

**Symptoms**: Game starts then crashes with error

**Solutions**:

1. **Check available memory**:
   - Close other tabs
   - Restart browser

2. **Disable browser extensions**:
   - Ad blockers can interfere
   - Privacy extensions may block local storage

3. **Check WebGL support**:
   ```javascript
   // Open console (F12) and run:
   const canvas = document.createElement('canvas');
   console.log('WebGL:', !!canvas.getContext('webgl'));
   console.log('WebGL2:', !!canvas.getContext('webgl2'));
   ```

---

## Performance Problems

### Low FPS / Stuttering

**Symptoms**: Game runs below 60 FPS, feels choppy

**Diagnostics**:
- Press `F4` to show FPS counter
- Press `F3` to show debug overlay

**Solutions**:

1. **Reduce dungeon size**:
   ```
   Settings → Dungeon Size → Small (41x41)
   ```

2. **Disable AI training visualization**:
   ```
   Settings → AI Training → Speed: Max (no rendering)
   ```

3. **Close other tabs** - Each tab uses memory and CPU

4. **Check GPU usage**:
   - Chrome: `chrome://gpu`
   - Should show "WebGL: Hardware accelerated"

5. **Reduce quality settings**:
   ```
   Settings → Quality → Low
   ```
   - Disables particles
   - Reduces shadow effects
   - Limits enemy count

### Input lag

**Symptoms**: Delay between pressing key and action

**Solutions**:

1. **Enable game mode** on your monitor

2. **Reduce browser overhead**:
   - Close extensions
   - Disable smooth scrolling

3. **Check frame rate**:
   - If FPS is low, input will feel laggy
   - See "Low FPS" solutions above

### Memory usage growing

**Symptoms**: Browser becomes slower over time

**Diagnostics**:
```javascript
// Open console and check:
tf.memory().numTensors  // Should stay under 1000
```

**Solutions**:

1. **Force cleanup**:
   ```javascript
   // In browser console:
   tf.disposeVariables();
   ```

2. **Restart training periodically**:
   - Save model
   - Refresh page
   - Load model

3. **Reduce buffer size**:
   ```
   AI Settings → Memory Size → 50000
   ```

---

## Control Issues

### Keyboard not responding

**Symptoms**: Key presses don't register

**Solutions**:

1. **Check focus** - Click on game canvas

2. **Check for key conflicts**:
   - Browser shortcuts (Ctrl+W, etc.)
   - Extension shortcuts

3. **Reset controls**:
   ```
   Settings → Controls → Reset to Default
   ```

4. **Try alternative keys**:
   - WASD instead of arrows
   - J/Z instead of default attack keys

### Gamepad not working

**Symptoms**: Controller doesn't respond

**Solutions**:

1. **Connect before launching** - Plug in gamepad first

2. **Press a button** - Some browsers require button press to detect

3. **Check browser support**:
   ```javascript
   // In console:
   navigator.getGamepads()
   // Should show connected gamepad
   ```

4. **Try different gamepad** - Not all controllers are supported

5. **Check button mapping**:
   ```
   Settings → Controls → Gamepad → Calibrate
   ```

### Remapping controls

**How to remap**:

1. Open Settings → Controls
2. Click on the action you want to remap
3. Press the new key/button
4. Click "Save"

**Export/Import mappings**:
```javascript
// Export current mapping
const mapping = getControlMapping();
localStorage.setItem('my_controls', JSON.stringify(mapping));

// Import mapping
const saved = localStorage.getItem('my_controls');
setControlMapping(JSON.parse(saved));
```

---

## Save/Load Problems

### Save failed

**Error**: "Failed to save game"

**Solutions**:

1. **Check localStorage quota**:
   ```javascript
   // In console:
   let total = 0;
   for (let key in localStorage) {
     total += localStorage[key].length * 2; // UTF-16
   }
   console.log('Used:', (total / 1024 / 1024).toFixed(2), 'MB');
   ```

2. **Clear old saves**:
   ```
   Main Menu → Load Game → Delete old saves
   ```

3. **Disable private browsing** - Private mode may not persist localStorage

### Save corrupted

**Error**: "Save data is corrupted"

**Solutions**:

1. **Use backup save**:
   ```javascript
   // In console:
   const backup = localStorage.getItem('ninja_dungeon_save_backup');
   localStorage.setItem('ninja_dungeon_save_1', backup);
   ```

2. **Clear corrupted save**:
   ```
   Main Menu → Load Game → Delete corrupted slot
   ```

3. **Export/Import**:
   - Export saves regularly as backup
   - Settings → Save Management → Export All

### Save disappeared

**Symptoms**: Save slots show empty

**Possible Causes**:
- Browser cleared data (storage pressure)
- Different browser/profile
- Browser update reset data

**Prevention**:
1. **Export saves regularly**
2. **Use multiple save slots**
3. **Back up localStorage**:
   ```javascript
   // Export all game data
   const data = {};
   for (let key in localStorage) {
     if (key.startsWith('ninja_dungeon_')) {
       data[key] = localStorage[key];
     }
   }
   console.log(JSON.stringify(data));
   ```

---

## AI Training Issues

### Training not starting

**Symptoms**: Clicking "Start Training" does nothing

**Solutions**:

1. **Check WebGL**:
   ```javascript
   tf.getBackend()  // Should be 'webgl' or 'cpu'
   ```

2. **Try CPU mode**:
   ```javascript
   await tf.setBackend('cpu');
   ```

3. **Check console for errors**:
   - TensorFlow.js initialization errors
   - Memory allocation failures

### Agent not learning

**Symptoms**: Reward stays flat after 500+ episodes

**Solutions**:

1. **Check exploration**:
   - Epsilon should be decreasing
   - If stuck at 1.0, check epsilonDecay

2. **Verify rewards**:
   ```javascript
   // Check recent rewards
   agent.getMetrics().averageReward
   ```

3. **Try different hyperparameters**:
   ```
   Learning Rate: 0.0005 (lower)
   Batch Size: 64 (higher)
   Memory Size: 50000 (check)
   ```

4. **Reset and retry**:
   ```
   Training → Reset Agent
   ```

### Training crashes

**Symptoms**: Training stops with error

**Common Errors**:

1. **"Out of memory"**:
   ```
   Solution: Reduce buffer size to 25000
   ```

2. **"Tensor disposed"**:
   ```
   Solution: Refresh page and reload model
   ```

3. **"WebGL context lost"**:
   ```
   Solution: Reduce network size, close other tabs
   ```

### Model won't save/load

**Error**: "Failed to save model" or "No saved model found"

**Solutions**:

1. **Check localStorage**:
   ```javascript
   localStorage.getItem('ninja_dungeon_agent')
   // Should return JSON string
   ```

2. **Clear and retrain**:
   ```javascript
   localStorage.removeItem('ninja_dungeon_agent');
   ```

3. **Export manually**:
   ```javascript
   // Save model data
   const data = {
     weights: agent.network.getWeights(),
     metrics: agent.getMetrics()
   };
   console.log(JSON.stringify(data));
   ```

---

## Visual/Rendering Issues

### Sprites look wrong

**Symptoms**: Characters/tiles appear corrupted or missing

**Solutions**:

1. **Clear asset cache**:
   - Refresh page (Ctrl+F5 or Cmd+Shift+R)

2. **Regenerate sprites**:
   ```
   Settings → Debug → Regenerate Assets
   ```

3. **Check WebGL**:
   - Sprites require WebGL for proper rendering

### Screen tearing

**Symptoms**: Horizontal tears during movement

**Solutions**:

1. **Enable VSync**:
   - GPU control panel → VSync → On

2. **Use fullscreen**:
   - Press F11 for fullscreen mode

3. **Update graphics drivers**

### UI elements misaligned

**Symptoms**: Health bar, minimap in wrong position

**Solutions**:

1. **Reset UI layout**:
   ```
   Settings → UI → Reset Layout
   ```

2. **Check window size**:
   - Game designed for 16:9 aspect ratio
   - Resize window or use fullscreen

### Colors look wrong

**Symptoms**: Washed out or incorrect colors

**Solutions**:

1. **Check monitor color profile**

2. **Disable browser color correction**:
   - Chrome: `chrome://flags` → Force color profile → sRGB

---

## Audio Issues

### No sound

**Symptoms**: Game runs but no audio

**Solutions**:

1. **Check volume settings**:
   ```
   Settings → Audio → Music/SFX Volume
   ```

2. **Check browser audio**:
   - Some browsers block autoplay audio
   - Click anywhere to enable audio

3. **Check system volume**:
   - OS volume mixer
   - Browser volume in mixer

### Audio crackling

**Symptoms**: Distorted or crackling sound

**Solutions**:

1. **Reduce audio quality**:
   ```
   Settings → Audio → Quality → Low
   ```

2. **Close other audio sources**

3. **Update audio drivers**

---

## Browser-Specific Issues

### Chrome

| Issue | Solution |
|-------|----------|
| WebGL disabled | `chrome://settings` → System → Hardware acceleration |
| High memory | `chrome://flags` → Enable tab discarding |
| Extensions conflict | Test in incognito mode |

### Firefox

| Issue | Solution |
|-------|----------|
| WebGL slow | `about:config` → `webgl.force-enabled` → true |
| Storage cleared | Check `about:preferences` → Privacy → History |
| Gamepad not detected | May need to press button after page load |

### Safari

| Issue | Solution |
|-------|----------|
| WebGL limited | Update to Safari 14+ |
| localStorage limited | May prompt for permission |
| No gamepad support | Use keyboard controls |

### Edge

| Issue | Solution |
|-------|----------|
| Same as Chrome | Edge uses Chromium, same solutions apply |
| IE mode | Ensure not running in IE compatibility mode |

---

## Error Messages

### Common Errors

#### `WebGL: CONTEXT_LOST_WEBGL`

**Cause**: GPU ran out of memory or driver crash

**Solution**:
1. Close other tabs using WebGL (YouTube, etc.)
2. Reduce dungeon size
3. Update graphics drivers
4. Restart browser

#### `Failed to fetch dynamically imported module`

**Cause**: File not found or network error

**Solution**:
1. Check file exists in `dist/` folder
2. Rebuild: `npm run build`
3. Clear browser cache

#### `Uncaught TypeError: Cannot read properties of null`

**Cause**: Entity or object not initialized

**Solution**:
1. Refresh page
2. Check console for earlier errors
3. Reset game state

#### `localStorage is not available`

**Cause**: Private browsing or storage disabled

**Solution**:
1. Exit private/incognito mode
2. Enable cookies/storage in browser settings

#### `TensorFlow.js backend not found`

**Cause**: WebGL not available and CPU fallback failed

**Solution**:
```javascript
// Manually set CPU backend
await tf.setBackend('cpu');
await tf.ready();
```

#### `Maximum call stack size exceeded`

**Cause**: Infinite recursion in pathfinding or AI

**Solution**:
1. Reduce dungeon size
2. Refresh page
3. Report bug with save file

### Error Codes

| Code | Description | Solution |
|------|-------------|----------|
| `E001` | Asset load failed | Clear cache, refresh |
| `E002` | Save corrupted | Use backup or delete |
| `E003` | WebGL required | Enable hardware acceleration |
| `E004` | Memory limit | Close tabs, reduce quality |
| `E005` | AI model invalid | Reset agent, retrain |

---

## Getting Help

### Before Reporting a Bug

1. **Check this guide** - Your issue may be listed
2. **Try basic fixes**:
   - Refresh page
   - Clear cache
   - Try different browser
   - Disable extensions
3. **Check console** (F12) for error messages
4. **Try incognito mode** - Rules out extension issues

### Reporting Bugs

Include:
1. **Browser and version**: Chrome 120, Firefox 121, etc.
2. **Operating system**: Windows 11, macOS 14, Ubuntu 22.04
3. **Steps to reproduce**
4. **Console errors** (copy from F12 console)
5. **Screenshots** if visual issue
6. **Save file** if gameplay issue

### Debug Information

Run this in console to gather debug info:

```javascript
const debug = {
  browser: navigator.userAgent,
  webgl: !!document.createElement('canvas').getContext('webgl'),
  webgl2: !!document.createElement('canvas').getContext('webgl2'),
  localStorage: !!window.localStorage,
  gamepad: !!navigator.getGamepads,
  memory: performance.memory ? {
    used: (performance.memory.usedJSHeapSize / 1024 / 1024).toFixed(2) + ' MB',
    total: (performance.memory.totalJSHeapSize / 1024 / 1024).toFixed(2) + ' MB'
  } : 'N/A',
  tfBackend: typeof tf !== 'undefined' ? tf.getBackend() : 'Not loaded'
};
console.log(JSON.stringify(debug, null, 2));
```

### Community Resources

- **GitHub Issues**: Report bugs and feature requests
- **Discord**: Real-time help from community
- **Wiki**: Additional documentation and guides

---

## Quick Reference

### Keyboard Shortcuts

| Key | Action |
|-----|--------|
| `F3` | Toggle debug overlay |
| `F4` | Toggle FPS counter |
| `F5` | Quick save |
| `F9` | Quick load |
| `F11` | Fullscreen |
| `F12` | Browser developer tools |

### Console Commands

```javascript
// Performance
fps()                    // Show FPS
memory()                 // Show memory usage

// Game
godmode()               // Invincibility (debug)
noclip()                // Walk through walls (debug)
killall()               // Kill all enemies (debug)

// AI
ai.reset()              // Reset agent
ai.save()               // Save model
ai.load()               // Load model
ai.metrics()            // Show metrics
```

---

*For more help, see the [README](README.md) or [Configuration Reference](CONFIG.md)*
