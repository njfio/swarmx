# Audio System & Settings Guide

## Overview

The Pitfall x Bubble Bobble mashup features a complete procedural audio system that generates all sound effects and music in real-time using the Web Audio API. No external audio files are required!

## Audio Features

### 🎵 Procedural Sound Generation

All audio is created programmatically using oscillators:
- **Square waves**: Classic 8-bit retro sounds (jumps, collectibles)
- **Sine waves**: Smooth, soft tones (bubbles)
- **Sawtooth waves**: Harsh, buzzy sounds (damage)
- **Triangle waves**: Mellow bass tones (music)

### 🔊 Sound Effects

| Sound | When It Plays | Description |
|-------|---------------|-------------|
| Jump | Player jumps | Ascending pitch (300Hz → 600Hz) |
| Bubble | Blowing a bubble | Descending pitch (800Hz → 400Hz) |
| Pop | Bubble bursts | Quick drop (600Hz → 100Hz) |
| Collect | Picking up items | C-E-G arpeggio |
| Damage | Player hit | Harsh descending buzz |
| Game Over | Player dies | Descending G-F-E-C melody |
| Button | UI hover | Short click |
| Menu Select | Menu navigation | Two-tone confirmation |

### 🎶 Background Music

A procedural chiptune loop featuring:
- **Melody**: 16-note pattern using square waves
- **Bass**: 8-note pattern using triangle waves
- **Style**: Upbeat, retro 8-bit atmosphere

## Settings Panel

Access the settings from the main menu by clicking **SETTINGS**.

### Available Options

#### Sound Effects Toggle
- **Default**: ON
- **Description**: Enable/disable all sound effects
- **Effect**: When OFF, no SFX will play

#### Music Toggle
- **Default**: ON
- **Description**: Enable/disable background music
- **Effect**: Music starts/stops immediately when toggled

#### AI Learning Rate (Display Only)
- **Value**: 0.1
- **Description**: Shows the AI's learning rate parameter
- **Note**: Currently informational; configurable in future updates

#### AI Exploration (Display Only)
- **Value**: 1.0
- **Description**: Shows the AI's exploration rate
- **Note**: Currently informational; configurable in future updates

### Reset AI Model

The **Reset AI Model** button clears the AI's learned behavior:
- Deletes saved Q-Table from browser storage
- AI will start fresh on next training session
- Confirmation message displays briefly after reset

## Using the Audio System

### For Players

1. **First Launch**: Click anywhere to enable audio (browser requirement)
2. **Quick Mute**: Use Settings to toggle sound/music
3. **Volume**: Currently fixed; adjustable via system volume

### For Developers

#### Basic Usage

```javascript
// Initialize in scene create()
this.audioManager = new AudioManager(this);
this.registry.set('audioManager', this.audioManager);

// Enable audio on user interaction
this.input.once('pointerdown', () => {
  this.audioManager.init();
  this.audioManager.startMusic();
});

// Play sounds
this.audioManager.playSFX('jump');
this.audioManager.playSFX('bubble');
```

#### Volume Control

```javascript
// Set music volume (0.0 - 1.0)
this.audioManager.setMusicVolume(0.5);

// Set SFX volume (0.0 - 1.0)
this.audioManager.setSFXVolume(0.7);

// Toggle controls
this.audioManager.toggleSound();  // Returns new state
this.audioManager.toggleMusic();  // Returns new state
```

#### Cleanup

```javascript
// In scene shutdown
shutdown() {
  this.audioManager.destroy();
}
```

## Technical Implementation

### AudioManager Class

Located in `src/utils/AudioManager.js`, the AudioManager provides:

**Properties:**
- `soundEnabled: boolean` - SFX on/off state
- `musicEnabled: boolean` - Music on/off state
- `musicVolume: number` - Music volume (0-1)
- `sfxVolume: number` - SFX volume (0-1)
- `initialized: boolean` - Whether AudioContext is ready

**Methods:**
- `init()` - Initialize AudioContext (requires user interaction)
- `playSFX(type)` - Play a sound effect
- `startMusic()` - Start background music
- `stopMusic()` - Stop background music
- `toggleSound()` - Toggle SFX on/off
- `toggleMusic()` - Toggle music on/off
- `setMusicVolume(volume)` - Set music volume
- `setSFXVolume(volume)` - Set SFX volume
- `destroy()` - Cleanup resources

### Browser Compatibility

The Web Audio API requires:
- Modern browser (Chrome, Firefox, Safari, Edge)
- User interaction before audio can play
- HTTPS or localhost for AudioContext

The AudioManager handles these requirements automatically:
1. Waits for user interaction before initializing
2. Falls back gracefully if Web Audio API unavailable
3. Stores settings in scene for persistence during session

### Settings Persistence

Settings are stored in the Phaser scene registry:
- Audio manager instance shared across scenes via `registry`
- Toggle states persist during game session
- AI model data stored in localStorage separately

## Troubleshooting

### No Sound Playing

1. **Click the game**: Audio requires user interaction first
2. **Check Settings**: Ensure Sound Effects and Music are ON
3. **Browser Settings**: Check if browser has muted the tab
4. **HTTPS**: Some browsers require HTTPS for Web Audio API

### Music Not Starting

1. **Toggle Settings**: Turn music OFF then ON again
2. **Scene Transition**: Music restarts on scene change
3. **Init First**: Ensure `init()` was called after user interaction

### Audio Glitches

1. **Performance**: Close other tabs/applications
2. **Browser**: Try refreshing the page
3. **Hardware**: Check system audio settings

## Future Enhancements

Planned audio improvements:
- [ ] Adjustable volume sliders in Settings
- [ ] Sound effect variations (pitch randomization)
- [ ] Dynamic music (intensity based on gameplay)
- [ ] Additional SFX (vine swing, enemy sounds)
- [ ] Audio visualization in AI training mode

---

*The audio system is designed to be lightweight, retro-authentic, and fully procedural. All sounds are generated in real-time with no external dependencies!*
