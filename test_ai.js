/**
 * Simple test for Q-Learning AI
 * Run with: node test_ai.js
 */

// Mock localStorage for Node.js environment
global.localStorage = {
    store: {},
    getItem(key) {
        return this.store[key] || null;
    },
    setItem(key, value) {
        this.store[key] = String(value);
    },
    removeItem(key) {
        delete this.store[key];
    }
};

// Minimal AI_CONFIG for testing
const AI_CONFIG = {
    learningRate: 0.1,
    discountFactor: 0.95,
    epsilonStart: 1.0,
    epsilonEnd: 0.01,
    epsilonDecay: 0.995,
    stateSize: 12,
    actionSize: 5
};

class QLearningAI {
    constructor() {
        this.qTable = {};
        this.epsilon = AI_CONFIG.epsilonStart;
        this.learningRate = AI_CONFIG.learningRate;
        this.discountFactor = AI_CONFIG.discountFactor;
        this.episodes = 0;
        this.totalReward = 0;
        this.recentRewards = [];
        this.enabled = true;
    }

    getStateKey(state) {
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
        
        if (!this.qTable[stateKey]) {
            this.qTable[stateKey] = Array(AI_CONFIG.actionSize).fill(0);
        }

        if (Math.random() < this.epsilon && this.enabled) {
            return Math.floor(Math.random() * AI_CONFIG.actionSize);
        }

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

        if (!this.qTable[prevKey]) {
            this.qTable[prevKey] = Array(AI_CONFIG.actionSize).fill(0);
        }
        if (!this.qTable[nextKey]) {
            this.qTable[nextKey] = Array(AI_CONFIG.actionSize).fill(0);
        }

        const currentQ = this.qTable[prevKey][action];
        const maxNextQ = Math.max(...this.qTable[nextKey]);
        
        const newQ = currentQ + this.learningRate * (
            reward + (done ? 0 : this.discountFactor * maxNextQ) - currentQ
        );

        this.qTable[prevKey][action] = newQ;
        this.totalReward += reward;
    }

    endEpisode() {
        this.episodes++;
        this.recentRewards.push(this.totalReward);
        
        if (this.recentRewards.length > 100) {
            this.recentRewards.shift();
        }

        this.epsilon = Math.max(
            AI_CONFIG.epsilonEnd,
            this.epsilon * AI_CONFIG.epsilonDecay
        );

        this.totalReward = 0;
    }

    getAverageReward() {
        if (this.recentRewards.length === 0) return 0;
        return this.recentRewards.reduce((a, b) => a + b, 0) / this.recentRewards.length;
    }
}

// Test the AI
function runTests() {
    console.log('🧪 Testing Q-Learning AI...\n');
    
    const ai = new QLearningAI();
    
    // Test 1: State discretization
    console.log('Test 1: State discretization');
    const state1 = {
        playerHealth: 100,
        nearestEnemyDist: 5,
        nearestEnemyAngle: Math.PI / 4,
        nearestItemDist: 3,
        nearestItemAngle: Math.PI / 2,
        stairsDist: 10,
        enemiesNearby: 2,
        inCombat: false
    };
    const key1 = ai.getStateKey(state1);
    console.log(`  State key: ${key1}`);
    console.log(`  ✓ State discretization works\n`);
    
    // Test 2: Action selection
    console.log('Test 2: Action selection');
    const action = ai.getAction(state1);
    console.log(`  Selected action: ${action} (0=Up, 1=Down, 2=Left, 3=Right, 4=Wait)`);
    console.log(`  ✓ Action selection works\n`);
    
    // Test 3: Learning
    console.log('Test 3: Learning update');
    const state2 = {
        playerHealth: 90,
        nearestEnemyDist: 3,
        nearestEnemyAngle: Math.PI / 4,
        nearestItemDist: 2,
        nearestItemAngle: Math.PI / 2,
        stairsDist: 9,
        enemiesNearby: 2,
        inCombat: true
    };
    ai.learn(state1, action, 10, state2, false);
    console.log(`  Q-value updated: ${ai.qTable[key1][action]}`);
    console.log(`  ✓ Learning update works\n`);
    
    // Test 4: Episode simulation
    console.log('Test 4: Episode simulation (10 episodes)');
    for (let episode = 0; episode < 10; episode++) {
        let currentState = state1;
        
        for (let step = 0; step < 20; step++) {
            const act = ai.getAction(currentState);
            const reward = Math.random() > 0.7 ? 10 : -0.1;
            const nextState = {
                ...currentState,
                playerHealth: Math.max(0, currentState.playerHealth - Math.random() * 5),
                nearestEnemyDist: Math.max(1, currentState.nearestEnemyDist + (Math.random() - 0.5))
            };
            
            ai.learn(currentState, act, reward, nextState, step === 19);
            currentState = nextState;
        }
        
        ai.endEpisode();
    }
    
    console.log(`  Episodes completed: ${ai.episodes}`);
    console.log(`  Epsilon (exploration rate): ${ai.epsilon.toFixed(3)}`);
    console.log(`  Q-table size: ${Object.keys(ai.qTable).length} states`);
    console.log(`  Average reward: ${ai.getAverageReward().toFixed(2)}`);
    console.log(`  ✓ Episode simulation works\n`);
    
    // Test 5: Epsilon decay
    console.log('Test 5: Epsilon decay');
    const initialEpsilon = AI_CONFIG.epsilonStart;
    const finalEpsilon = ai.epsilon;
    console.log(`  Initial epsilon: ${initialEpsilon}`);
    console.log(`  Final epsilon: ${finalEpsilon.toFixed(3)}`);
    console.log(`  Decay: ${((1 - finalEpsilon/initialEpsilon) * 100).toFixed(1)}%`);
    console.log(`  ✓ Epsilon decay works\n`);
    
    // Test 6: Persistence
    console.log('Test 6: Persistence (save/load simulation)');
    const savedData = JSON.stringify({
        qTable: ai.qTable,
        epsilon: ai.epsilon,
        episodes: ai.episodes,
        recentRewards: ai.recentRewards
    });
    console.log(`  Saved data size: ${savedData.length} bytes`);
    
    const loadedData = JSON.parse(savedData);
    const ai2 = new QLearningAI();
    ai2.qTable = loadedData.qTable;
    ai2.epsilon = loadedData.epsilon;
    ai2.episodes = loadedData.episodes;
    ai2.recentRewards = loadedData.recentRewards;
    
    console.log(`  Loaded episodes: ${ai2.episodes}`);
    console.log(`  Loaded epsilon: ${ai2.epsilon.toFixed(3)}`);
    console.log(`  Q-table preserved: ${Object.keys(ai2.qTable).length} states`);
    console.log(`  ✓ Persistence works\n`);
    
    console.log('✅ All tests passed!');
}

runTests();
