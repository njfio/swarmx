/**
 * GameBalanceTester
 * Comprehensive utilities for testing and analyzing game balance
 * Evaluates parameter tuning, difficulty curves, and AI performance
 * 
 * Works with the existing CONFIG structure from config.js
 */

import { CONFIG } from '../config.js';

export class GameBalanceTester {
  constructor(gameScene = null) {
    this.gameScene = gameScene;
    this.testResults = [];
    this.metrics = new MetricsCollector();
    this.simulator = new GameSimulator();
  }
  
  /**
   * Run a complete balance test suite
   */
  async runFullTestSuite(options = {}) {
    const results = {
      timestamp: Date.now(),
      config: this.sanitizeConfig(),
      tests: {}
    };
    
    console.log('Starting Game Balance Test Suite...');
    
    // Test 1: Scoring balance
    results.tests.scoring = this.testScoringBalance();
    
    // Test 2: Enemy difficulty curve
    results.tests.difficulty = this.testDifficultyCurve();
    
    // Test 3: Upgrade power scaling
    results.tests.upgrades = this.testUpgradeBalance();
    
    // Test 4: Weapon effectiveness
    results.tests.weapons = this.testWeaponBalance();
    
    // Test 5: AI learning potential
    results.tests.aiPotential = this.testAIPotential();
    
    // Test 6: Game duration analysis
    results.tests.duration = this.testGameDuration(options.simulationCount || 100);
    
    // Calculate overall balance score
    results.overallScore = this.calculateOverallScore(results.tests);
    results.recommendations = this.generateRecommendations(results.tests);
    
    this.testResults.push(results);
    return results;
  }
  
  /**
   * Test scoring system balance
   */
  testScoringBalance() {
    const results = {
      name: 'Scoring Balance',
      passed: true,
      issues: [],
      metrics: {}
    };
    
    // Access scoring from LINE_CLEAR.SCORES array [0, 100, 300, 500, 800]
    const scores = CONFIG.LINE_CLEAR.SCORES;
    const singleLineScore = scores[1]; // 100
    const doubleScore = scores[2]; // 300
    const tripleScore = scores[3]; // 500
    const tetrisScore = scores[4]; // 800
    
    // Tetris should be worth significantly more than 4 singles
    const tetrisMultiplier = tetrisScore / (singleLineScore * 4);
    results.metrics.tetrisMultiplier = tetrisMultiplier;
    results.metrics.singleScore = singleLineScore;
    results.metrics.doubleScore = doubleScore;
    results.metrics.tripleScore = tripleScore;
    results.metrics.tetrisScore = tetrisScore;
    
    if (tetrisMultiplier < 1.5) {
      results.issues.push('Tetris bonus is too low - players not incentivized for 4-line clears');
      results.passed = false;
    }
    
    // Check combo scaling
    const comboMultiplier = CONFIG.LINE_CLEAR.COMBO_MULTIPLIER;
    results.metrics.comboMultiplier = comboMultiplier;
    
    if (comboMultiplier > 0.8) {
      results.issues.push('Combo multiplier too high - may lead to exponential score growth');
      results.passed = false;
    }
    
    // Calculate theoretical max score per minute
    const maxLinesPerMinute = 60; // Assuming very fast play
    const avgLinesPerClear = 2;
    const clearsPerMinute = maxLinesPerMinute / avgLinesPerClear;
    const theoreticalMaxScorePerMinute = clearsPerMinute * doubleScore;
    results.metrics.theoreticalMaxScorePerMinute = theoreticalMaxScorePerMinute;
    
    return results;
  }
  
