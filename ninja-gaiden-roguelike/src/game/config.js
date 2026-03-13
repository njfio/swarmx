export const GameConfig = {
  // Canvas settings
  width: 800,
  height: 600,
  backgroundColor: '#0f0f23',
  
  // Physics settings
  physics: {
    gravity: 800,
    debug: false
  },
  
  // Player settings
  player: {
    speed: 200,
    jumpForce: -400,
    doubleJumpForce: -350,
    maxHP: 100,
    maxEnergy: 100,
    attackDamage: 25,
    attackRange: 50,
    invulnerabilityDuration: 1000
  },
  
  // Enemy settings
  enemies: {
    spawnChance: 0.3,
    maxPerLevel: 10,
    types: ['melee', 'ranged', 'flying']
  },
  
  // Level generation
  level: {
    minWidth: 2000,
    maxWidth: 5000,
    platformDensity: 0.4,
    themeCount: 5,
    bossInterval: 5
  },
  
  // AI settings
  ai: {
    stateSize: 20,
    actionSize: 5,
    learningRate: 0.001,
    gamma: 0.95,
    epsilon: 1.0,
    epsilonDecay: 0.995,
    epsilonMin: 0.01,
    batchSize: 32,
    memorySize: 10000,
    targetUpdateFreq: 100,
    frameSkip: 4
  },
  
  // Game modes
  modes: {
    MANUAL: 'manual',
    AI_PLAY: 'ai_play',
    AI_TRAIN: 'ai_train'
  },
  
  // Actions (AI output)
  actions: {
    NONE: 0,
    MOVE_LEFT: 1,
    MOVE_RIGHT: 2,
    JUMP: 3,
    ATTACK: 4,
    USE_ABILITY: 5
  },
  
  // Level themes
  themes: [
    { name: 'Castle', color: '#4a4a6a', platformColor: '#6a6a8a' },
    { name: 'Forest', color: '#2a4a2a', platformColor: '#3a6a3a' },
    { name: 'Cave', color: '#3a3a3a', platformColor: '#5a5a5a' },
    { name: 'Mountain', color: '#5a4a3a', platformColor: '#7a6a5a' },
    { name: 'Demon Realm', color: '#4a1a1a', platformColor: '#6a2a2a' }
  ],
  
  // Item types
  items: {
    healthPotion: { healAmount: 30, color: '#ff6b6b' },
    energyPotion: { energyAmount: 25, color: '#4ecdc4' },
    powerUp: { damageBoost: 1.5, duration: 10000, color: '#ffe66d' },
    scoreGem: { points: 100, color: '#95e1d3' }
  },
  
  // Rewards (for AI training)
  rewards: {
    killEnemy: 10,
    collectItem: 5,
    reachExit: 100,
    damageTaken: -5,
    death: -100,
    timeStep: -0.1,
    bossKill: 50,
    levelComplete: 50
  }
};
