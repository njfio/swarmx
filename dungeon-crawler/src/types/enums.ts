// Core enumerations

export enum EntityType {
  Player = 'player',
  Enemy = 'enemy',
  Item = 'item',
  Projectile = 'projectile',
}

export enum EnemyBehaviorType {
  Patrol = 'patrol',
  Chase = 'chase',
  Attack = 'attack',
  Boss = 'boss',
  Ranged = 'ranged',
}

export enum EnemyState {
  Idle = 'idle',
  Patrolling = 'patrolling',
  Chasing = 'chasing',
  Attacking = 'attacking',
  Stunned = 'stunned',
  Dead = 'dead',
  Fleeing = 'fleeing',
}

export enum EnemyType {
  Slime = 'slime',
  Skeleton = 'skeleton',
  Demon = 'demon',
  Boss = 'boss',
}

export enum RoomType {
  Start = 'start',
  Normal = 'normal',
  Treasure = 'treasure',
  Boss = 'boss',
  Shop = 'shop',
  Secret = 'secret',
}

export enum ItemType {
  HealthPotion = 'healthPotion',
  ShurikenPack = 'shurikenPack',
  PowerUp = 'powerUp',
  SpeedBoost = 'speedBoost',
  Shield = 'shield',
  Key = 'key',
}

export enum GameAction {
  MoveUp = 'moveUp',
  MoveDown = 'moveDown',
  MoveLeft = 'moveLeft',
  MoveRight = 'moveRight',
  MeleeAttack = 'meleeAttack',
  RangedAttack = 'rangedAttack',
  UseItem = 'useItem',
  Wait = 'wait',
  MoveUpLeft = 'moveUpLeft',
  MoveUpRight = 'moveUpRight',
  MoveDownLeft = 'moveDownLeft',
  MoveDownRight = 'moveDownRight',
}

export enum Direction {
  North = 'north',
  South = 'south',
  East = 'east',
  West = 'west',
  NorthEast = 'northEast',
  NorthWest = 'northWest',
  SouthEast = 'southEast',
  SouthWest = 'southWest',
}

export enum TileType {
  Floor = 0,
  Wall = 1,
  Door = 2,
  Stairs = 3,
  Chest = 4,
  Spawn = 5,
}

export enum ParticleEffect {
  Hit = 'hit',
  Slash = 'slash',
  Shuriken = 'shuriken',
  Heal = 'heal',
  PowerUp = 'powerUp',
  Death = 'death',
  Explosion = 'explosion',
}

export enum SoundEffect {
  PlayerAttack = 'player_attack',
  EnemyHit = 'enemy_hit',
  PlayerHurt = 'player_hurt',
  ItemPickup = 'item_pickup',
  DoorOpen = 'door_open',
  EnemyDeath = 'enemy_death',
  ShurikenThrow = 'shuriken_throw',
  BossRoar = 'boss_roar',
  LevelUp = 'level_up',
  GameOver = 'game_over',
  Victory = 'victory',
}

export enum GameScene {
  Boot = 'BootScene',
  Menu = 'MenuScene',
  Game = 'GameScene',
  UI = 'UIScene',
  Training = 'TrainingScene',
  Pause = 'PauseScene',
  GameOver = 'GameOverScene',
  Victory = 'VictoryScene',
}
