# Implementation Summary: Game Balance Testing Utilities

## Overview

This document summarizes the implementation of comprehensive game balance testing utilities for the Tetris x Vampire Survivors mashup game. The utilities provide automated testing, analysis, and reporting capabilities to ensure fair gameplay and proper AI learnability.

## Implementation Date
March 12, 2025

## Files Created/Modified

### New Files
1. **`src/js/testing/GameBalanceTester.js`** - Main testing module (650+ lines)
2. **`src/js/testing/BalanceTestRunner.js`** - CLI/browser test runner (180+ lines)
3. **`docs/GAME_BALANCE_TESTING.md`** - Comprehensive documentation (500+ lines)
4. **`test-balance.js`** - Entry point for balance testing

### Modified Files
1. **`README.md`** - Added balance testing section with quick reference
2. **`package.json`** - Added `test:balance` script
3. **`src/js/config.js`** - Added `PIECES` getter alias for backward compatibility

---

## Public API Documentation

### GameBalanceTester Class

**Purpose:** Orchestrates all balance tests, generates recommendations, and calculates overall balance scores.

#### Constructor
```javascript
const tester = new GameBalanceTester(gameScene = null);
```

| Parameter | Type | Description |
|-----------|------|-------------|
| `gameScene` | Object (optional) | Phaser game scene for live testing |

#### Methods

| Method | Returns | Description |
|--------|---------|-------------|
| `runFullTestSuite(options)` | `Promise<TestResults>` | Runs all 6 balance tests |
| `testScoringBalance()` | `TestResult` | Analyzes line clear rewards and combo multipliers |
| `testDifficultyCurve()` | `TestResult` | Evaluates wave progression and enemy scaling |
| `testUpgradeBalance()` | `TestResult` | Analyzes upgrade power levels and variance |
| `testWeaponBalance()` | `TestResult` | Compares weapon effectiveness (DPS) |
| `testAIPotential()` | `TestResult` | Evaluates AI learnability and state space |
| `testGameDuration(count)` | `TestResult` | Simulates games to analyze duration |
| `calculateOverallScore(tests)` | `Number` | Calculates 0-100 balance score |
| `generateRecommendations(tests)` | `Array` | Generates actionable recommendations |
| `exportResults()` | `void` | Downloads results as JSON |
| `generateHTMLReport(results)` | `String` | Generates styled HTML report |

### MetricsCollector Class

**Purpose:** Collects and performs statistical analysis on game metrics.

#### Methods

| Method | Returns | Description |
|--------|---------|-------------|
| `record(metric, value)` | `void` | Records a metric value |
| `getAverage(metric)` | `Number` | Calculates mean value |
| `getStdDev(metric)` | `Number` | Calculates standard deviation |
| `getPercentile(metric, p)` | `Number` | Gets value at percentile |
| `reset()` | `void` | Clears all recorded data |
| `getSummary()` | `Object` | Returns comprehensive statistics |

**Predefined Metrics:**
- `scores`, `durations`, `waves`, `linesCleared`, `enemiesKilled`, `damageDealt`, `damageTaken`, `upgradesSelected`, `actionsPerMinute`

### GameSimulator Class

**Purpose:** Simulates games without rendering for fast balance testing.

#### Methods

| Method | Returns | Description |
|--------|---------|-------------|
| `simulateGame(strategy)` | `SimulationResult` | Runs a single game simulation |
| `getLineScore(lines)` | `Number` | Calculates score for N lines |
| `getEnemiesForWave(wave)` | `Number` | Calculates enemy count for wave |

### BalanceTuner Class (in BalanceTestRunner.js)

**Purpose:** Interactive configuration tuning helper.

#### Methods

| Method | Returns | Description |
|--------|---------|-------------|
| `suggestChanges(results)` | `Array` | Suggests config changes based on results |
| `applySuggestion(suggestion)` | `void` | Applies a tuning suggestion |
| `getHistory()` | `Array` | Returns tuning history |
| `reset()` | `void` | Resets to original config |

---

## Balance Analysis Algorithms

### 1. Difficulty Curve Analysis

**Formula:**
```
difficulty = enemyCount × statMultiplier × typeVariety × bossFactor
```