  /**
   * Test enemy difficulty curve
   */
  testDifficultyCurve() {
    const results = {
      name: 'Difficulty Curve',
      passed: true,
      issues: [],
      metrics: {},
      waveAnalysis: []
    };
    
    const maxWave = 20;
    let prevDifficulty = 0;
    
    for (let wave = 1; wave <= maxWave; wave++) {
      const analysis = this.analyzeWaveDifficulty(wave);
      results.waveAnalysis.push(analysis);
      
      // Check for difficulty spikes
      if (wave > 1) {
        const difficultyIncrease = analysis.difficulty - prevDifficulty;
        const percentIncrease = difficultyIncrease / prevDifficulty;
        
        if (percentIncrease > 0.5) {
          results.issues.push(`Wave ${wave}: Difficulty spike detected (${(percentIncrease * 100).toFixed(1)}% increase)`);
        }
      }
      
      prevDifficulty = analysis.difficulty;
    }
    
    // Check if difficulty scales reasonably
    const firstWave = results.waveAnalysis[0];
    const lastWave = results.waveAnalysis[results.waveAnalysis.length - 1];
    const totalScaling = lastWave.difficulty / firstWave.difficulty;
    
    results.metrics.totalDifficultyScaling = totalScaling;
    results.metrics.difficultyPerWave = totalScaling / maxWave;
    
    if (totalScaling < 5) {
      results.issues.push('Difficulty scaling too slow - game may become boring');
      results.passed = false;
    } else if (totalScaling > 50) {
      results.issues.push('Difficulty scaling too fast - game may become impossible');
      results.passed = false;
    }
    
    return results;
  }
  
  analyzeWaveDifficulty(wave) {
    // Use WAVES config for scaling with capped growth
    const baseEnemies = CONFIG.WAVES.ENEMY_COUNT_BASE;
    const enemyScale = CONFIG.WAVES.ENEMY_COUNT_SCALE;
    const enemyCount = Math.floor(baseEnemies * Math.pow(enemyScale, wave - 1));
    
    // Calculate enemy stat scaling - use linear growth to prevent exponential explosion
    // Base formula: 1 + (wave - 1) * 0.1 gives reasonable progression
    const statMultiplier = 1 + (wave - 1) * 0.15;
    
    // Factor in enemy type unlocks based on wave
    let typeVariety = 1;
    const enemyTypes = Object.keys(CONFIG.ENEMY.TYPES);
    
    // Unlock more enemy types as waves progress
    if (wave >= 3 && enemyTypes.includes('fast')) typeVariety = 1.3;
    if (wave >= 5 && enemyTypes.includes('tank')) typeVariety = 1.6;
    if (wave >= 7 && enemyTypes.includes('ranged')) typeVariety = 1.9;
    if (wave >= 10 && enemyTypes.includes('boss')) typeVariety = 2.2;
    
    // Boss waves are harder
    const bossFactor = wave % CONFIG.WAVES.BOSS_EVERY === 0 ? 2.5 : 1;
    
    // Combined difficulty score
    const difficulty = enemyCount * statMultiplier * typeVariety * bossFactor;
    
    return {
      wave,
      enemyCount,
      statMultiplier: parseFloat(statMultiplier.toFixed(2)),
      typeVariety,
      bossFactor,
      difficulty: parseFloat(difficulty.toFixed(2))
    };
  }
  
  /**
   * Test upgrade balance
   * Note: Upgrades would need to be defined in config for this to work fully
   */
  testUpgradeBalance() {
    const results = {
      name: 'Upgrade Balance',
      passed: true,
      issues: [],
      metrics: {},
      upgradeAnalysis: []
    };
    
    // Check if upgrades are defined in config
    const upgrades = CONFIG.UPGRADES;
    
    if (!upgrades || upgrades.length === 0) {
      results.issues.push('No upgrades defined in CONFIG - upgrade system may be incomplete');
      results.metrics.upgradeCount = 0;
      return results;
    }
    
    // Analyze each upgrade
    upgrades.forEach(upgrade => {
      const analysis = this.analyzeUpgrade(upgrade);
      results.upgradeAnalysis.push(analysis);
      
      // Check for overpowered upgrades
      if (analysis.powerScore > 8) {
        results.issues.push(`Upgrade "${upgrade.name}" may be overpowered (score: ${analysis.powerScore})`);
      }
      
      // Check for useless upgrades
      if (analysis.powerScore < 2) {
        results.issues.push(`Upgrade "${upgrade.name}" may be underpowered (score: ${analysis.powerScore})`);
        results.passed = false;
      }
    });
    
    // Calculate power variance
    const powerScores = results.upgradeAnalysis.map(a => a.powerScore);
    const avgPower = powerScores.reduce((a, b) => a + b, 0) / powerScores.length;
    const variance = powerScores.reduce((sum, score) => sum + Math.pow(score - avgPower, 2), 0) / powerScores.length;
    
    results.metrics.averagePowerScore = avgPower;
    results.metrics.powerVariance = variance;
    results.metrics.powerStdDev = Math.sqrt(variance);
    results.metrics.upgradeCount = upgrades.length;
    
    if (variance > 10) {
      results.issues.push('High variance in upgrade power - balance may be inconsistent');
    }
    
    return results;
  }
  
