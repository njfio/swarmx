# PhaserJS TypeScript Reference

## CRITICAL: Physics Body Type Casting

PhaserJS `sprite.body` is typed as `Body | StaticBody | null`. You MUST cast before using velocity/physics methods.

### Helper pattern (put in a utils file):
```typescript
import Phaser from 'phaser';

export function getArcadeBody(sprite: Phaser.GameObjects.Sprite): Phaser.Physics.Arcade.Body {
  return sprite.body as Phaser.Physics.Arcade.Body;
}
```

### Usage:
```typescript
// WRONG — will cause TypeScript errors:
this.player.body.setVelocityX(200);
this.player.body.setVelocityY(-400);
this.player.body.setVelocity(0, 0);

// CORRECT — cast first:
const body = this.player.body as Phaser.Physics.Arcade.Body;
body.setVelocityX(200);
body.setVelocityY(-400);
body.setVelocity(0, 0);

// OR use the helper:
getArcadeBody(this.player).setVelocityX(200);
```

## Scene Setup

```typescript
import Phaser from 'phaser';

export class GameScene extends Phaser.Scene {
  private player!: Phaser.GameObjects.Sprite;
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;

  constructor() {
    super({ key: 'GameScene' });
  }

  preload(): void {
    // Load assets — for procedural generation, create textures in create()
  }

  create(): void {
    // Enable physics on sprites
    this.player = this.physics.add.sprite(400, 300, 'player');

    // Get typed body
    const body = this.player.body as Phaser.Physics.Arcade.Body;
    body.setCollideWorldBounds(true);
    body.setGravityY(300);

    // Input
    this.cursors = this.input.keyboard!.createCursorKeys();
  }

  update(_time: number, _delta: number): void {
    const body = this.player.body as Phaser.Physics.Arcade.Body;

    if (this.cursors.left.isDown) {
      body.setVelocityX(-200);
    } else if (this.cursors.right.isDown) {
      body.setVelocityX(200);
    } else {
      body.setVelocityX(0);
    }

    if (this.cursors.up.isDown && body.onFloor()) {
      body.setVelocityY(-400);
    }
  }
}
```

## Procedural Texture Generation (No External Assets)

```typescript
// Create a colored rectangle texture
const graphics = this.make.graphics({ x: 0, y: 0 });
graphics.fillStyle(0xff0000);
graphics.fillRect(0, 0, 32, 32);
graphics.generateTexture('player', 32, 32);
graphics.destroy();

// Create a tilemap texture
const tileGraphics = this.make.graphics({ x: 0, y: 0 });
tileGraphics.fillStyle(0x666666);
tileGraphics.fillRect(0, 0, 16, 16);
tileGraphics.lineStyle(1, 0x888888);
tileGraphics.strokeRect(0, 0, 16, 16);
tileGraphics.generateTexture('wall', 16, 16);
tileGraphics.destroy();
```

## Tilemap from Array

```typescript
// Create tilemap from 2D array
const map = this.make.tilemap({
  data: dungeonGrid, // number[][]
  tileWidth: 16,
  tileHeight: 16,
});
const tileset = map.addTilesetImage('tiles')!; // non-null assertion
const layer = map.createLayer(0, tileset, 0, 0)!; // non-null assertion
layer.setCollisionByExclusion([-1, 0]); // 0 = empty, collide everything else
```

## Physics Group

```typescript
// Create a group of enemies
this.enemies = this.physics.add.group({
  classType: Phaser.GameObjects.Sprite,
  maxSize: 20,
  runChildUpdate: true,
});

// Add collision between player and enemies
this.physics.add.overlap(
  this.player,
  this.enemies,
  this.handlePlayerEnemyCollision as Phaser.Types.Physics.Arcade.ArcadePhysicsCallback,
  undefined,
  this
);
```

## Camera

```typescript
// Follow player with camera
this.cameras.main.startFollow(this.player, true, 0.1, 0.1);
this.cameras.main.setBounds(0, 0, mapWidth, mapHeight);
```

## Game Config

```typescript
const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  width: 800,
  height: 600,
  parent: 'game-container',
  pixelArt: true,
  physics: {
    default: 'arcade',
    arcade: {
      gravity: { y: 800 },
      debug: false,
    },
  },
  scene: [BootScene, MenuScene, GameScene, GameOverScene],
};

const game = new Phaser.Game(config);
```

## Common Null Safety Patterns

```typescript
// Keyboard — possibly null
this.input.keyboard!.createCursorKeys(); // use ! assertion
// OR
if (this.input.keyboard) {
  this.cursors = this.input.keyboard.createCursorKeys();
}

// Tileset — returns Tileset | null
const tileset = map.addTilesetImage('tiles');
if (!tileset) throw new Error('Failed to load tileset');

// Layer — returns TilemapLayer | null
const layer = map.createLayer(0, tileset);
if (!layer) throw new Error('Failed to create layer');

// Canvas context
const canvas = document.createElement('canvas');
const ctx = canvas.getContext('2d');
if (!ctx) throw new Error('Failed to get canvas context');
```

## tsconfig.json for PhaserJS Projects

```json
{
  "compilerOptions": {
    "target": "ES2020",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "outDir": "./dist",
    "sourceMap": true,
    "jsx": "react-jsx",
    "types": ["phaser"]
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules", "dist", "tests"]
}
```
Note: `skipLibCheck: true` avoids errors from Phaser's own type definitions.
`"types": ["phaser"]` ensures Phaser types are available globally.
