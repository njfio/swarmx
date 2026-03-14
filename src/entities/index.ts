/**
 * Ninja Dungeon RL - Entities Module
 * 
 * Main exports for player, enemies, items, and physics.
 */

export {
  createPlayer,
  updatePlayer,
  applyDamage,
  useItem,
  canPerformAction
} from './player';

export {
  createEnemy,
  updateEnemy,
  applyDamageToEnemy,
  getEnemyBehavior,
  canEnemyAttack
} from './enemy';

export {
  // items exports would go here
} from './items';

export {
  // physics exports would go here
} from './physics';
