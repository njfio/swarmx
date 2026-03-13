import { TILE_SIZE, COLORS } from './Constants.js';

export default class SpriteGenerator {
    static generateAll(scene) {
        this.generateFloor(scene);
        this.generateWall(scene);
        this.generatePlayer(scene);
        this.generateRat(scene);
        this.generateSkeleton(scene);
        this.generateDemon(scene);
        this.generateHealthPotion(scene);
        this.generateStairs(scene);
    }

    static generateFloor(scene) {
        const graphics = scene.make.graphics({ x: 0, y: 0, add: false });
        
        for (let x = 0; x < TILE_SIZE; x += 4) {
            for (let y = 0; y < TILE_SIZE; y += 4) {
                const shade = Math.random() > 0.5 ? COLORS.FLOOR : COLORS.FLOOR_LIGHT;
                graphics.fillStyle(shade);
                graphics.fillRect(x, y, 4, 4);
            }
        }
        
        graphics.generateTexture('floor', TILE_SIZE, TILE_SIZE);
        graphics.destroy();
    }

    static generateWall(scene) {
        const graphics = scene.make.graphics({ x: 0, y: 0, add: false });
        
        graphics.fillStyle(COLORS.WALL);
        graphics.fillRect(0, 0, TILE_SIZE, TILE_SIZE);
        
        graphics.fillStyle(COLORS.WALL_DARK);
        for (let i = 0; i < 5; i++) {
            const x = Math.random() * (TILE_SIZE - 4);
            const y = Math.random() * (TILE_SIZE - 4);
            graphics.fillRect(x, y, 4, 4);
        }
        
        graphics.generateTexture('wall', TILE_SIZE, TILE_SIZE);
        graphics.destroy();
    }

    static generatePlayer(scene) {
        const graphics = scene.make.graphics({ x: 0, y: 0, add: false });
        const center = TILE_SIZE / 2;
        
        // Body
        graphics.fillStyle(COLORS.PLAYER);
        graphics.fillCircle(center, center + 2, 8);
        
        // Head
        graphics.fillCircle(center, center - 6, 6);
        
        // Eyes
        graphics.fillStyle(0x000000);
        graphics.fillCircle(center - 2, center - 7, 2);
        graphics.fillCircle(center + 2, center - 7, 2);
        
        graphics.generateTexture('player', TILE_SIZE, TILE_SIZE);
        graphics.destroy();
    }

    static generateRat(scene) {
        const graphics = scene.make.graphics({ x: 0, y: 0, add: false });
        const center = TILE_SIZE / 2;
        
        // Body
        graphics.fillStyle(COLORS.ENEMY_RAT);
        graphics.fillEllipse(center, center + 2, 16, 10);
        
        // Head
        graphics.fillCircle(center - 6, center - 2, 5);
        
        // Ears
        graphics.fillCircle(center - 9, center - 6, 3);
        graphics.fillCircle(center - 3, center - 6, 3);
        
        // Tail
        graphics.lineStyle(2, COLORS.ENEMY_RAT);
        graphics.lineBetween(center + 8, center + 2, center + 14, center - 4);
        
        // Eyes
        graphics.fillStyle(0xff0000);
        graphics.fillCircle(center - 8, center - 2, 1);
        
        graphics.generateTexture('rat', TILE_SIZE, TILE_SIZE);
        graphics.destroy();
    }

    static generateSkeleton(scene) {
        const graphics = scene.make.graphics({ x: 0, y: 0, add: false });
        const center = TILE_SIZE / 2;
        
        // Skull
        graphics.fillStyle(COLORS.ENEMY_SKELETON);
        graphics.fillCircle(center, center - 6, 7);
        
        // Eye sockets
        graphics.fillStyle(0x000000);
        graphics.fillCircle(center - 3, center - 7, 2);
        graphics.fillCircle(center + 3, center - 7, 2);
        
        // Spine
        graphics.fillStyle(COLORS.ENEMY_SKELETON);
        for (let i = 0; i < 4; i++) {
            graphics.fillRect(center - 2, center + i * 4, 4, 3);
        }
        
        // Ribs
        graphics.fillRect(center - 8, center, 16, 2);
        graphics.fillRect(center - 6, center + 4, 12, 2);
        
        graphics.generateTexture('skeleton', TILE_SIZE, TILE_SIZE);
        graphics.destroy();
    }

    static generateDemon(scene) {
        const graphics = scene.make.graphics({ x: 0, y: 0, add: false });
        const center = TILE_SIZE / 2;
        
        // Body
        graphics.fillStyle(COLORS.ENEMY_DEMON);
        graphics.fillCircle(center, center + 2, 10);
        
        // Head
        graphics.fillCircle(center, center - 8, 8);
        
        // Horns
        graphics.fillTriangle(center - 6, center - 12, center - 8, center - 20, center - 2, center - 14);
        graphics.fillTriangle(center + 6, center - 12, center + 8, center - 20, center + 2, center - 14);
        
        // Eyes
        graphics.fillStyle(0xffff00);
        graphics.fillCircle(center - 3, center - 9, 2);
        graphics.fillCircle(center + 3, center - 9, 2);
        
        graphics.generateTexture('demon', TILE_SIZE, TILE_SIZE);
        graphics.destroy();
    }

    static generateHealthPotion(scene) {
        const graphics = scene.make.graphics({ x: 0, y: 0, add: false });
        const center = TILE_SIZE / 2;
        
        // Bottle
        graphics.fillStyle(0x4444ff);
        graphics.fillRect(center - 4, center - 2, 8, 12);
        
        // Liquid
        graphics.fillStyle(COLORS.HEALTH_POTION);
        graphics.fillRect(center - 3, center, 6, 8);
        
        // Cork
        graphics.fillStyle(0x8b4513);
        graphics.fillRect(center - 3, center - 5, 6, 4);
        
        graphics.generateTexture('health_potion', TILE_SIZE, TILE_SIZE);
        graphics.destroy();
    }

    static generateStairs(scene) {
        const graphics = scene.make.graphics({ x: 0, y: 0, add: false });
        
        graphics.fillStyle(COLORS.STAIRS);
        for (let i = 0; i < 4; i++) {
            graphics.fillRect(i * 8, TILE_SIZE - (i + 1) * 8, TILE_SIZE - i * 8, 8);
        }
        
        graphics.generateTexture('stairs', TILE_SIZE, TILE_SIZE);
        graphics.destroy();
    }
}