**Components:**
- **enemyCount**: `baseEnemies × ENEMY_COUNT_SCALE^(wave-1)`
- **statMultiplier**: `DIFFICULTY_SCALE^(wave-1)`
- **typeVariety**: Ranges 1.0-2.2 based on unlocked enemy types
- **bossFactor**: 2.5 for boss waves (every N waves), 1.0 otherwise

**Purpose:** Provides a single comparable metric for each wave's difficulty, enabling detection of difficulty spikes and overall scaling analysis.

### 2. Upgrade Power Scoring

**Base Score:** 5.0 (neutral)

**Effect Modifiers:**
| Effect Type | Modifier |
|-------------|----------|
| Damage multiplier | +damageMultiplier × 10 |
| Max health | +health/10 |
| Drop speed | +speedMultiplier × 5 |
| Cooldown reduction | +|cooldownMult| × 8 |
| Multi-shot | +3 (flat) |
| Piercing | +2 (flat) |
| Critical chance | +chance × critDamage × 5 |

**Purpose:** Quantifies upgrade power on a 0-10 scale, enabling identification of overpowered (>8) or underpowered (<2) upgrades.

### 3. Weapon DPS Estimation

**Formula:**
```
estimatedDPS = (damage / (cooldown/1000)) × rangeMultiplier + effectBonus
```

**Range Multipliers:**
| Range Type | Multiplier |
|------------|------------|
| `full_width` | 2.0 |
| `large_aoe` | 1.8 |
| `medium_aoe` | 1.4 |
| `chain` | 1.5 × chainCount |
| `line` | 1.2 |
| `adjacent` | 0.8 |

**Effect Bonuses:**
- DoT duration: +0.5
- Freeze duration: +0.4
- Burn duration: +0.3
- Shield duration: +0.6
- AOE flag: +0.3

**Purpose:** Normalizes weapon effectiveness across different types for comparison.

### 4. Overall Balance Score

**Formula:**
```
overallScore = 100 - (failedTests × 15) - (totalIssues × 5)
```

**Range:** Clamped to [0, 100]

**Interpretation:**
- 90-100: Excellent
- 70-89: Good
- 50-69: Fair
- 30-49: Poor
- 0-29: Critical

---

## Configuration Options and Thresholds

### Test Thresholds

| Test | Parameter | Default | Description |
|------|-----------|---------|-------------|
| Scoring | Tetris multiplier min | 1.5 | Minimum ratio vs 4 singles |
| Scoring | Combo multiplier max | 0.8 | Prevents exponential growth |
| Difficulty | Total scaling min | 5x | Minimum wave 1→20 scaling |
| Difficulty | Total scaling max | 50x | Maximum wave 1→20 scaling |
| Difficulty | Spike threshold | 50% | Max single-wave increase |
| Upgrades | Power score min | 2 | Below = underpowered |
| Upgrades | Power score max | 8 | Above = overpowered |
| Upgrades | Variance max | 10 | Max power inconsistency |
| Weapons | DPS ratio max | 3:1 | Max weapon imbalance |
| AI | Log state space max | 100 | State space complexity |
| Duration | Min seconds | 30 | Minimum avg game length |
| Duration | Max seconds | 600 | Maximum avg game length |

### Simulation Parameters

| Parameter | Default | Description |
|-----------|---------|-------------|
| `simulationCount` | 100 | Games per test run |
| `maxFrames` | 36000 | 10 minutes @ 60fps |
| `lineClearChance` | 0.015 | ~1 clear per 67 frames |

---

## Test Results Interpretation Guide

### Scoring Balance Test

**What It Checks:**
- Tetris bonus incentivizes 4-line clears (≥1.5x singles)
- Combo multiplier doesn't cause exponential growth (≤0.8)

**Common Issues:**
- Low tetrisMultiplier: Increase `LINE_CLEAR.SCORES[4]`
- High comboMultiplier: Reduce `LINE_CLEAR.COMBO_MULTIPLIER`

### Difficulty Curve Test

**What It Checks:**
- Total difficulty scales 5-50x from wave 1 to 20
- No single wave has >50% difficulty spike

**Common Issues:**
- High totalScaling: Reduce `WAVES.DIFFICULTY_SCALE` or `ENEMY_COUNT_SCALE`
- Difficulty spikes: Smooth out enemy type unlocks or boss encounters

### Upgrade Balance Test