  analyzeUpgrade(upgrade) {
    let powerScore = 5; // Baseline
    const effect = upgrade.effect || {};
    
    // Damage-related upgrades are generally strong
    if (effect.damageMultiplier) {
      powerScore += effect.damageMultiplier * 10;
    }
    
    // Health is valuable for survival
    if (effect.maxHealth) {
      powerScore += effect.maxHealth / 10;
    }
    
    // Speed affects everything
    if (effect.dropSpeedMultiplier) {
      powerScore += effect.dropSpeedMultiplier * 5;
    }
    
    // Cooldown reduction scales with other upgrades
    if (effect.cooldownMultiplier) {
      powerScore += Math.abs(effect.cooldownMultiplier) * 8;
    }
    
    // Multi-shot and piercing are very strong
    if (effect.multiShot) {
      powerScore += 3;
    }
    if (effect.piercing) {
      powerScore += 2;
    }
    
    // Critical hits scale well
    if (effect.critChance) {
      powerScore += effect.critChance * (effect.critDamage || 2) * 5;
    }
    
    return {
      id: upgrade.id,
      name: upgrade.name,
      powerScore,
      effects: Object.keys(effect)
    };
  }
  
  /**
   * Test weapon balance
   */
  testWeaponBalance() {
    const results = {
      name: 'Weapon Balance',
      passed: true,
      issues: [],
      metrics: {},
      weaponAnalysis: []
    };
    
    const dpsValues = [];
    
    Object.entries(CONFIG.WEAPONS).forEach(([type, config]) => {
      const analysis = this.analyzeWeapon(type, config);
      results.weaponAnalysis.push(analysis);
      dpsValues.push(analysis.estimatedDPS);
      
      // Check cooldown vs damage ratio
      if (analysis.efficiencyScore < 0.5) {
        results.issues.push(`Weapon "${type}" may be inefficient (low damage/cooldown ratio)`);
      }
    });
    
    // Check DPS variance
    const avgDPS = dpsValues.reduce((a, b) => a + b, 0) / dpsValues.length;
    const maxDPS = Math.max(...dpsValues);
    const minDPS = Math.min(...dpsValues);
    
    results.metrics.averageDPS = avgDPS;
    results.metrics.dpsRange = maxDPS - minDPS;
    results.metrics.dpsRatio = maxDPS / minDPS;
    results.metrics.weaponCount = Object.keys(CONFIG.WEAPONS).length;
    
    if (results.metrics.dpsRatio > 3) {
      results.issues.push('Large DPS variance between weapons - some may be too strong/weak');
    }
    
    return results;
  }
  
  analyzeWeapon(type, config) {
    // Estimate DPS based on damage and cooldown (if available)
    const cooldown = config.cooldown || 1000; // Default 1 second if not specified
    const estimatedDPS = config.damage / (cooldown / 1000);
    
    // Factor in range type
    let rangeMultiplier = 1;
    switch (config.range) {
      case 'full_width':
        rangeMultiplier = 2;
        break;
      case 'large_aoe':
        rangeMultiplier = 1.8;
        break;
      case 'medium_aoe':
        rangeMultiplier = 1.4;
        break;
      case 'chain':
        rangeMultiplier = 1.5 * (config.chainCount || 1);
        break;
      case 'line':
        rangeMultiplier = 1.2;
        break;
      case 'adjacent':
        rangeMultiplier = 0.8;
        break;
    }
    
    // Factor in special effects
    let effectBonus = 0;
    if (config.dotDuration) effectBonus += 0.5;
    if (config.freezeDuration) effectBonus += 0.4;
    if (config.burnDuration) effectBonus += 0.3;
    if (config.shieldDuration) effectBonus += 0.6;
    if (config.aoe) effectBonus += 0.3;
    
    const efficiencyScore = (estimatedDPS * rangeMultiplier + effectBonus) / 50;
    
    return {
      type,
      damage: config.damage,
      range: config.range,
      estimatedDPS: estimatedDPS.toFixed(2),
      rangeMultiplier,
      efficiencyScore: efficiencyScore.toFixed(2),
      hasSpecialEffects: effectBonus > 0
    };
  }
  
