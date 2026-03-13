export default class CombatSystem {
    /**
     * Execute an attack from attacker to defender
     * @param {Object} attacker - The attacking entity (player or enemy)
     * @param {Object} defender - The defending entity
     * @returns {Object} Combat result
     */
    static executeAttack(attacker, defender) {
        const result = {
            damageDealt: 0,
            killed: false,
            xpGained: 0
        };
        
        // Calculate damage with some randomness (±20%)
        const baseDamage = attacker.damage;
        const variance = 0.2;
        const randomMultiplier = 1 + (Math.random() * 2 - 1) * variance;
        const damage = Math.floor(baseDamage * randomMultiplier);
        
        result.damageDealt = damage;
        
        // Apply damage to defender
        defender.health -= damage;
        
        if (defender.health <= 0) {
            defender.health = 0;
            result.killed = true;
            
            // If defender has XP value (enemy), return it
            if (defender.xp) {
                result.xpGained = defender.xp;
            }
        }
        
        return result;
    }
    
    /**
     * Check if two entities are adjacent (for melee combat)
     * @param {Object} entity1 - First entity with x, y properties
     * @param {Object} entity2 - Second entity with x, y properties
     * @returns {boolean} True if entities are adjacent
     */
    static areAdjacent(entity1, entity2) {
        const dx = Math.abs(entity1.x - entity2.x);
        const dy = Math.abs(entity1.y - entity2.y);
        
        // Adjacent includes diagonal (8-directional)
        return dx <= 1 && dy <= 1 && !(dx === 0 && dy === 0);
    }
    
    /**
     * Calculate distance between two entities
     * @param {Object} entity1 - First entity with x, y properties
     * @param {Object} entity2 - Second entity with x, y properties
     * @returns {number} Euclidean distance
     */
    static getDistance(entity1, entity2) {
        const dx = entity2.x - entity1.x;
        const dy = entity2.y - entity1.y;
        return Math.sqrt(dx * dx + dy * dy);
    }
    
    /**
     * Calculate Manhattan distance between two entities
     * @param {Object} entity1 - First entity with x, y properties
     * @param {Object} entity2 - Second entity with x, y properties
     * @returns {number} Manhattan distance
     */
    static getManhattanDistance(entity1, entity2) {
        const dx = Math.abs(entity2.x - entity1.x);
        const dy = Math.abs(entity2.y - entity1.y);
        return dx + dy;
    }
    
    /**
     * Get direction vector from one entity to another
     * @param {Object} from - Source entity with x, y properties
     * @param {Object} to - Target entity with x, y properties
     * @returns {Object} Direction with dx, dy properties
     */
    static getDirection(from, to) {
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        
        // Normalize to -1, 0, or 1
        const normalizedDx = dx === 0 ? 0 : (dx > 0 ? 1 : -1);
        const normalizedDy = dy === 0 ? 0 : (dy > 0 ? 1 : -1);
        
        return { dx: normalizedDx, dy: normalizedDy };
    }
    
    /**
     * Check if position is within attack range
     * @param {Object} attacker - Attacking entity with x, y properties
     * @param {Object} target - Target entity with x, y properties
     * @param {number} range - Attack range (default 1 for melee)
     * @returns {boolean} True if target is in range
     */
    static isInAttackRange(attacker, target, range = 1) {
        return this.getManhattanDistance(attacker, target) <= range;
    }
}
