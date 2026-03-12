import Phaser from 'phaser';

/**
 * BootScene - Initial scene for loading assets
 */
export class BootScene extends Phaser.Scene {
  constructor() {
    super({ key: 'BootScene' });
  }

  preload() {
    // Display loading text
    const width = this.cameras.main.width;
    const height = this.cameras.main.height;
    
    const loadingText = this.add.text(width / 2, height / 2 - 50, 'Loading...', {
      fontSize: '32px',
      color: '#4ecca3'
    }).setOrigin(0.5);
    
    // Progress bar
    const progressBar = this.add.graphics();
    const progressBox = this.add.graphics();
    progressBox.fillStyle(0x222222, 0.8);
    progressBox.fillRect(width / 2 - 160, height / 2, 320, 30);
    
    // Loading progress events
    this.load.on('progress', (value) => {
      progressBar.clear();
      progressBar.fillStyle(0x4ecca3, 1);
      progressBar.fillRect(width / 2 - 155, height / 2 + 5, 310 * value, 20);
    });
    
    this.load.on('complete', () => {
      progressBar.destroy();
      progressBox.destroy();
      loadingText.destroy();
    });
    
    // Create placeholder graphics (since we don't have actual assets)
    this.createPlaceholderAssets();
  }

  create() {
    // Generate sprite textures
    this.generateTextures();
    
    // Move to menu
    this.scene.start('MenuScene');
  }

  createPlaceholderAssets() {
    // We'll generate textures programmatically
  }

