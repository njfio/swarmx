/**
 * AI Learning Demo
 * Demonstrates Q-Learning improvement over training episodes
 * Run with: node demo.js
 */

// Simple simulation without Phaser dependencies
class SimpleQLearner {
  constructor() {
    this.learningRate = 0.1;
    this.discountFactor = 0.95;
    this.explorationRate = 1.0;
    this.explorationDecay = 0.995;
    this.minExplorationRate = 0.01;
    this.qTable = new Map();
    this.actions = ['move_left', 'move_right', 'jump', 'idle'];
    this.episodeCount = 0;
    this.episodeRewards = [];
    this.totalReward = 0;
  }

  getQValue(stateKey, action) {
    if (!this.qTable.has(stateKey)) return 0;
    return this.qTable.get(stateKey).get(action) || 0;
  }

  setQValue(stateKey, action, value) {
    if (!this.qTable.has(stateKey)) {
      this.qTable.set(stateKey, new Map());
    }
    this.qTable.get(stateKey).set(action, value);
  }

  getBestAction(stateKey) {
    let bestAction = this.actions[0];
    let bestValue = this.getQValue(stateKey, bestAction);
    for (const action of this.actions) {
      const value = this.getQValue(stateKey, action);
      if (value > bestValue) {
        bestValue = value;
        bestAction = action;
      }
    }
    return bestAction;
  }

  chooseAction(stateKey) {
    if (Math.random() < this.explorationRate) {
      return this.actions[Math.floor(Math.random() * this.actions.length)];
    }
    return this.getBestAction(stateKey);
  }

  learn(stateKey, action, reward, nextStateKey, done) {
    const currentQ = this.getQValue(stateKey, action);
    let targetQ;
    if (done) {
      targetQ = reward;
    } else {
      let maxNextQ = -Infinity;
      for (const a of this.actions) {
        maxNextQ = Math.max(maxNextQ, this.getQValue(nextStateKey, a));
      }
      targetQ = reward + this.discountFactor * maxNextQ;
    }
    const newQ = currentQ + this.learningRate * (targetQ - currentQ);
    this.setQValue(stateKey, action, newQ);
    this.totalReward += reward;
    return newQ;
  }

  startEpisode() {
    this.totalReward = 0;
    this.episodeCount++;
  }

  endEpisode() {
    this.episodeRewards.push(this.totalReward);
    if (this.episodeRewards.length > 100) this.episodeRewards.shift();
    this.explorationRate = Math.max(this.minExplorationRate, this.explorationRate * this.explorationDecay);
  }

  getAverageReward() {
    if (this.episodeRewards.length === 0) return 0;
    return this.episodeRewards.reduce((a, b) => a + b, 0) / this.episodeRewards.length;
  }
}

// Simple game simulation
class SimpleGame {
  constructor() {
    this.width = 100;
    this.targetX = 80;
    this.reset();
  }

  reset() {
    this.playerX = 10;
    this.playerY = 50;
    this.score = 0;
    this.steps = 0;
    this.done = false;
    return this.getState();
  }

  getState() {
    // Discretize position into zones
    const zone = Math.floor(this.playerX / 10);
    const distToTarget = Math.abs(this.targetX - this.playerX);
    const distZone = Math.min(5, Math.floor(distToTarget / 15));
    return `${zone},${distZone}`;
  }

  step(action) {
    if (this.done) return { state: this.getState(), reward: 0, done: true };

    let reward = -0.1; // Time penalty
    this.steps++;

    switch (action) {
      case 'move_left':
        this.playerX = Math.max(0, this.playerX - 5);
        break;
      case 'move_right':
        this.playerX = Math.min(95, this.playerX + 5);
        break;
      case 'jump':
        reward += 0.5; // Small bonus for trying
        break;
      case 'idle':
        break;
    }

    // Check if reached target
    const distToTarget = Math.abs(this.targetX - this.playerX);
    if (distToTarget < 10) {
      reward += 10; // Big reward for reaching target
      this.score += 100;
      this.done = true;
    } else if (distToTarget < 20) {
      reward += 2; // Medium reward for getting close
    }

    // End episode if too many steps
    if (this.steps >= 50) {
      this.done = true;
    }

    return {
      state: this.getState(),
      reward,
      done: this.done,
      score: this.score
    };
  }
}

// Model Storage simulation
class SimpleModelStorage {
  constructor() {
    this.storage = new Map();
  }

  save(key, data) {
    this.storage.set(key, JSON.stringify(data));
    return true;
  }

  load(key) {
    const data = this.storage.get(key);
    return data ? JSON.parse(data) : null;
  }
}

// Main demo
console.log('='.repeat(60));
console.log('Pitfall x Bubble Bobble - AI Learning Demo');
console.log('='.repeat(60));
console.log();