  /**
   * Test AI learning potential
   */
  testAIPotential() {
    const results = {
      name: 'AI Learning Potential',
      passed: true,
      issues: [],
      metrics: {}
    };
    
    // State space analysis using AI config
    const gridSize = CONFIG.GRID.WIDTH * CONFIG.GRID.HEIGHT;
    const pieceTypes = Object.keys(CONFIG.TETROMINOES).length;
    const rotations = 4;
    const positions = CONFIG.GRID.WIDTH * CONFIG.GRID.HEIGHT;
    
    const theoreticalStateSpace = Math.pow(2, gridSize) * pieceTypes * rotations * positions;
    results.metrics.theoreticalStateSpace = theoreticalStateSpace.toExponential(2);
    results.metrics.logStateSpace = Math.log10(theoreticalStateSpace);
    
    // Observation size from config
    const observationSize = CONFIG.AI.STATE_SIZE;
    results.metrics.observationSize = observationSize;
    
    // Action space
    const actionSize = CONFIG.AI.ACTION_SIZE;
    results.metrics.actionSize = actionSize;
    
    // Check if state space is manageable
    if (results.metrics.logStateSpace > 100) {
      results.issues.push('State space extremely large - may require heavy state abstraction');
      results.passed = false;
    }
    
    // Reward signal analysis
    const deathPenalty = Math.abs(CONFIG.AI.REWARD_PENALTY_DEATH);
    const tetrisReward = CONFIG.AI.REWARD_TETRIS;
    const lineClearReward = CONFIG.AI.REWARD_LINE_CLEAR;
    
    results.metrics.deathPenalty = deathPenalty;
    results.metrics.tetrisReward = tetrisReward;
    results.metrics.lineClearReward = lineClearReward;
    results.metrics.rewardRatio = deathPenalty / (tetrisReward * 10);
    
    if (deathPenalty < lineClearReward * 10) {
      results.issues.push('Death penalty may be too weak relative to line clear rewards');
    }
    
    // Learning parameters
    results.metrics.epsilonDecay = CONFIG.AI.EPSILON_DECAY;
    results.metrics.learningRate = CONFIG.AI.LEARNING_RATE;
    results.metrics.gamma = CONFIG.AI.GAMMA;
    results.metrics.batchSize = CONFIG.AI.BATCH_SIZE;
    results.metrics.replayBufferSize = CONFIG.AI.REPLAY_BUFFER_SIZE;
    
    // Network architecture
    results.metrics.hiddenLayers = JSON.stringify(CONFIG.AI.HIDDEN_LAYERS);
    results.metrics.totalNetworkParams = this.estimateNetworkParams(
      observationSize, 
      CONFIG.AI.HIDDEN_LAYERS, 
      actionSize
    );
    
    return results;
  }
  
  estimateNetworkParams(inputSize, hiddenLayers, outputSize) {
    let params = 0;
    let prevSize = inputSize;
    
    hiddenLayers.forEach(size => {
      params += prevSize * size + size; // weights + biases
      prevSize = size;
    });
    
    params += prevSize * outputSize + outputSize; // output layer
    
    return params;
  }
  
  /**
   * Test game duration through simulation
   */
  testGameDuration(simulationCount = 100) {
    const results = {
      name: 'Game Duration',
      passed: true,
      issues: [],
      metrics: {},
      simulations: []
    };
    
    // Run simulations with random play
    for (let i = 0; i < simulationCount; i++) {
      const sim = this.simulator.simulateGame();
      results.simulations.push(sim);
    }
    
    // Analyze durations
    const durations = results.simulations.map(s => s.duration);
    const avgDuration = durations.reduce((a, b) => a + b, 0) / durations.length;
    const minDuration = Math.min(...durations);
    const maxDuration = Math.max(...durations);
    
    results.metrics.averageDurationMs = avgDuration;
    results.metrics.averageDurationSeconds = (avgDuration / 1000).toFixed(2);
    results.metrics.minDurationSeconds = (minDuration / 1000).toFixed(2);
    results.metrics.maxDurationSeconds = (maxDuration / 1000).toFixed(2);
    
    // Convert to waves survived
    const wavesSurvived = results.simulations.map(s => s.wave);
    const avgWaves = wavesSurvived.reduce((a, b) => a + b, 0) / wavesSurvived.length;
    const maxWaves = Math.max(...wavesSurvived);
    
    results.metrics.averageWavesSurvived = avgWaves.toFixed(1);
    results.metrics.maxWavesSurvived = maxWaves;
    
    // Analyze scores
    const scores = results.simulations.map(s => s.score);
    const avgScore = scores.reduce((a, b) => a + b, 0) / scores.length;
    results.metrics.averageScore = avgScore.toFixed(0);
    
    // Check game length
    if (avgDuration < 30000) {
      results.issues.push('Average game too short (' + (avgDuration/1000).toFixed(1) + 's) - may be too difficult');
      results.passed = false;
    } else if (avgDuration > 600000) {
      results.issues.push('Average game too long (' + (avgDuration/1000).toFixed(0) + 's) - may be too easy or boring');
    }
    
    return results;
  }
  
