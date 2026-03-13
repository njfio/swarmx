export const TILE_SIZE = 32;
export const MAP_WIDTH = 50;
export const MAP_HEIGHT = 50;

export const COLORS = {
    FLOOR: 0x2d2d2d,
    FLOOR_LIGHT: 0x3d3d3d,
    WALL: 0x555555,
    WALL_DARK: 0x333333,
    PLAYER: 0x00ff00,
    ENEMY_RAT: 0x8b4513,
    ENEMY_SKELETON: 0xcccccc,
    ENEMY_DEMON: 0xff0000,
    HEALTH_POTION: 0xff69b4,
    STAIRS: 0x00ffff
};

export const ENEMY_TYPES = {
    RAT: {
        name: 'Rat',
        health: 20,
        damage: 5,
        speed: 1,
        color: COLORS.ENEMY_RAT,
        xp: 10
    },
    SKELETON: {
        name: 'Skeleton',
        health: 40,
        damage: 10,
        speed: 0.8,
        color: COLORS.ENEMY_SKELETON,
        xp: 25
    },
    DEMON: {
        name: 'Demon',
        health: 80,
        damage: 20,
        speed: 0.6,
        color: COLORS.ENEMY_DEMON,
        xp: 50
    }
};

export const PLAYER = {
    health: 100,
    damage: 15,
    speed: 100
};

export const AI_CONFIG = {
    learningRate: 0.1,
    discountFactor: 0.95,
    epsilonStart: 1.0,
    epsilonEnd: 0.01,
    epsilonDecay: 0.995,
    stateSize: 12,
    actionSize: 5
};
