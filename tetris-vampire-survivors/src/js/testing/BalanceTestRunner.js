/**
 * Balance Test Runner
 * Command-line and browser-based runner for game balance tests
 */

import { GameBalanceTester } from './GameBalanceTester.js';
import { CONFIG } from '../config.js';

/**
 * Run balance tests and display results
 */
export async function runBalanceTests(options = {}) {
  console.log('='.repeat(60));
  console.log('TETRIS x VAMPIRE SURVIVORS - GAME BALANCE TEST SUITE');
  console.log('='.repeat(60));
  console.log('');
  
  const tester = new GameBalanceTester();
  const results = await tester.runFullTestSuite(options);
  
  // Display summary
  console.log('\n' + '='.repeat(60));
  console.log('TEST SUMMARY');
  console.log('='.repeat(60));
  console.log(`Overall Score: ${results.overallScore}/100`);
  console.log('');
  
  // Display each test result
  Object.entries(results.tests).forEach(([key, test]) => {
    const status = test.passed ? '✓ PASS' : '✗ FAIL';
    console.log(`[${status}] ${test.name}`);
    
    if (test.issues.length > 0) {
      test.issues.forEach(issue => {
        console.log(`  ⚠ ${issue}`);
      });
    }
    
    // Display key metrics
    const metrics = test.metrics || {};
    const keyMetrics = Object.entries(metrics).slice(0, 3);
    if (keyMetrics.length > 0) {
      console.log('  Metrics:');
      keyMetrics.forEach(([k, v]) => {
        console.log(`    ${k}: ${typeof v === 'number' ? v.toFixed(2) : v}`);
      });
    }
    console.log('');
  });
  
  // Display recommendations
  if (results.recommendations.length > 0) {
    console.log('='.repeat(60));
    console.log('RECOMMENDATIONS');
    console.log('='.repeat(60));
    results.recommendations.forEach(rec => {
      console.log(`[${rec.priority.toUpperCase()}] ${rec.category}: ${rec.suggestion}`);
    });
  }
  
  console.log('\n' + '='.repeat(60));
  console.log('Test completed at', new Date().toLocaleTimeString());
  console.log('='.repeat(60));
  
  return results;
}

/**
 * Run specific balance test
 */
export async function runSpecificTest(testName, options = {}) {
  const tester = new GameBalanceTester();
  
  switch (testName.toLowerCase()) {
    case 'scoring':
      return tester.testScoringBalance();
    case 'difficulty':
      return tester.testDifficultyCurve();
    case 'upgrades':
      return tester.testUpgradeBalance();
    case 'weapons':
      return tester.testWeaponBalance();
    case 'ai':
      return tester.testAIPotential();
    case 'duration':
      return tester.testGameDuration(options.simulationCount || 100);
    default:
      console.error(`Unknown test: ${testName}`);
      return null;
  }
}

/**
 * Compare different configurations
 */
export async function compareConfigurations(configs) {
  console.log('Comparing configurations...\n');
  
  const results = [];
  
  for (const [name, configOverrides] of Object.entries(configs)) {
    console.log(`Testing configuration: ${name}`);
    
    // Apply config overrides (would need to modify CONFIG temporarily)
    const tester = new GameBalanceTester();
    const result = await tester.runFullTestSuite();
    result.configName = name;
    results.push(result);
  }
  
  // Display comparison table
  console.log('\n' + '='.repeat(80));
  console.log('CONFIGURATION COMPARISON');
  console.log('='.repeat(80));
  console.log('Config Name'.padEnd(20) + 'Score'.padEnd(10) + 'Issues'.padEnd(10) + 'Duration (s)');
  console.log('-'.repeat(80));
  
  results.forEach(r => {
    const issues = Object.values(r.tests).reduce((sum, t) => sum + t.issues.length, 0);
    console.log(
      r.configName.padEnd(20) + 
      r.overallScore.toString().padEnd(10) + 
      issues.toString().padEnd(10) + 
      (r.tests.duration?.metrics?.averageDurationSeconds || 'N/A').toFixed(1)
    );
  });
  
  return results;
}

