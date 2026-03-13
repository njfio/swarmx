/**
 * StateEncoder - Converts game state to neural network input
 * 
 * Encodes the game state into a normalized array suitable for the Q-network.
 * Handles feature extraction and normalization.
 */

export interface GameState {
  playerX: number;
  playerY: number;
  playerVelX: number;
  playerVelY: number;
  playerHealth: number;
  playerMaxHealth: number;
  isGrounded: boolean;
  isWallSliding: boolean;
  isAttacking: boolean;
  facingDirection: -1 | 1;
  nearestEnemyX: number;
  nearestEnemyY: number;
  nearestEnemyHealth: number;
  nearestItemX: number;
  nearestItemY: number;
  roomCleared: boolean;
  currentCombo: number;
  shurikenCooldown: number;
  dodgeCooldown: number;
}

export interface StateConfig {
  sensorRays: number;
  sensorRange: number;
  healthLevels: number;
}

export class StateEncoder {
  private config: StateConfig;

  constructor(config: StateConfig) {
    this.config = config;
  }

  encode(state: GameState): number[] {
    const encoded: number[] = [];

    // Player position (normalized to 0-1 range assuming 800x600 world)
    encoded.push(state.playerX / 800);
    encoded.push(state.playerY / 600);

    // Player velocity (normalized)
    encoded.push(this.normalizeVelocity(state.playerVelX, 400));
    encoded.push(this.normalizeVelocity(state.playerVelY, 600));

    // Health (0-1)
    encoded.push(state.playerHealth / state.playerMaxHealth);

    // Discrete health level
    encoded.push(this.discretizeHealth(state.playerHealth, state.playerMaxHealth));

    // Boolean states
    encoded.push(state.isGrounded ? 1 : 0);
    encoded.push(state.isWallSliding ? 1 : 0);
    encoded.push(state.isAttacking ? 1 : 0);

    // Facing direction
    encoded.push(state.facingDirection === 1 ? 1 : 0);

    // Enemy relative position (normalized)
    const enemyRelX = (state.nearestEnemyX - state.playerX) / 400;
    const enemyRelY = (state.nearestEnemyY - state.playerY) / 300;
    encoded.push(this.clamp(enemyRelX, -1, 1));
    encoded.push(this.clamp(enemyRelY, -1, 1));

    // Enemy health
    encoded.push(state.nearestEnemyHealth);

    // Enemy distance (normalized)
    const enemyDist = Math.sqrt(
      Math.pow(state.nearestEnemyX - state.playerX, 2) +
      Math.pow(state.nearestEnemyY - state.playerY, 2)
    );
    encoded.push(Math.min(enemyDist / this.config.sensorRange, 1));

    // Item relative position
    const itemRelX = (state.nearestItemX - state.playerX) / 400;
    const itemRelY = (state.nearestItemY - state.playerY) / 300;
    encoded.push(this.clamp(itemRelX, -1, 1));
    encoded.push(this.clamp(itemRelY, -1, 1));

    // Item distance
    const itemDist = Math.sqrt(
      Math.pow(state.nearestItemX - state.playerX, 2) +
      Math.pow(state.nearestItemY - state.playerY, 2)
    );
    encoded.push(Math.min(itemDist / this.config.sensorRange, 1));

    // Room cleared
    encoded.push(state.roomCleared ? 1 : 0);

    // Combo count (normalized)
    encoded.push(Math.min(state.currentCombo / 10, 1));

    // Cooldowns (0 = ready, 1 = on cooldown)
    encoded.push(state.shurikenCooldown > 0 ? 1 : 0);
    encoded.push(state.dodgeCooldown > 0 ? 1 : 0);

    return encoded;
  }

  getStateSize(): number {
    // Based on the encode method above
    return 20;
  }

  private normalizeVelocity(velocity: number, maxVelocity: number): number {
    return this.clamp(velocity / maxVelocity, -1, 1);
  }

  private discretizeHealth(health: number, maxHealth: number): number {
    const ratio = health / maxHealth;
    const level = Math.floor(ratio * this.config.healthLevels);
    return level / this.config.healthLevels;
  }

  private clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
  }
}

export default StateEncoder;
