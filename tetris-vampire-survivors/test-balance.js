/**
 * Simple test runner for GameBalanceTester
 * Run with: node test-balance.js
 */

import { GameBalanceTester, MetricsCollector, GameSimulator } from './src/js/testing/GameBalanceTester.js';
import { CONFIG } from './src/js/config.js';

console.log('Testing GameBalanceTester...\n');

// Test 1: Create tester instance
console.log('Test 1: Creating GameBalanceTester instance...');
const tester = new GameBalanceTester();
console.log('✓ GameBalanceTester created successfully\n');

// Test 2: Test scoring balance
console.log('Test 2: Testing scoring balance...');
const scoringResult = tester.testScoringBalance();
console.log(`  Result: ${scoringResult.passed ? 'PASS' : 'FAIL'}`);
console.log(`  Issues: ${scoringResult.issues.length}`);
console.log(`  Metrics:`, scoringResult.metrics);
console.log('✓ Scoring balance test completed\n');

// Test 3: Test difficulty curve
console.log('Test 3: Testing difficulty curve...');
const difficultyResult = tester.testDifficultyCurve();
console.log(`  Result: ${difficultyResult.passed ? 'PASS' : 'FAIL'}`);
console.log(`  Issues: ${difficultyResult.issues.length}`);
console.log(`  Total scaling: ${difficultyResult.metrics.totalDifficultyScaling?.toFixed(2)}x`);
console.log('✓ Difficulty curve test completed\n');

// Test 4: Test upgrade balance
console.log('Test 4: Testing upgrade balance...');
const upgradeResult = tester.testUpgradeBalance();
console.log(`  Result: ${upgradeResult.passed ? 'PASS' : 'FAIL'}`);
console.log(`  Issues: ${upgradeResult.issues.length}`);
console.log(`  Average power: ${upgradeResult.metrics.averagePowerScore?.toFixed(2)}`);
console.log('✓ Upgrade balance test completed\n');

// Test 5: Test weapon balance
console.log('Test 5: Testing weapon balance...');
const weaponResult = tester.testWeaponBalance();
console.log(`  Result: ${weaponResult.passed ? 'PASS' : 'FAIL'}`);
console.log(`  Issues: ${weaponResult.issues.length}`);
console.log(`  DPS Range: ${weaponResult.metrics.dpsRange?.toFixed(2)}`);
console.log('✓ Weapon balance test completed\n');

// Test 6: Test AI potential
console.log('Test 6: Testing AI potential...');
const aiResult = tester.testAIPotential();
console.log(`  Result: ${aiResult.passed ? 'PASS' : 'FAIL'}`);
console.log(`  Issues: ${aiResult.issues.length}`);
console.log(`  Observation size: ${aiResult.metrics.observationSize}`);
console.log(`  Action size: ${aiResult.metrics.actionSize}`);
console.log('✓ AI potential test completed\n');

// Test 7: Run game simulations
console.log('Test 7: Running game simulations...');
const simulator = new GameSimulator();
const simulations = [];
for (let i = 0; i < 10; i++) {
  simulations.push(simulator.simulateGame());
}
const avgDuration = simulations.reduce((sum, s) => sum + s.duration, 0) / simulations.length;
const avgScore = simulations.reduce((sum, s) => sum + s.score, 0) / simulations.length;
console.log(`  Simulations run: ${simulations.length}`);
console.log(`  Average duration: ${(avgDuration / 1000).toFixed(2)}s`);
console.log(`  Average score: ${avgScore.toFixed(0)}`);
console.log('✓ Game simulations completed\n');

// Test 8: Metrics collector
console.log('Test 8: Testing MetricsCollector...');
const metrics = new MetricsCollector();
simulations.forEach(s => {
  metrics.record('scores', s.score);
  metrics.record('durations', s.duration);
  metrics.record('waves', s.wave);
});
const summary = metrics.getSummary();
console.log(`  Records: ${Object.keys(summary).length} metrics tracked`);
console.log(`  Score avg: ${summary.scores?.average?.toFixed(0) || 'N/A'}`);
console.log('✓ MetricsCollector test completed\n');

// Run full test suite
console.log('Running full test suite...\n');
const fullResults = await tester.runFullTestSuite({ simulationCount: 50 });

console.log('\n' + '='.repeat(60));
console.log('FULL TEST SUITE RESULTS');
console.log('='.repeat(60));
console.log(`Overall Score: ${fullResults.overallScore}/100`);
console.log(`Tests Passed: ${Object.values(fullResults.tests).filter(t => t.passed).length}/${Object.keys(fullResults.tests).length}`);
console.log(`Total Issues: ${Object.values(fullResults.tests).reduce((sum, t) => sum + t.issues.length, 0)}`);

if (fullResults.recommendations.length > 0) {
  console.log('\nRecommendations:');
  fullResults.recommendations.forEach(rec => {
    console.log(`  [${rec.priority}] ${rec.category}: ${rec.suggestion}`);
  });
}

console.log('\n✓ All tests completed successfully!');
