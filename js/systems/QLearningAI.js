import { AI_CONFIG } from '../utils/Constants.js';

export default class QLearningAI {
    constructor() {
        this.qTable = {};
        this.epsilon = AI_CONFIG.epsilonStart;
        this.learningRate = AI_CONFIG.learningRate;
        this.discountFactor = AI_CONFIG.discountFactor;
        this.episodes = 0;
        this.totalReward = 0;
        this.recentRewards = [];
        this.enabled = true;
        this.maxQTableSize = 10000; // Limit Q-table size for localStorage
        
        // Load saved Q-table
        this.load();
    }

    getStateKey(state) {
        // Discretize state for Q-table
        const discretized = {
            playerHealth: Math.floor(state.playerHealth / 20),
            nearestEnemyDist: Math.min(Math.floor(state.nearestEnemyDist / 3), 5),
            nearestEnemyAngle: Math.floor(state.nearestEnemyAngle / (Math.PI / 2)),
            nearestItemDist: Math.min(Math.floor(state.nearestItemDist / 3), 5),
            nearestItemAngle: Math.floor(state.nearestItemAngle / (Math.PI / 2)),
            stairsDist: Math.min(Math.floor(state.stairsDist / 5), 4),
            enemiesNearby: Math.min(state.enemiesNearby, 3),
            inCombat: state.inCombat ? 1 : 0
        };
        
        return `${discretized.playerHealth}-${discretized.nearestEnemyDist}-${discretized.nearestEnemyAngle}-${discretized.nearestItemDist}-${discretized.nearestItemAngle}-${discretized.stairsDist}-${discretized.enemiesNearby}-${discretized.inCombat}`;
    }

    getAction(state) {
        const stateKey = this.getStateKey(state);
        
        // Initialize Q-values for state if not exists
        if (!this.qTable[stateKey]) {
            this.qTable[stateKey] = Array(AI_CONFIG.actionSize).fill(0);
        }

        // Epsilon-greedy action selection
        if (Math.random() < this.epsilon && this.enabled) {
            return Math.floor(Math.random() * AI_CONFIG.actionSize);
        }

        // Get best action
        const qValues = this.qTable[stateKey];
        let maxQ = Math.max(...qValues);
        let bestActions = qValues.reduce((acc, q, i) => {
            if (q === maxQ) acc.push(i);
            return acc;
        }, []);

        return bestActions[Math.floor(Math.random() * bestActions.length)];
    }

    learn(prevState, action, reward, nextState, done) {
        if (!this.enabled) return;

        const prevKey = this.getStateKey(prevState);
        const nextKey = this.getStateKey(nextState);

        // Initialize Q-values if not exists
        if (!this.qTable[prevKey]) {
            this.qTable[prevKey] = Array(AI_CONFIG.actionSize).fill(0);
        }
        if (!this.qTable[nextKey]) {
            this.qTable[nextKey] = Array(AI_CONFIG.actionSize).fill(0);
        }

        // Q-Learning update formula: Q(s,a) = Q(s,a) + α * [r + γ * max(Q(s',a')) - Q(s,a)]
        const currentQ = this.qTable[prevKey][action];
        const maxNextQ = Math.max(...this.qTable[nextKey]);
        
        const newQ = currentQ + this.learningRate * (
            reward + (done ? 0 : this.discountFactor * maxNextQ) - currentQ
        );

        this.qTable[prevKey][action] = newQ;
        this.totalReward += reward;
        
        // Prune Q-table if it gets too large
        this.pruneQTable();
    }

    pruneQTable() {
        const keys = Object.keys(this.qTable);
        if (keys.length > this.maxQTableSize) {
            // Remove states with lowest absolute Q-values (least important)
            const sortedKeys = keys.sort((a, b) => {
                const sumA = this.qTable[a].reduce((sum, q) => sum + Math.abs(q), 0);
                const sumB = this.qTable[b].reduce((sum, q) => sum + Math.abs(q), 0);
                return sumA - sumB;
            });
            
            // Remove bottom 20%
            const removeCount = Math.floor(this.maxQTableSize * 0.2);
            for (let i = 0; i < removeCount; i++) {
                delete this.qTable[sortedKeys[i]];
            }
        }
    }

    endEpisode() {
        this.episodes++;
        this.recentRewards.push(this.totalReward);
        
        if (this.recentRewards.length > 100) {
            this.recentRewards.shift();
        }

        // Decay epsilon (reduce exploration over time)
        this.epsilon = Math.max(
            AI_CONFIG.epsilonEnd,
            this.epsilon * AI_CONFIG.epsilonDecay
        );

        this.totalReward = 0;
        this.save();
    }

    getAverageReward() {
        if (this.recentRewards.length === 0) return 0;
        return this.recentRewards.reduce((a, b) => a + b, 0) / this.recentRewards.length;
    }

    save() {
        try {
            const data = {
                qTable: this.qTable,
                epsilon: this.epsilon,
                episodes: this.episodes,
                recentRewards: this.recentRewards
            };
            localStorage.setItem('roguelike_ai', JSON.stringify(data));
        } catch (e) {
            console.warn('Failed to save AI state to localStorage:', e);
            // If localStorage is full, try pruning more aggressively
            this.maxQTableSize = Math.floor(this.maxQTableSize * 0.5);
            this.pruneQTable();
            try {
                const data = {
                    qTable: this.qTable,
                    epsilon: this.epsilon,
                    episodes: this.episodes,
                    recentRewards: this.recentRewards
                };
                localStorage.setItem('roguelike_ai', JSON.stringify(data));
            } catch (e2) {
                console.error('Failed to save AI state even after pruning:', e2);
            }
        }
    }

    load() {
        try {
            const saved = localStorage.getItem('roguelike_ai');
            if (saved) {
                const data = JSON.parse(saved);
                this.qTable = data.qTable || {};
                this.epsilon = data.epsilon || AI_CONFIG.epsilonStart;
                this.episodes = data.episodes || 0;
                this.recentRewards = data.recentRewards || [];
                console.log(`Loaded AI state: ${this.episodes} episodes, ${Object.keys(this.qTable).length} states learned`);
            }
        } catch (e) {
            console.warn('Failed to load AI state from localStorage:', e);
            this.qTable = {};
            this.epsilon = AI_CONFIG.epsilonStart;
            this.episodes = 0;
            this.recentRewards = [];
        }
    }

    reset() {
        this.qTable = {};
        this.epsilon = AI_CONFIG.epsilonStart;
        this.episodes = 0;
        this.totalReward = 0;
        this.recentRewards = [];
        localStorage.removeItem('roguelike_ai');
        console.log('AI state reset');
    }

    getStats() {
        return {
            episodes: this.episodes,
            epsilon: this.epsilon,
            statesLearned: Object.keys(this.qTable).length,
            averageReward: this.getAverageReward(),
            qTableSize: JSON.stringify(this.qTable).length
        };
    }
}
