// Error types for game systems

export class GameError extends Error {
  public readonly timestamp: number;
  public readonly context?: Record<string, unknown>;

  constructor(message: string, context?: Record<string, unknown>) {
    super(message);
    this.name = 'GameError';
    this.timestamp = Date.now();
    this.context = context;
  }
}

export class DungeonGenerationError extends GameError {
  public readonly seed: number;
  public readonly attempt: number;

  constructor(message: string, seed: number, attempt: number) {
    super(message, { seed, attempt });
    this.name = 'DungeonGenerationError';
    this.seed = seed;
    this.attempt = attempt;
  }
}

export class AIModelError extends GameError {
  public readonly episode?: number;
  public readonly modelState?: string;

  constructor(message: string, episode?: number, modelState?: string) {
    super(message, { episode, modelState });
    this.name = 'AIModelError';
    this.episode = episode;
    this.modelState = modelState;
  }
}

export class CombatError extends GameError {
  public readonly attackerId: string;
  public readonly targetId?: string;

  constructor(message: string, attackerId: string, targetId?: string) {
    super(message, { attackerId, targetId });
    this.name = 'CombatError';
    this.attackerId = attackerId;
    this.targetId = targetId;
  }
}

export class EntityError extends GameError {
  public readonly entityId: string;
  public readonly entityType: string;

  constructor(message: string, entityId: string, entityType: string) {
    super(message, { entityId, entityType });
    this.name = 'EntityError';
    this.entityId = entityId;
    this.entityType = entityType;
  }
}

export class InventoryError extends GameError {
  public readonly playerId: string;
  public readonly itemId?: string;

  constructor(message: string, playerId: string, itemId?: string) {
    super(message, { playerId, itemId });
    this.name = 'InventoryError';
    this.playerId = playerId;
    this.itemId = itemId;
  }
}

export class PathfindingError extends GameError {
  public readonly startX: number;
  public readonly startY: number;
  public readonly endX: number;
  public readonly endY: number;

  constructor(
    message: string,
    startX: number,
    startY: number,
    endX: number,
    endY: number
  ) {
    super(message, { startX, startY, endX, endY });
    this.name = 'PathfindingError';
    this.startX = startX;
    this.startY = startY;
    this.endX = endX;
    this.endY = endY;
  }
}

export class AssetLoadError extends GameError {
  public readonly assetKey: string;
  public readonly assetPath: string;

  constructor(message: string, assetKey: string, assetPath: string) {
    super(message, { assetKey, assetPath });
    this.name = 'AssetLoadError';
    this.assetKey = assetKey;
    this.assetPath = assetPath;
  }
}

export class ConfigurationError extends GameError {
  public readonly configKey: string;
  public readonly expectedType: string;
  public readonly actualValue: unknown;

  constructor(
    message: string,
    configKey: string,
    expectedType: string,
    actualValue: unknown
  ) {
    super(message, { configKey, expectedType, actualValue });
    this.name = 'ConfigurationError';
    this.configKey = configKey;
    this.expectedType = expectedType;
    this.actualValue = actualValue;
  }
}

// Error handler utility
export function handleGameError(error: unknown): void {
  if (error instanceof GameError) {
    console.error(`[${error.name}] ${error.message}`, {
      timestamp: new Date(error.timestamp).toISOString(),
      context: error.context,
    });
  } else if (error instanceof Error) {
    console.error(`[Unhandled Error] ${error.message}`, error.stack);
  } else {
    console.error('[Unknown Error]', error);
  }
}

// Error boundary for async operations
export async function withErrorHandling<T>(
  operation: () => Promise<T>,
  errorContext?: string
): Promise<T | null> {
  try {
    return await operation();
  } catch (error) {
    console.error(`Error in ${errorContext || 'operation'}:`, error);
    handleGameError(error);
    return null;
  }
}