  /**
   * Calculate overall balance score (0-100)
   */
  calculateOverallScore(tests) {
    let totalScore = 100;
    let testCount = 0;
    
    Object.values(tests).forEach(test => {
      testCount++;
      if (!test.passed) totalScore -= 15;
      totalScore -= test.issues.length * 5;
    });
    
    return Math.max(0, Math.min(100, totalScore));
  }
  
  /**
   * Generate recommendations based on test results
   */
  generateRecommendations(tests) {
    const recommendations = [];
    
    // Scoring recommendations
    if (tests.scoring && !tests.scoring.passed) {
      recommendations.push({
        category: 'Scoring',
        priority: 'high',
        suggestion: 'Increase TETRIS bonus in LINE_CLEAR.SCORES to incentivize 4-line clears'
      });
    }
    
    // Difficulty recommendations
    if (tests.difficulty && tests.difficulty.issues.length > 0) {
      recommendations.push({
        category: 'Difficulty',
        priority: 'medium',
        suggestion: 'Adjust WAVES.DIFFICULTY_SCALE and ENEMY_COUNT_SCALE for smoother curve'
      });
    }
    
    // Weapon recommendations
    if (tests.weapons && tests.weapons.metrics.dpsRatio > 3) {
      recommendations.push({
        category: 'Weapons',
        priority: 'medium',
        suggestion: 'Balance weapon damage values in CONFIG.WEAPONS to reduce DPS variance'
      });
    }
    
    // AI recommendations
    if (tests.aiPotential && tests.aiPotential.metrics.logStateSpace > 50) {
      recommendations.push({
        category: 'AI',
        priority: 'high',
        suggestion: 'Implement feature engineering to reduce effective state space'
      });
    }
    
    // Game duration recommendations
    if (tests.duration && !tests.duration.passed) {
      if (parseFloat(tests.duration.metrics.averageDurationSeconds) < 30) {
        recommendations.push({
          category: 'Difficulty',
          priority: 'high',
          suggestion: 'Reduce enemy damage or increase player health to extend game duration'
        });
      }
    }
    
    return recommendations;
  }
  
  /**
   * Create a sanitized copy of config for reports
   */
  sanitizeConfig() {
    return {
      grid: { 
        width: CONFIG.GRID.WIDTH, 
        height: CONFIG.GRID.HEIGHT,
        cellSize: CONFIG.GRID.CELL_SIZE
      },
      scoring: {
        single: CONFIG.LINE_CLEAR.SCORES[1],
        double: CONFIG.LINE_CLEAR.SCORES[2],
        triple: CONFIG.LINE_CLEAR.SCORES[3],
        tetris: CONFIG.LINE_CLEAR.SCORES[4],
        comboMultiplier: CONFIG.LINE_CLEAR.COMBO_MULTIPLIER
      },
      enemies: {
        types: Object.keys(CONFIG.ENEMY.TYPES),
        maxActive: CONFIG.ENEMY.MAX_ACTIVE,
        basePerWave: CONFIG.WAVES.ENEMY_COUNT_BASE,
        scalePerWave: CONFIG.WAVES.ENEMY_COUNT_SCALE,
        difficultyScale: CONFIG.WAVES.DIFFICULTY_SCALE
      },
      weapons: Object.keys(CONFIG.WEAPONS),
      player: {
        maxHealth: CONFIG.PLAYER.MAX_HEALTH,
        maxLevel: CONFIG.PLAYER.MAX_LEVEL
      },
      ai: {
        stateSize: CONFIG.AI.STATE_SIZE,
        actionSize: CONFIG.AI.ACTION_SIZE,
        learningRate: CONFIG.AI.LEARNING_RATE,
        gamma: CONFIG.AI.GAMMA,
        epsilonStart: CONFIG.AI.EPSILON_START,
        epsilonEnd: CONFIG.AI.EPSILON_END,
        hiddenLayers: CONFIG.AI.HIDDEN_LAYERS
      }
    };
  }
  