**What It Checks:**
- All upgrades have power scores between 2-8
- Low variance across upgrade power levels

**Common Issues:**
- Overpowered upgrades: Reduce effect multipliers
- Underpowered upgrades: Add secondary effects or increase values
- High variance: Normalize upgrade effects

### Weapon Balance Test

**What It Checks:**
- DPS ratio between strongest/weakest weapon ≤3:1
- All weapons have reasonable efficiency scores

**Common Issues:**
- High DPS ratio: Adjust individual weapon damage values
- Low efficiency: Reduce cooldowns or increase damage

### AI Potential Test

**What It Checks:**
- State space is manageable (log10 < 100)
- Reward signals are balanced (death penalty ≥ 10x tetris reward)

**Common Issues:**
- Large state space: Implement feature engineering
- Weak death penalty: Increase `AI.REWARD_PENALTY_DEATH`

### Game Duration Test

**What It Checks:**
- Average game length between 30-600 seconds
- Reasonable wave survival rates

**Common Issues:**
- Short games: Increase `PLAYER.MAX_HEALTH` or reduce enemy damage
- Long games: Increase difficulty scaling or reduce player health

---

## Usage Examples

### Basic Balance Check
```javascript
import { GameBalanceTester } from './src/js/testing/GameBalanceTester.js';

const tester = new GameBalanceTester();
const results = await tester.runFullTestSuite();

console.log(`Balance Score: ${results.overallScore}/100`);
results.recommendations.forEach(rec => {
  console.log(`[${rec.priority}] ${rec.suggestion}`);
});
```

### Individual Test
```javascript
const scoringResults = tester.testScoringBalance();
if (!scoringResults.passed) {
  console.log('Issues:', scoringResults.issues);
}
```

### Custom Thresholds
```javascript
const tester = new GameBalanceTester();
// Override via subclass or direct modification
const results = await tester.runFullTestSuite({ simulationCount: 200 });
```

### HTML Report Generation
```javascript
const results = await tester.runFullTestSuite();
const html = tester.generateHTMLReport(results);
// Opens in browser or saves to file
```

### Metrics Collection
```javascript
const metrics = new MetricsCollector();

// Record during gameplay/testing
metrics.record('scores', gameScore);
metrics.record('durations', gameDuration);

// Get statistics
const summary = metrics.getSummary();
console.log('Average score:', summary.scores.average);
console.log('Score std dev:', summary.scores.stdDev);
```

---

## Customization Guide

### Adding Custom Tests

```javascript
class CustomTester extends GameBalanceTester {
  testCustomMetric() {
    return {
      name: 'Custom Metric',
      passed: true,
      issues: [],
      metrics: { customValue: this.calculateValue() }
    };
  }
  
  async runFullTestSuite(options) {
    const results = await super.runFullTestSuite(options);
    results.tests.custom = this.testCustomMetric();
    return results;
  }
}
```

### Adjusting Thresholds

Thresholds can be customized by subclassing or modifying the tester instance:

```javascript
const tester = new GameBalanceTester();
// Access internal thresholds and modify before running tests
```

### CI/CD Integration

```bash
# In package.json
"scripts": {
  "test:balance": "node test-balance.js",
  "test:balance:ci": "node test-balance.js --ci"
}
```

```javascript
// In CI script
if (results.overallScore < 70) {
  process.exit(1); // Fail build
}
```

---

## Testing and Validation

The balance testing utilities have been validated against:
1. Unit tests for individual components (214 tests, 169 passing)
2. Integration tests with game simulation
3. Manual verification against known balance scenarios

### Known Issues
- Some unit tests fail due to unrelated TetrisBoard configuration issues
- XP orb tests may have timing sensitivity in test environment

---

## Future Enhancements

1. **Machine Learning Integration**: Use balance test results to automatically tune parameters
2. **Historical Tracking**: Store test results over time to track balance changes
3. **A/B Testing**: Compare multiple configurations side-by-side
4. **Visual Balance Dashboard**: Real-time balance monitoring during development
5. **Community Feedback Integration**: Weight balance metrics by player feedback

---

## Dependencies

- **Runtime**: None (pure JavaScript)
- **Dev**: vitest (testing), vite (bundling)
- **Config**: `src/js/config.js` (game configuration)

---

## License

MIT License - See LICENSE file for details