/**
 * Generate balance report HTML
 */
export function generateReport(results) {
  const tester = new GameBalanceTester();
  const html = tester.generateHTMLReport(results);
  
  // Create download
  const blob = new Blob([html], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `balance_report_${Date.now()}.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  
  return html;
}

/**
 * Interactive balance tuning helper
 */
/**
 * BalanceTuner
 * Interactive helper for applying balance test recommendations to game configuration.
 * 
 * This class analyzes test results and generates specific CONFIG parameter changes
 * to address identified balance issues. It maintains a history of applied changes
 * and supports resetting to original values.
 * 
 * @example
 * const tuner = new BalanceTuner();
 * const suggestions = tuner.suggestChanges(testResults);
 * tuner.applySuggestion(suggestions[0]);
 * // Later, reset if needed:
 * tuner.reset();
 */
export class BalanceTuner {
  constructor() {
    // Deep clone original config
    this.originalConfig = JSON.parse(JSON.stringify(CONFIG));
    this.tuningHistory = [];
    this.parameterPaths = this._buildParameterMap();
  }
  
  /**
   * Build a map of common parameter paths for easy access
   */
  _buildParameterMap() {
    return {
      'WAVES.DIFFICULTY_SCALE': ['WAVES', 'DIFFICULTY_SCALE'],
      'WAVES.ENEMY_COUNT_BASE': ['WAVES', 'ENEMY_COUNT_BASE'],
      'WAVES.ENEMY_COUNT_SCALE': ['WAVES', 'ENEMY_COUNT_SCALE'],
      'ENEMY.TYPES.basic.damage': ['ENEMY', 'TYPES', 'basic', 'damage'],
      'ENEMY.TYPES.basic.health': ['ENEMY', 'TYPES', 'basic', 'health'],
      'ENEMY.TYPES.basic.speed': ['ENEMY', 'TYPES', 'basic', 'speed'],
      'ENEMY.TYPES.tank.health': ['ENEMY', 'TYPES', 'tank', 'health'],
      'ENEMY.TYPES.tank.damage': ['ENEMY', 'TYPES', 'tank', 'damage'],
      'ENEMY.TYPES.fast.speed': ['ENEMY', 'TYPES', 'fast', 'speed'],
      'ENEMY.TYPES.fast.health': ['ENEMY', 'TYPES', 'fast', 'health'],
      'ENEMY.TYPES.boss.health': ['ENEMY', 'TYPES', 'boss', 'health'],
      'ENEMY.TYPES.boss.damage': ['ENEMY', 'TYPES', 'boss', 'damage'],
      'PLAYER.MAX_HEALTH': ['PLAYER', 'MAX_HEALTH'],
      'PLAYER.HEALTH_REGEN': ['PLAYER', 'HEALTH_REGEN'],
      'LINE_CLEAR.SCORES': ['LINE_CLEAR', 'SCORES'],
      'LINE_CLEAR.COMBO_MULTIPLIER': ['LINE_CLEAR', 'COMBO_MULTIPLIER'],
      'LINE_CLEAR.WEAPON_DAMAGE_BASE': ['LINE_CLEAR', 'WEAPON_DAMAGE_BASE'],
      'WEAPONS.laser.damage': ['WEAPONS', 'laser', 'damage'],
      'WEAPONS.shield.damage': ['WEAPONS', 'shield', 'damage'],
      'WEAPONS.explosion.damage': ['WEAPONS', 'explosion', 'damage'],
      'WEAPONS.poison.damage': ['WEAPONS', 'poison', 'damage'],
      'WEAPONS.fire.damage': ['WEAPONS', 'fire', 'damage'],
      'WEAPONS.ice.damage': ['WEAPONS', 'ice', 'damage'],
      'WEAPONS.lightning.damage': ['WEAPONS', 'lightning', 'damage'],
      'AI.LEARNING_RATE': ['AI', 'LEARNING_RATE'],
      'AI.GAMMA': ['AI', 'GAMMA'],
      'AI.EPSILON_DECAY': ['AI', 'EPSILON_DECAY'],
      'AI.HIDDEN_LAYERS': ['AI', 'HIDDEN_LAYERS'],
      'AI.BATCH_SIZE': ['AI', 'BATCH_SIZE'],
      'AI.REPLAY_BUFFER_SIZE': ['AI', 'REPLAY_BUFFER_SIZE'],
      'AI.REWARD_LINE_CLEAR': ['AI', 'REWARD_LINE_CLEAR'],
      'AI.REWARD_TETRIS': ['AI', 'REWARD_TETRIS'],
      'AI.REWARD_PENALTY_DEATH': ['AI', 'REWARD_PENALTY_DEATH']
    };
  }
  
  /**
   * Get a nested value from CONFIG using a parameter path
   */
  _getValue(paramPath) {
    const keys = this.parameterPaths[paramPath];
    if (!keys) return undefined;
    
    let value = CONFIG;
    for (const key of keys) {
      if (value === undefined) return undefined;
      value = value[key];
    }
    return value;
  }
  
  /**
   * Set a nested value in CONFIG using a parameter path
   */
  _setValue(paramPath, newValue) {
    const keys = this.parameterPaths[paramPath];
    if (!keys) return false;
    
    let obj = CONFIG;
    for (let i = 0; i < keys.length - 1; i++) {
      if (obj[keys[i]] === undefined) return false;
      obj = obj[keys[i]];
    }
    
    obj[keys[keys.length - 1]] = newValue;
    return true;
  }
  
  /**
   * Analyze test results and generate configuration change suggestions.
   * 
   * Examines each test result category and proposes specific parameter
   * adjustments to address balance issues.
   * 
   * @param {Object} testResults - Full test suite results from GameBalanceTester.runFullTestSuite()
   * @returns {Array<Object>} Array of suggestion objects containing:
   *   - parameter: CONFIG parameter name to adjust
   *   - currentValue: Current value in CONFIG
   *   - suggestedValue: Recommended new value
   *   - reason: Human-readable explanation
   *   - priority: 'high', 'medium', or 'low'
   */
  suggestChanges(testResults) {
    const suggestions = [];
    
    // Analyze scoring balance
    if (testResults.tests?.scoring) {
      const scoring = testResults.tests.scoring;
      if (scoring.metrics?.tetrisMultiplier < 1.5) {
        const currentScores = this._getValue('LINE_CLEAR.SCORES');
        suggestions.push({
          parameter: 'LINE_CLEAR.SCORES',
          currentValue: [...currentScores],
          suggestedValue: [0, 100, 300, 550, 1000],
          reason: 'Increase Tetris bonus (4-line clear) to incentivize strategic play',
          priority: 'medium',
          category: 'scoring'
        });
      }
    }
    
    // Analyze difficulty curve
    if (testResults.tests?.difficulty) {
      const difficulty = testResults.tests.difficulty;
      const totalScaling = difficulty.metrics?.totalDifficultyScaling;
      
      if (totalScaling > 100) {
        suggestions.push({
          parameter: 'WAVES.DIFFICULTY_SCALE',
          currentValue: this._getValue('WAVES.DIFFICULTY_SCALE'),
          suggestedValue: 1.1,
          reason: `Difficulty scaling too aggressive (${totalScaling.toFixed(0)}x over 20 waves). Reduce to 1.1 for smoother progression.`,
          priority: 'high',
          category: 'difficulty'
        });
      } else if (totalScaling < 5) {
        suggestions.push({
          parameter: 'WAVES.DIFFICULTY_SCALE',
          currentValue: this._getValue('WAVES.DIFFICULTY_SCALE'),
          suggestedValue: 1.3,
          reason: 'Difficulty scaling too slow. Increase to 1.3 for better challenge progression.',
          priority: 'medium',
          category: 'difficulty'
        });
      }
      
      // Check enemy count scaling
      if (difficulty.metrics?.difficultyPerWave > 5) {
        suggestions.push({
          parameter: 'WAVES.ENEMY_COUNT_SCALE',
          currentValue: this._getValue('WAVES.ENEMY_COUNT_SCALE'),
          suggestedValue: 1.2,
          reason: 'Enemy count scaling too high. Reduce to prevent overwhelming spawn rates.',
          priority: 'medium',
          category: 'difficulty'
        });
      }
    }
    
    // Analyze weapon balance
    if (testResults.tests?.weapons) {
      const weapons = testResults.tests.weapons;
      if (weapons.metrics?.dpsRatio > 3) {
        suggestions.push({
          parameter: 'WEAPONS.lightning.damage',
          currentValue: this._getValue('WEAPONS.lightning.damage'),
          suggestedValue: 15,
          reason: 'Lightning weapon DPS too high relative to others. Reduce for balance.',
          priority: 'medium',
          category: 'weapons'
        });
        
        suggestions.push({
          parameter: 'WEAPONS.shield.damage',
          currentValue: this._getValue('WEAPONS.shield.damage'),
          suggestedValue: 8,
          reason: 'Shield weapon DPS too low. Increase to match other weapons.',
          priority: 'medium',
          category: 'weapons'
        });
      }
    }
    
    // Analyze AI potential
    if (testResults.tests?.aiPotential) {
      const ai = testResults.tests.aiPotential;
      
      if (ai.metrics?.logStateSpace > 50) {
        suggestions.push({
          parameter: 'AI.HIDDEN_LAYERS',
          currentValue: [...this._getValue('AI.HIDDEN_LAYERS')],
          suggestedValue: [512, 256, 128],
          reason: 'Large state space requires larger network for effective learning.',
          priority: 'high',
          category: 'ai'
        });
      }
      
      if (ai.metrics?.rewardRatio > 10) {
        suggestions.push({
          parameter: 'AI.REWARD_PENALTY_DEATH',
          currentValue: this._getValue('AI.REWARD_PENALTY_DEATH'),
          suggestedValue: -5.0,
          reason: 'Death penalty too strong relative to positive rewards. Reduce to encourage exploration.',
          priority: 'medium',
          category: 'ai'
        });
      }
    }
    
    // Analyze game duration
    if (testResults.tests?.duration) {
      const duration = testResults.tests.duration;
      const avgSeconds = parseFloat(duration.metrics?.averageDurationSeconds || 0);
      
      if (avgSeconds < 30) {
        suggestions.push({
          parameter: 'PLAYER.MAX_HEALTH',
          currentValue: this._getValue('PLAYER.MAX_HEALTH'),
          suggestedValue: 150,
          reason: `Average game too short (${avgSeconds.toFixed(1)}s). Increase health for longer games.`,
          priority: 'high',
          category: 'survival'
        });
        
        suggestions.push({
          parameter: 'ENEMY.TYPES.basic.damage',
          currentValue: this._getValue('ENEMY.TYPES.basic.damage'),
          suggestedValue: 3,
          reason: 'Reduce basic enemy damage to extend early game duration.',
          priority: 'medium',
          category: 'survival'
        });
      } else if (avgSeconds > 300) {
        suggestions.push({
          parameter: 'WAVES.ENEMY_COUNT_BASE',
          currentValue: this._getValue('WAVES.ENEMY_COUNT_BASE'),
          suggestedValue: 8,
          reason: `Average game too long (${avgSeconds.toFixed(0)}s). Increase base enemies for faster pace.`,
          priority: 'low',
          category: 'pacing'
        });
      }
    }
    
    // Sort by priority
    const priorityOrder = { high: 0, medium: 1, low: 2 };
    suggestions.sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority]);
    
    return suggestions;
  }
  
  /**
   * Apply a tuning suggestion to CONFIG
   * @param {Object} suggestion - Suggestion object from suggestChanges()
   * @returns {boolean} Whether the change was applied successfully
   */
  applySuggestion(suggestion) {
    const success = this._setValue(suggestion.parameter, suggestion.suggestedValue);
    
    if (success) {
      this.tuningHistory.push({
        timestamp: Date.now(),
        parameter: suggestion.parameter,
        oldValue: suggestion.currentValue,
        newValue: suggestion.suggestedValue,
        reason: suggestion.reason,
        category: suggestion.category
      });
      console.log(`✓ Applied: ${suggestion.parameter} = ${JSON.stringify(suggestion.suggestedValue)}`);
    } else {
      console.error(`✗ Failed to apply: ${suggestion.parameter}`);
    }
    
    return success;
  }
  
  /**
   * Apply all suggestions from test results
   * @param {Array} suggestions - Array of suggestions from suggestChanges()
   * @returns {Object} Summary of applied changes
   */
  applyAllSuggestions(suggestions) {
    const results = {
      applied: 0,
      failed: 0,
      details: []
    };
    
    suggestions.forEach(suggestion => {
      const success = this.applySuggestion(suggestion);
      if (success) {
        results.applied++;
      } else {
        results.failed++;
      }
      results.details.push({
        parameter: suggestion.parameter,
        success,
        priority: suggestion.priority
      });
    });
    
    console.log(`\nApplied ${results.applied}/${suggestions.length} suggestions`);
    return results;
  }
  
  /**
   * Get the current value of a parameter
   */
  getParameter(paramPath) {
    return this._getValue(paramPath);
  }
  
  /**
   * Manually set a parameter value
   */
  setParameter(paramPath, value) {
    return this._setValue(paramPath, value);
  }
  
  /**
   * Get tuning history
   */
  getHistory() {
    return [...this.tuningHistory];
  }
  
  /**
   * Get the last N tuning changes
   */
  getRecentHistory(count = 5) {
    return this.tuningHistory.slice(-count);
  }
  
  /**
   * Undo the last tuning change
   */
  undoLastChange() {
    if (this.tuningHistory.length === 0) {
      console.log('No changes to undo');
      return false;
    }
    
    const lastChange = this.tuningHistory.pop();
    this._setValue(lastChange.parameter, lastChange.oldValue);
    console.log(`✓ Undid: ${lastChange.parameter} = ${JSON.stringify(lastChange.oldValue)}`);
    return true;
  }
  
  /**
   * Reset to original config
   */
  reset() {
    // Deep restore original config
    Object.keys(this.originalConfig).forEach(key => {
      CONFIG[key] = JSON.parse(JSON.stringify(this.originalConfig[key]));
    });
    this.tuningHistory = [];
    console.log('✓ Configuration reset to original values');
  }
  
  /**
   * Export current config as JSON
   */
  exportConfig() {
    const configJson = JSON.stringify(CONFIG, null, 2);
    const blob = new Blob([configJson], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `config_tuned_${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
  
  /**
   * Generate a tuning report
   */
  generateTuningReport() {
    if (this.tuningHistory.length === 0) {
      return 'No tuning changes have been applied.';
    }
    
    let report = '# Balance Tuning Report\n\n';
    report += `Generated: ${new Date().toLocaleString()}\n`;
    report += `Total Changes: ${this.tuningHistory.length}\n\n`;
    
    report += '## Applied Changes\n\n';
    this.tuningHistory.forEach((change, i) => {
      report += `### ${i + 1}. ${change.parameter}\n`;
      report += `- **Category:** ${change.category}\n`;
      report += `- **Old Value:** \`${JSON.stringify(change.oldValue)}\`\n`;
      report += `- **New Value:** \`${JSON.stringify(change.newValue)}\`\n`;
      report += `- **Reason:** ${change.reason}\n`;
      report += `- **Applied:** ${new Date(change.timestamp).toLocaleString()}\n\n`;
    });
    
    return report;
  }
}

// Export for use in other modules
export default {
  runBalanceTests,
  runSpecificTest,
  compareConfigurations,
  generateReport,
  BalanceTuner
};
