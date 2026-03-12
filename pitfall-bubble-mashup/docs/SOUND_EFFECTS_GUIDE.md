# Retro Sound Effects Implementation Guide

## Overview

The Pitfall x Bubble Bobble mashup game uses procedural audio generation via the Web Audio API to create authentic retro-style sound effects and chiptune music. All sounds are generated programmatically - no external audio files required!

## Architecture

### AudioManager Class (`src/utils/AudioManager.js`)

The `AudioManager` is a singleton-style utility that handles all game audio:

```
AudioManager
├── Sound Effects (SFX)
│   ├── Jump Sound
│   ├── Bubble Blow Sound
│   ├── Bubble Pop Sound
│   ├── Item Collect Sound
│   ├── Damage Sound
│   ├── Game Over Sound
│   └── Menu/UI Sounds
└── Background Music
    └── Chiptune Loop
```

## Sound Effects Specifications

### 1. Jump Sound
- **Type**: Square wave
- **Frequency**: 300Hz → 600Hz (sweep up)
- **Duration**: 150ms
- **Volume**: 30%
- **Character**: Classic arcade jump sound

### 2. Bubble Blow Sound
- **Type**: Sine wave
- **Frequency**: 800Hz → 400Hz (sweep down)
- **Duration**: 200ms
- **Volume**: 20%
- **Character**: Soft, bubbly sound

### 3. Bubble Pop Sound
- **Type**: Sine wave
- **Frequency**: 600Hz → 100Hz (quick drop)
- **Duration**: 100ms
- **Volume**: 40%
- **Character**: Sharp pop effect

### 4. Item Collect Sound
- **Type**: Square wave arpeggio
- **Notes**: C5 → E5 → G5 (ascending triad)
- **Duration**: 80ms per note (240ms total)
- **Volume**: 25%
- **Character**: Classic pickup jingle

### 5. Damage Sound
- **Type**: Sawtooth wave
- **Frequency**: 200Hz → 50Hz (descending)
- **Duration**: 300ms
- **Volume**: 40%
- **Character**: Harsh hit sound

### 6. Game Over Sound
- **Type**: Square wave descending melody
- **Notes**: G4 → F4 → E4 → C4
- **Duration**: 200ms per note (800ms total)
- **Volume**: 30%
- **Character**: Dramatic death jingle

### 7. Menu Select Sound
- **Type**: Square wave
- **Frequency**: 880Hz → 1100Hz (quick blip)
- **Duration**: 100ms
- **Volume**: 25%
- **Character**: Menu navigation feedback

### 8. Button Hover Sound
- **Type**: Square wave
- **Frequency**: 440Hz
- **Duration**: 50ms
- **Volume**: 20%
- **Character**: Subtle UI feedback

## Background Music

### Chiptune Loop
The background music is a procedural chiptune composition featuring:

**Melody Line** (Square Wave):
- Notes: C4, D4, E4, F4, G4, G4, A4, G4, F4, E4, D4, D4, C4, D4, E4, C4
- Tempo: ~300 BPM (200ms per beat)
- Volume: 15%

**Bass Line** (Triangle Wave):
- Notes: C3, C3, D3, D3, E3, E3, D3, D3
- Tempo: Matches melody
- Volume: 10%

The melody and bass loops create a continuous, upbeat chiptune atmosphere reminiscent of classic 8-bit games.

## Integration Points

### PlayScene Integration

```javascript
// Initialize audio (called in create())
this.input.once('pointerdown', () => {
  this.audioManager.init();
  this.audioManager.startMusic();
});

// Jump sound (in updatePlayerInput())
if (jumpPressed) {
  this.audioManager.playSFX('jump');
}

// Bubble sound (in shootBubble())
this.audioManager.playSFX('bubble');

// Pop sound (in bubbleHitEnemy())
this.audioManager.playSFX('pop');

// Collect sound (in collectItem())
this.audioManager.playSFX('collect');

// Damage sound (in playerHit())
this.audioManager.playSFX('damage');

// Game over (in playerDeath())
this.audioManager.playSFX('gameOver');
this.audioManager.stopMusic();
```

### MenuScene Integration

```javascript
// Button hover
.on('pointerover', () => {
  this.audioManager.playSFX('button');
})

// Button click
.on('pointerdown', () => {
  this.audioManager.playSFX('menuSelect');
})
```

## Volume Controls

The AudioManager supports separate volume controls:

```javascript
// Master SFX volume (0.0 - 1.0)
audioManager.setSFXVolume(0.5);

// Music volume (0.0 - 1.0)
audioManager.setMusicVolume(0.3);

// Toggle SFX on/off
audioManager.toggleSound();

// Toggle music on/off
audioManager.toggleMusic();
```

## Browser Compatibility

The Web Audio API requires user interaction before audio can play. The AudioManager handles this by:

1. Creating AudioContext on first user interaction
2. Showing "Click to enable audio" prompt if needed
3. Gracefully degrading if Web Audio API not available

```javascript
// Check if audio initialized
if (!audioManager.initialized) {
  // Show click prompt
  this.input.once('pointerdown', () => {
    audioManager.init();
  });
}
```

## Technical Details

### Wave Types Used
- **Square Wave**: Classic 8-bit sound (jump, collect, menu)
- **Sine Wave**: Softer tones (bubble sounds)
- **Sawtooth Wave**: Harsher tones (damage)
- **Triangle Wave**: Mellow bass tones (music)

### Audio Context Setup
```javascript
this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
```

### Oscillator Pattern
```javascript
createOscillator(frequency, type, duration, volume) {
  const oscillator = this.audioContext.createOscillator();
  const gainNode = this.audioContext.createGain();
  
  oscillator.connect(gainNode);
  gainNode.connect(this.audioContext.destination);
  
  oscillator.frequency.value = frequency;
  oscillator.type = type;
  
  gainNode.gain.setValueAtTime(volume, this.audioContext.currentTime);
  gainNode.gain.exponentialRampToValueAtTime(0.01, this.audioContext.currentTime + duration);
  
  return { oscillator, gainNode };
}
```

## Performance Considerations

1. **Oscillator Reuse**: Each sound creates/disposes oscillators - minimal memory footprint
2. **Music Loop**: Uses setTimeout for timing - simple but effective for retro games
3. **Volume Scaling**: All sounds respect master volume settings
4. **Cleanup**: AudioManager.destroy() properly closes AudioContext

## Future Enhancements

Potential additions for more polish:
- Sound pooling for frequently played sounds
- Pitch randomization for variety
- Echo/reverb effects
- Dynamic music (intensity based on gameplay)
- Additional sound effects (vine swing, level complete, etc.)
