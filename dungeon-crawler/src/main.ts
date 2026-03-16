import Phaser from 'phaser';
import { GameConfig } from './types/config';
import { BootScene } from './scenes/BootScene';
import { MenuScene } from './scenes/MenuScene';
import { GameScene } from './scenes/GameScene';
import { UIScene } from './scenes/UIScene';
import { TrainingScene } from './scenes/TrainingScene';

// Default game configuration
const defaultConfig: GameConfig = {
  width: 800,
  height: 600,
  tileSize: 32,
  dungeonLevel: 1,
  aiEnabled: false,
  trainingMode: false,
  debugMode: false,
  soundEnabled: true,
  musicVolume: 0.5,
  sfxVolume: 0.7,
};

// Phaser game configuration
const phaserConfig: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'game-container',
  width: defaultConfig.width,
  height: defaultConfig.height,
  pixelArt: true,
  physics: {
    default: 'arcade',
    arcade: {
      gravity: { x: 0, y: 0 },
      debug: defaultConfig.debugMode,
    },
  },
  scene: [BootScene, MenuScene, GameScene, UIScene, TrainingScene],
  backgroundColor: '#1a1a2e',
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  render: {
    antialias: false,
    pixelArt: true,
    roundPixels: true,
  },
};

// Initialize game
class DungeonCrawlerGame {
  private game: Phaser.Game;
  private config: GameConfig;

  constructor(config: Partial<GameConfig> = {}) {
    this.config = { ...defaultConfig, ...config };
    this.game = new Phaser.Game(phaserConfig);
    
    // Store config in registry for access by scenes
    this.game.registry.set('gameConfig', this.config);
    
    // Hide loading screen once game is ready
    this.game.events.once('ready', () => {
      const loadingElement = document.getElementById('loading');
      if (loadingElement) {
        loadingElement.style.display = 'none';
      }
    });
  }

  getConfig(): GameConfig {
    return this.config;
  }

  setConfig(updates: Partial<GameConfig>): void {
    this.config = { ...this.config, ...updates };
    this.game.registry.set('gameConfig', this.config);
  }

  getGame(): Phaser.Game {
    return this.game;
  }

  startTraining(): void {
    this.config.trainingMode = true;
    this.config.aiEnabled = true;
    this.game.registry.set('gameConfig', this.config);
    this.game.scene.start('TrainingScene');
  }

  startGame(): void {
    this.config.trainingMode = false;
    this.game.registry.set('gameConfig', this.config);
    this.game.scene.start('GameScene');
  }
}

// Create global game instance
const game = new DungeonCrawlerGame();

// Export for external access
(window as any).dungeonCrawler = game;

// Update loading progress
function updateLoadingProgress(progress: number): void {
  const progressBar = document.getElementById('progress-bar');
  if (progressBar) {
    progressBar.style.width = `${progress}%`;
  }
}

// Simulate loading progress
let progress = 0;
const loadingInterval = setInterval(() => {
  progress += Math.random() * 20;
  if (progress >= 100) {
    progress = 100;
    clearInterval(loadingInterval);
  }
  updateLoadingProgress(progress);
}, 200);

export default game;