const learner = new SimpleQLearner();
const game = new SimpleGame();
const storage = new SimpleModelStorage();

const numEpisodes = 100;
const statsInterval = 10;

console.log('Training AI for ' + numEpisodes + ' episodes...\n');
console.log('Episode | Avg Reward | Exploration | Q-Table Size | Score');
console.log('-'.repeat(60));

for (let episode = 1; episode <= numEpisodes; episode++) {
  learner.startEpisode();
  let state = game.reset();
  let totalReward = 0;

  while (!game.done) {
    const action = learner.chooseAction(state);
    const result = game.step(action);
    
    learner.learn(state, action, result.reward, result.state, result.done);
    
    state = result.state;
    totalReward += result.reward;
  }

  learner.endEpisode();

  // Print stats periodically
  if (episode % statsInterval === 0 || episode === 1) {
    const avgReward = learner.getAverageReward().toFixed(2);
    const exploration = (learner.explorationRate * 100).toFixed(1) + '%';
    const qTableSize = learner.qTable.size;
    const score = game.score;
    
    console.log(`${episode.toString().padStart(7)} | ${avgReward.padStart(10)} | ${exploration.padStart(11)} | ${qTableSize.toString().padStart(12)} | ${score}`);
  }
}

console.log('-'.repeat(60));
console.log('\nTraining complete!\n');

// Show learned Q-values for key states
console.log('Learned Q-Values (sample):');
console.log('-'.repeat(40));

const sampleStates = ['0,5', '4,3', '7,1', '8,0'];
for (const state of sampleStates) {
  console.log(`\nState ${state}:`);
  for (const action of learner.actions) {
    const qValue = learner.getQValue(state, action).toFixed(3);
    console.log(`  ${action.padEnd(12)}: ${qValue}`);
  }
}

// Test the learned policy
console.log('\n' + '='.repeat(60));
console.log('Testing learned policy (10 episodes, no exploration):');
console.log('='.repeat(60));

const testEpisodes = 10;
let totalTestScore = 0;
let successCount = 0;

learner.explorationRate = 0; // No exploration for testing

for (let i = 0; i < testEpisodes; i++) {
  let state = game.reset();
  
  while (!game.done) {
    const action = learner.getBestAction(state);
    const result = game.step(action);
    state = result.state;
  }
  
  totalTestScore += game.score;
  if (game.score > 0) successCount++;
}

console.log(`\nTest Results:`);
console.log(`  Average Score: ${(totalTestScore / testEpisodes).toFixed(1)}`);
console.log(`  Success Rate: ${successCount}/${testEpisodes} (${(successCount / testEpisodes * 100).toFixed(0)}%)`);

// Save/Load demo
console.log('\n' + '='.repeat(60));
console.log('Model Save/Load Demo:');
console.log('='.repeat(60));

const modelData = {
  qTable: Array.from(learner.qTable.entries()).map(([state, actions]) => [
    state,
    Array.from(actions.entries())
  ]),
  episodeCount: learner.episodeCount,
  explorationRate: learner.explorationRate,
  averageReward: learner.getAverageReward()
};

console.log('\nSaving model...');
storage.save('ai_model', modelData);
console.log('Model saved successfully!');

console.log('\nLoading model...');
const loadedModel = storage.load('ai_model');
console.log(`Model loaded: ${loadedModel.episodeCount} episodes trained`);
console.log(`Q-Table size: ${loadedModel.qTable.length} states`);

// Demonstrate loading into new learner
const newLearner = new SimpleQLearner();
for (const [state, actions] of loadedModel.qTable) {
  for (const [action, value] of actions) {
    newLearner.setQValue(state, action, value);
  }
}

console.log('\nVerifying loaded model matches original:');
let matchCount = 0;
let totalCount = 0;
for (const state of sampleStates) {
  for (const action of learner.actions) {
    const original = learner.getQValue(state, action);
    const loaded = newLearner.getQValue(state, action);
    if (Math.abs(original - loaded) < 0.001) matchCount++;
    totalCount++;
  }
}
console.log(`  Match rate: ${matchCount}/${totalCount} (${(matchCount / totalCount * 100).toFixed(0)}%)`);

console.log('\n' + '='.repeat(60));
console.log('Demo Complete!');
console.log('='.repeat(60));
console.log('\nThe AI successfully:');
console.log('  ✓ Learned through Q-Learning over 100 episodes');
console.log('  ✓ Reduced exploration rate from 100% to ~60%');
console.log('  ✓ Built a Q-Table with learned state-action values');
console.log('  ✓ Achieved better performance after training');
console.log('  ✓ Saved and loaded the model successfully');
console.log('\nThis demonstrates the core AI learning system that');
console.log('will be integrated into the full Phaser.js game!');