  /**
   * Export test results as JSON
   */
  exportResults() {
    const blob = new Blob([JSON.stringify(this.testResults, null, 2)], { 
      type: 'application/json' 
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `balance_test_${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
  
  /**
   * Generate HTML report
   */
  generateHTMLReport(results) {
    return `
<!DOCTYPE html>
<html>
<head>
  <title>Game Balance Test Report</title>
  <style>
    body { font-family: Arial, sans-serif; margin: 20px; background: #f5f5f5; }
    .container { max-width: 1000px; margin: 0 auto; background: white; padding: 20px; }
    h1 { color: #e94560; }
    .score { font-size: 48px; font-weight: bold; text-align: center; margin: 20px 0; }
    .score.good { color: #4ecca3; }
    .score.warning { color: #ffd700; }
    .score.bad { color: #e94560; }
    .test-card { border: 1px solid #ddd; margin: 10px 0; padding: 15px; border-radius: 5px; }
    .test-card.passed { border-left: 4px solid #4ecca3; }
    .test-card.failed { border-left: 4px solid #e94560; }
    .issue { color: #e94560; margin: 5px 0; }
    .metric { display: inline-block; margin: 5px 10px; padding: 5px 10px; background: #f0f0f0; border-radius: 3px; }
    .recommendation { background: #fff3cd; padding: 10px; margin: 10px 0; border-radius: 5px; }
    .priority-high { border-left: 4px solid #e94560; }
    .priority-medium { border-left: 4px solid #ffd700; }
    .priority-low { border-left: 4px solid #4ecca3; }
  </style>
</head>
<body>
  <div class="container">
    <h1>Game Balance Test Report</h1>
    <p>Generated: ${new Date(results.timestamp).toLocaleString()}</p>
    
    <div class="score ${results.overallScore >= 80 ? 'good' : results.overallScore >= 60 ? 'warning' : 'bad'}">
      Overall Score: ${results.overallScore}/100
    </div>
    
    <h2>Test Results</h2>
    ${Object.entries(results.tests).map(([key, test]) => `
      <div class="test-card ${test.passed ? 'passed' : 'failed'}">
        <h3>${test.name}</h3>
        <p>Status: ${test.passed ? '✓ Passed' : '✗ Failed'}</p>
        ${test.issues.length > 0 ? `
          <h4>Issues:</h4>
          ${test.issues.map(i => `<div class="issue">• ${i}</div>`).join('')}
        ` : ''}
        <h4>Metrics:</h4>
        ${Object.entries(test.metrics || {}).map(([k, v]) => `
          <span class="metric">${k}: ${typeof v === 'number' ? v.toFixed(2) : v}</span>
        `).join('')}
      </div>
    `).join('')}
    
    <h2>Recommendations</h2>
    ${results.recommendations.length > 0 ? results.recommendations.map(r => `
      <div class="recommendation priority-${r.priority}">
        <strong>[${r.priority.toUpperCase()}] ${r.category}:</strong> ${r.suggestion}
      </div>
    `).join('') : '<p>No specific recommendations - game appears well balanced!</p>'}
  </div>
</body>
</html>
    `;
  }
}

/**
 * MetricsCollector
 * Collects and analyzes game metrics during testing
 */
export class MetricsCollector {
  constructor() {
    this.data = {
      scores: [],
      durations: [],
      waves: [],
      linesCleared: [],
      enemiesKilled: [],
      damageDealt: [],
      damageTaken: [],
      upgradesSelected: [],
      actionsPerMinute: []
    };
  }
  
  record(metric, value) {
    if (this.data[metric]) {
      this.data[metric].push(value);
    }
  }
  
  getAverage(metric) {
    const values = this.data[metric];
    if (!values || values.length === 0) return 0;
    return values.reduce((a, b) => a + b, 0) / values.length;
  }
  
  getStdDev(metric) {
    const values = this.data[metric];
    if (!values || values.length < 2) return 0;
    const avg = this.getAverage(metric);
    const squaredDiffs = values.map(v => Math.pow(v - avg, 2));
    return Math.sqrt(squaredDiffs.reduce((a, b) => a + b, 0) / values.length);
  }
  
  getPercentile(metric, percentile) {
    const values = [...this.data[metric]].sort((a, b) => a - b);
    const index = Math.floor(values.length * (percentile / 100));
    return values[index];
  }
  
  reset() {
    Object.keys(this.data).forEach(key => {
      this.data[key] = [];
    });
  }
  
  getSummary() {
    const summary = {};
    Object.keys(this.data).forEach(metric => {
      if (this.data[metric].length > 0) {
        summary[metric] = {
          count: this.data[metric].length,
          average: this.getAverage(metric),
          stdDev: this.getStdDev(metric),
          min: Math.min(...this.data[metric]),
          max: Math.max(...this.data[metric]),
          p25: this.getPercentile(metric, 25),
          p50: this.getPercentile(metric, 50),
          p75: this.getPercentile(metric, 75)
        };
      }
    });
    return summary;
  }
}

/**
 * GameSimulator
 * Simulates games for balance testing without rendering
 */
export class GameSimulator {
  constructor() {
    this.config = CONFIG;
  }
  
  simulateGame(strategy = 'random') {
    const state = {
      health: CONFIG.PLAYER.MAX_HEALTH || 100,
      score: 0,
      wave: 1,
      linesCleared: 0,
      enemiesKilled: 0,
      startTime: performance.now(),
      duration: 0
    };
    
    let alive = true;
    let frame = 0;
    const maxFrames = 60 * 60 * 5; // 5 minutes max at 60fps
    
    // Wave timing
    let waveTimer = 0;
    const waveDurationFrames = Math.max(60, (CONFIG.WAVE_DURATION_MS || 30000) / (1000 / 60));
    
    while (alive && frame < maxFrames) {
      frame++;
      waveTimer++;
      
      // Simulate line clears (random based on skill)
      if (Math.random() < 0.015) { // ~1 clear per 67 frames
        const lines = Math.random() < 0.08 ? 4 : Math.random() < 0.25 ? 2 : 1;
        state.linesCleared += lines;
        state.score += this.getLineScore(lines);
        
        // Line clears deal damage to enemies (survivors mechanic)
        const damageDealt = lines * (CONFIG.LINE_CLEAR.WEAPON_DAMAGE_BASE || 10);
        // Some enemies killed by line clears
        const killsFromClear = Math.floor(damageDealt / 20);
        state.enemiesKilled += killsFromClear;
      }
      
      // Simulate enemy spawning and damage
      const enemiesThisWave = Math.min(this.getEnemiesForWave(state.wave), 50);
      const spawnChance = Math.min(0.1, enemiesThisWave / waveDurationFrames);
      
      if (Math.random() < spawnChance) {
        // Enemy reaches player and deals damage (only some enemies reach player)
        const enemyReachChance = 0.3; // 30% of spawned enemies reach player
        if (Math.random() < enemyReachChance) {
          const baseDamage = CONFIG.ENEMY.TYPES?.basic?.damage || 5;
          // Use linear scaling instead of exponential
          const damage = baseDamage * (1 + (state.wave - 1) * 0.1);
          state.health -= damage;
        }
        
        // Chance to kill enemy with line clear damage
        if (Math.random() < 0.4) {
          state.enemiesKilled++;
          state.score += (CONFIG.ENEMY.TYPES?.basic?.xp || 10);
        }
      }
      
      // Wave progression
      if (waveTimer >= waveDurationFrames) {
        waveTimer = 0;
        state.wave++;
      }
      
      // Health check
      if (state.health <= 0) {
        alive = false;
      }
    }
    
    state.duration = performance.now() - state.startTime;
    state.frameCount = frame;
    state.survived = alive;
    
    return state;
  }
  
  getLineScore(lines) {
    const scores = CONFIG.LINE_CLEAR.SCORES;
    return scores[Math.min(lines, scores.length - 1)] || 0;
  }
  
  getEnemiesForWave(wave) {
    const baseCount = CONFIG.WAVES.ENEMY_COUNT_BASE;
    const scale = CONFIG.WAVES.ENEMY_COUNT_SCALE;
    // Cap growth to prevent exponential explosion in later waves
    const maxWave = 20;
    const effectiveWave = Math.min(wave, maxWave);
    return Math.floor(baseCount * Math.pow(scale, effectiveWave - 1));
  }
}

// Export for use in other modules
export default GameBalanceTester;
