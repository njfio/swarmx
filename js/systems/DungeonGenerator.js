import { MAP_WIDTH, MAP_HEIGHT, TILE_SIZE } from '../utils/Constants.js';

class Room {
    constructor(x, y, width, height) {
        this.x = x;
        this.y = y;
        this.width = width;
        this.height = height;
        this.centerX = Math.floor(x + width / 2);
        this.centerY = Math.floor(y + height / 2);
    }

    intersects(other) {
        return (
            this.x <= other.x + other.width &&
            this.x + this.width >= other.x &&
            this.y <= other.y + other.height &&
            this.y + this.height >= other.y
        );
    }
}

export default class DungeonGenerator {
    constructor() {
        this.rooms = [];
        this.tiles = [];
    }

    generate(level = 1) {
        this.rooms = [];
        this.tiles = Array(MAP_HEIGHT).fill(null).map(() => Array(MAP_WIDTH).fill(1));
        
        // BSP Dungeon Generation
        this.generateBSP(1, 1, MAP_WIDTH - 2, MAP_HEIGHT - 2, 4 + Math.min(level, 3));
        
        // Connect rooms
        this.connectRooms();
        
        return {
            tiles: this.tiles,
            rooms: this.rooms,
            playerSpawn: this.rooms[0] ? { x: this.rooms[0].centerX, y: this.rooms[0].centerY } : { x: 2, y: 2 },
            stairsPosition: this.rooms.length > 1 ? 
                { x: this.rooms[this.rooms.length - 1].centerX, y: this.rooms[this.rooms.length - 1].centerY } : 
                null
        };
    }

    generateBSP(x, y, width, height, depth) {
        if (depth <= 0 || width < 10 || height < 10) {
            this.createRoom(x, y, width, height);
            return;
        }

        const splitHorizontal = Math.random() > 0.5;
        
        if (splitHorizontal && height >= 12) {
            const split = Math.floor(Math.random() * (height - 8)) + y + 4;
            this.generateBSP(x, y, width, split - y, depth - 1);
            this.generateBSP(x, split, width, y + height - split, depth - 1);
        } else if (width >= 12) {
            const split = Math.floor(Math.random() * (width - 8)) + x + 4;
            this.generateBSP(x, y, split - x, height, depth - 1);
            this.generateBSP(split, y, x + width - split, height, depth - 1);
        } else {
            this.createRoom(x, y, width, height);
        }
    }

    createRoom(x, y, width, height) {
        const roomWidth = Math.floor(Math.random() * Math.min(8, width - 4)) + 4;
        const roomHeight = Math.floor(Math.random() * Math.min(8, height - 4)) + 4;
        const roomX = Math.floor(Math.random() * (width - roomWidth)) + x;
        const roomY = Math.floor(Math.random() * (height - roomHeight)) + y;

        const room = new Room(roomX, roomY, roomWidth, roomHeight);
        
        // Check for overlaps
        for (const existing of this.rooms) {
            if (room.intersects(existing)) {
                return;
            }
        }

        this.rooms.push(room);

        // Carve room
        for (let ry = roomY; ry < roomY + roomHeight; ry++) {
            for (let rx = roomX; rx < roomX + roomWidth; rx++) {
                if (ry >= 0 && ry < MAP_HEIGHT && rx >= 0 && rx < MAP_WIDTH) {
                    this.tiles[ry][rx] = 0;
                }
            }
        }
    }

    connectRooms() {
        for (let i = 0; i < this.rooms.length - 1; i++) {
            const roomA = this.rooms[i];
            const roomB = this.rooms[i + 1];
            this.createCorridor(roomA.centerX, roomA.centerY, roomB.centerX, roomB.centerY);
        }
    }

    createCorridor(x1, y1, x2, y2) {
        let x = x1;
        let y = y1;

        while (x !== x2) {
            if (x >= 0 && x < MAP_WIDTH && y >= 0 && y < MAP_HEIGHT) {
                this.tiles[y][x] = 0;
            }
            x += x < x2 ? 1 : -1;
        }

        while (y !== y2) {
            if (x >= 0 && x < MAP_WIDTH && y >= 0 && y < MAP_HEIGHT) {
                this.tiles[y][x] = 0;
            }
            y += y < y2 ? 1 : -1;
        }
    }

    getEnemyPositions(count) {
        const positions = [];
        const shuffledRooms = [...this.rooms].sort(() => Math.random() - 0.5);
        
        for (let i = 1; i < shuffledRooms.length && positions.length < count; i++) {
            const room = shuffledRooms[i];
            const enemiesInRoom = Math.min(Math.floor(Math.random() * 3) + 1, count - positions.length);
            
            for (let j = 0; j < enemiesInRoom; j++) {
                positions.push({
                    x: room.x + Math.floor(Math.random() * (room.width - 2)) + 1,
                    y: room.y + Math.floor(Math.random() * (room.height - 2)) + 1
                });
            }
        }
        
        return positions;
    }

    getItemPositions(count) {
        const positions = [];
        
        for (let i = 0; i < this.rooms.length && positions.length < count; i++) {
            if (Math.random() > 0.5) {
                const room = this.rooms[i];
                positions.push({
                    x: room.x + Math.floor(Math.random() * (room.width - 2)) + 1,
                    y: room.y + Math.floor(Math.random() * (room.height - 2)) + 1
                });
            }
        }
        
        return positions;
    }
}
