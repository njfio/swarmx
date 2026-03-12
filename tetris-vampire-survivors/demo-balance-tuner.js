/**
 * Balance Tuner Demo
 * Demonstrates the BalanceTuner workflow: test, analyze, tune, and verify
 */

import { GameBalanceTester, MetricsCollector, GameSimulator } from './src/js/testing/GameBalanceTester.js';
import { runBalanceTests, BalanceTuner } from './src/js/testing/BalanceTestRunner.js';
import { CONFIG } from './src/js/config.js';

console.log('╔══════════════════════════════════════════════════════════════╗');
console.log('║     TETRIS x VAMPIRE SURVIVORS - BALANCE TUNER DEMO        ║');
console.log('╚══════════════════════════════════════════════════════════════╝\n');

// Step 1: Run initial balance tests
console.log('━'.repeat(60));
console.log('STEP 1: Running Initial Balance Tests');
console.log('━'.repeat(60));

const tester = new GameBalanceTester();
const initialResults = await tester.runFullTestSuite({ simulationCount: 20 });

console.log(`\nInitial Overall Score: ${initialResults.overallScore}/100`);
console.log(`Tests Passed: ${Object.values(initialResults.tests).filter(t => t.passed).length}/${Object.keys(initialResults.tests).length}`);

// Step 2: Initialize tuner and get suggestions
console.log('\n' + '━'.repeat(60));
console.log('STEP 2: Analyzing Results & Generating Tuning Suggestions');
console.log('━'.repeat(60));

const tuner = new BalanceTuner();
const suggestions = tuner.suggestChanges(initialResults);

console.log(`\nGenerated ${suggestions.length} tuning suggestions:\n`);

suggestions.forEach((s, i) => {
  const priorityIcon = s.priority === 'high' ? '🔴' : s.priority === 'medium' ? '🟡' : '🟢';
  console.log(`${priorityIcon} ${i + 1}. ${s.parameter}`);
  console.log(`   Current: ${JSON.stringify(s.currentValue)}`);
  console.log(`   Suggested: ${JSON.stringify(s.suggestedValue)}`);
  console.log(`   Reason: ${s.reason}\n`);
});

// Step 3: Apply high-priority suggestions
console.log('━'.repeat(60));
console.log('STEP 3: Applying High-Priority Tuning Changes');
console.log('━'.repeat(60));

const highPrioritySuggestions = suggestions.filter(s => s.priority === 'high');
console.log(`\nApplying ${highPrioritySuggestions.length} high-priority changes...\n`);

const applyResults = tuner.applyAllSuggestions(highPrioritySuggestions);

console.log('\nTuning History:');
tuner.getHistory().forEach((change, i) => {
  console.log(`  ${i + 1}. ${change.parameter}: ${JSON.stringify(change.oldValue)} → ${JSON.stringify(change.newValue)}`);
});

// Step 4: Demonstrate individual parameter access
console.log('\n' + '━'.repeat(60));
console.log('STEP 4: Parameter Access Examples');
console.log('━'.repeat(60));

console.log('\nCurrent parameter values:');
console.log(`  PLAYER.MAX_HEALTH: ${tuner.getParameter('PLAYER.MAX_HEALTH')}`);
console.log(`  WAVES.DIFFICULTY_SCALE: ${tuner.getParameter('WAVES.DIFFICULTY_SCALE')}`);
console.log(`  AI.LEARNING_RATE: ${tuner.getParameter('AI.LEARNING_RATE')}`);

// Step 5: Manual parameter tuning
console.log('\n' + '━'.repeat(60));
console.log('STEP 5: Manual Parameter Tuning');
console.log('━'.repeat(60));

console.log('\nManually adjusting player health for testing...');
const oldHealth = tuner.getParameter('PLAYER.MAX_HEALTH');
tuner.setParameter('PLAYER.MAX_HEALTH', 150);
console.log(`  PLAYER.MAX_HEALTH: ${oldHealth} → ${tuner.getParameter('PLAYER.MAX_HEALTH')}`);

// Step 6: Demonstrate undo functionality
console.log('\n' + '━'.repeat(60));
console.log('STEP 6: Undo Last Change');
console.log('━'.repeat(60));

console.log('\nUndoing last change...');
tuner.undoLastChange();
console.log(`  PLAYER.MAX_HEALTH restored to: ${tuner.getParameter('PLAYER.MAX_HEALTH')}`);

// Step 7: Show metrics collector capabilities
console.log('\n' + '━'.repeat(60));
console.log('STEP 7: Metrics Collection Demo');
console.log('━'.repeat(60));

const metrics = new MetricsCollector();
const simulator = new GameSimulator();

console.log('\nRunning 30 game simulations for metrics collection...');
for (let i = 0; i < 30; i++) {
  const sim = simulator.simulateGame();
  metrics.record('scores', sim.score);
  metrics.record('durations', sim.duration);
  metrics.record('waves', sim.wave);
  metrics.record('linesCleared', sim.linesCleared);
}

const summary = metrics.getSummary();
console.log('\nCollected Metrics Summary:');
Object.entries(summary).forEach(([key, stats]) => {
  console.log(`  ${key}:`);
  console.log(`    Average: ${stats.average.toFixed(1)}`);
  console.log(`    Min/Max: ${stats.min.toFixed(1)} / ${stats.max.toFixed(1)}`);
  console.log(`    Std Dev: ${stats.stdDev.toFixed(1)}`);
});

// Step 8: Generate tuning report
console.log('\n' + '━'.repeat(60));
console.log('STEP 8: Tuning Report');
console.log('━'.repeat(60));

const report = tuner.generateTuningReport();
console.log('\n' + report);

// Step 9: Reset demonstration
console.log('━'.repeat(60));
console.log('STEP 9: Reset to Original Configuration');
console.log('━'.repeat(60));

console.log('\nCurrent PLAYER.MAX_HEALTH:', tuner.getParameter('PLAYER.MAX_HEALTH'));
console.log('Resetting configuration...');
tuner.reset();
console.log('PLAYER.MAX_HEALTH after reset:', tuner.getParameter('PLAYER.MAX_HEALTH'));

// Final summary
console.log('\n' + '═'.repeat(60));
console.log('DEMO COMPLETE - Summary of Balance Testing Utilities');
console.log('═'.repeat(60));
console.log(`
Available Classes:
  ✓ GameBalanceTester   - Run comprehensive balance test suites
  ✓ MetricsCollector    - Collect and analyze game metrics
  ✓ GameSimulator       - Simulate games without rendering
  ✓ BalanceTuner        - Interactive tuning with suggestions

Key Features:
  ✓ Automated balance analysis across multiple dimensions
  ✓ Intelligent tuning suggestions based on test results
  ✓ Safe parameter modification with undo support
  ✓ Detailed metrics collection and statistical analysis
  ✓ Export capabilities for reports and configurations

Usage:
  import { GameBalanceTester, BalanceTuner } from './testing/BalanceTestRunner.js';
  
  const tester = new GameBalanceTester();
  const results = await tester.runFullTestSuite();
  
  const tuner = new BalanceTuner();
  const suggestions = tuner.suggestChanges(results);
  tuner.applyAllSuggestions(suggestions.filter(s => s.priority === 'high'));
`);

console.log('✓ Balance testing utilities are fully functional!\n');
