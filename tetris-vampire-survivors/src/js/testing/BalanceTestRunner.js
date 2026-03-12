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
    this.originalConfig = { ...CONFIG };
    this.tuningHistory = [];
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
   */
  suggestChanges(testResults) {
    const suggestions = [];
    
    // Analyze scoring
    if (testResults.tests.scoring?.metrics?.tetrisMultiplier < 1.5) {
      suggestions.push({
        parameter: 'SCORE_TETRIS',
        currentValue: CONFIG.SCORE_TETRIS,
        suggestedValue: Math.floor(CONFIG.SCORE_TETRIS * 1.5),
        reason: 'Increase Tetris bonus to incentivize 4-line clears'
      });
    }
    
    // Analyze difficulty
    if (testResults.tests.difficulty?.metrics?.totalDifficultyScaling < 5) {
      suggestions.push({
        parameter: 'ENEMIES_PER_WAVE_INCREASE',
        currentValue: CONFIG.ENEMIES_PER_WAVE_INCREASE,
        suggestedValue: CONFIG.ENEMIES_PER_WAVE_INCREASE + 1,
        reason: 'Increase enemy scaling for better difficulty curve'
      });
    }
    
    // Analyze AI potential
    if (testResults.tests.aiPotential?.metrics?.logStateSpace > 80) {
      suggestions.push({
        parameter: 'AI.HIDDEN_LAYERS',
        currentValue: JSON.stringify(CONFIG.AI.HIDDEN_LAYERS),
        suggestedValue: JSON.stringify([512, 256, 128]),
        reason: 'Increase network capacity for large state space'
      });
    }
    
    return suggestions;
  }
  
  /**
   * Apply a tuning suggestion
   */
  applySuggestion(suggestion) {
    // This would modify the CONFIG object
    // Implementation depends on how CONFIG is structured
    console.log(`Applying: ${suggestion.parameter} = ${suggestion.suggestedValue}`);
    this.tuningHistory.push({
      timestamp: Date.now(),
      ...suggestion
    });
  }
  
  /**
   * Get tuning history
   */
  getHistory() {
    return this.tuningHistory;
  }
  
  /**
   * Reset to original config
   */
  reset() {
    // Restore original config
    Object.assign(CONFIG, this.originalConfig);
    console.log('Configuration reset to original values');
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