  generateTextures() {
    // Player sprite (16x16 pixel art style)
    const playerGraphics = this.add.graphics();
    playerGraphics.fillStyle(0x9bbc0f);
    playerGraphics.fillRect(4, 0, 8, 4);  // Head
    playerGraphics.fillRect(2, 4, 12, 8); // Body
    playerGraphics.fillRect(0, 8, 4, 4);  // Left arm
    playerGraphics.fillRect(12, 8, 4, 4); // Right arm
    playerGraphics.fillRect(2, 12, 4, 4); // Left leg
    playerGraphics.fillRect(10, 12, 4, 4); // Right leg
    playerGraphics.generateTexture('player', 16, 16);
    playerGraphics.destroy();

    // Enemy - Scorpion
    const scorpionGraphics = this.add.graphics();
    scorpionGraphics.fillStyle(0x8bac0f);
    scorpionGraphics.fillRect(0, 4, 16, 8);  // Body
    scorpionGraphics.fillRect(0, 0, 4, 4);   // Left claw
    scorpionGraphics.fillRect(12, 0, 4, 4);  // Right claw
    scorpionGraphics.fillRect(14, 8, 2, 4);  // Tail
    scorpionGraphics.fillRect(14, 4, 2, 4);  // Tail curve
    scorpionGraphics.generateTexture('scorpion', 16, 16);
    scorpionGraphics.destroy();

    // Enemy - Crocodile
    const crocGraphics = this.add.graphics();
    crocGraphics.fillStyle(0x306230);
    crocGraphics.fillRect(0, 6, 24, 8);   // Body
    crocGraphics.fillRect(20, 4, 8, 4);   // Snout
    crocGraphics.fillRect(4, 14, 4, 4);   // Front leg
    crocGraphics.fillRect(16, 14, 4, 4);  // Back leg
    crocGraphics.fillStyle(0xffffff);
    crocGraphics.fillRect(24, 4, 2, 2);   // Eye
    crocGraphics.generateTexture('croc', 32, 18);
    crocGraphics.destroy();

    // Enemy - Ghost
    const ghostGraphics = this.add.graphics();
    ghostGraphics.fillStyle(0x9bbc0f, 0.8);
    ghostGraphics.fillRect(4, 0, 8, 4);   // Head
    ghostGraphics.fillRect(2, 4, 12, 10); // Body
    ghostGraphics.fillRect(2, 14, 4, 4);  // Left wisp
    ghostGraphics.fillRect(10, 14, 4, 4); // Right wisp
    ghostGraphics.fillStyle(0x0f380f);
    ghostGraphics.fillRect(5, 5, 2, 2);   // Left eye
    ghostGraphics.fillRect(9, 5, 2, 2);   // Right eye
    ghostGraphics.generateTexture('ghost', 16, 18);
    ghostGraphics.destroy();

    // Bubble
    const bubbleGraphics = this.add.graphics();
    bubbleGraphics.fillStyle(0x9bbc0f, 0.5);
    bubbleGraphics.fillCircle(8, 8, 8);
    bubbleGraphics.lineStyle(1, 0x9bbc0f, 1);
    bubbleGraphics.strokeCircle(8, 8, 8);
    bubbleGraphics.fillStyle(0xffffff, 0.3);
    bubbleGraphics.fillCircle(5, 5, 2);
    bubbleGraphics.generateTexture('bubble', 16, 16);
    bubbleGraphics.destroy();

    // Trapped enemy in bubble
    const trappedGraphics = this.add.graphics();
    trappedGraphics.fillStyle(0x9bbc0f, 0.5);
    trappedGraphics.fillCircle(12, 12, 12);
    trappedGraphics.lineStyle(2, 0x9bbc0f, 1);
    trappedGraphics.strokeCircle(12, 12, 12);
    trappedGraphics.fillStyle(0x8bac0f);
    trappedGraphics.fillRect(6, 6, 12, 12);
    trappedGraphics.generateTexture('trapped', 24, 24);
    trappedGraphics.destroy();

    // Platform
    const platformGraphics = this.add.graphics();
    platformGraphics.fillStyle(0x306230);
    platformGraphics.fillRect(0, 0, 64, 16);
    platformGraphics.fillStyle(0x0f380f);
    platformGraphics.fillRect(0, 12, 64, 4);
    platformGraphics.generateTexture('platform', 64, 16);
    platformGraphics.destroy();

    // Vine
    const vineGraphics = this.add.graphics();
    vineGraphics.fillStyle(0x306230);
    vineGraphics.fillRect(2, 0, 4, 48);
    // Leaves
    vineGraphics.fillStyle(0x9bbc0f);
    vineGraphics.fillRect(0, 8, 4, 4);
    vineGraphics.fillRect(4, 20, 4, 4);
    vineGraphics.fillRect(0, 32, 4, 4);
    vineGraphics.generateTexture('vine', 8, 48);
    vineGraphics.destroy();

    // Treasure (gold bar)
    const treasureGraphics = this.add.graphics();
    treasureGraphics.fillStyle(0xffd700);
    treasureGraphics.fillRect(2, 4, 12, 8);
    treasureGraphics.fillStyle(0xffec8b);
    treasureGraphics.fillRect(4, 5, 8, 3);
    treasureGraphics.generateTexture('treasure', 16, 16);
    treasureGraphics.destroy();

    // Diamond
    const diamondGraphics = this.add.graphics();
    diamondGraphics.fillStyle(0x00ffff);
    diamondGraphics.fillTriangle(8, 0, 0, 8, 16, 8);
    diamondGraphics.fillTriangle(8, 16, 0, 8, 16, 8);
    diamondGraphics.fillStyle(0xffffff, 0.5);
    diamondGraphics.fillTriangle(8, 2, 4, 6, 12, 6);
    diamondGraphics.generateTexture('diamond', 16, 16);
    diamondGraphics.destroy();

    // Food (apple)
    const foodGraphics = this.add.graphics();
    foodGraphics.fillStyle(0xff0000);
    foodGraphics.fillCircle(8, 10, 6);
    foodGraphics.fillStyle(0x306230);
    foodGraphics.fillRect(7, 2, 2, 4);
    foodGraphics.fillStyle(0x00ff00);
    foodGraphics.fillRect(9, 3, 4, 2);
    foodGraphics.generateTexture('food', 16, 16);
    foodGraphics.destroy();

    // Power-up (star)
    const powerupGraphics = this.add.graphics();
    powerupGraphics.fillStyle(0xffff00);
    powerupGraphics.fillCircle(8, 8, 6);
    powerupGraphics.fillStyle(0xffffff);
    powerupGraphics.fillCircle(8, 8, 3);
    powerupGraphics.generateTexture('powerup', 16, 16);
    powerupGraphics.destroy();

    // Hazard (spikes)
    const spikeGraphics = this.add.graphics();
    spikeGraphics.fillStyle(0x8bac0f);
    spikeGraphics.fillTriangle(0, 16, 4, 0, 8, 16);
    spikeGraphics.fillTriangle(8, 16, 12, 0, 16, 16);
    spikeGraphics.generateTexture('spikes', 16, 16);
    spikeGraphics.destroy();

    // Wall
    const wallGraphics = this.add.graphics();
    wallGraphics.fillStyle(0x306230);
    wallGraphics.fillRect(0, 0, 16, 600);
    wallGraphics.fillStyle(0x0f380f);
    for (let i = 0; i < 600; i += 32) {
      wallGraphics.fillRect(0, i, 16, 2);
    }
    wallGraphics.generateTexture('wall', 16, 600);
    wallGraphics.destroy();
  }
}

export default BootScene;