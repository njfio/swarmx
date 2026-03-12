# Game Balance Testing Utilities Documentation

## Overview

The game balance testing utilities provide comprehensive tools for analyzing and tuning the game's balance parameters. These utilities help ensure fair gameplay, proper difficulty progression, and AI learnability.

## Table of Contents

1. [Quick Start](#quick-start)
2. [Architecture](#architecture)
3. [Public API Reference](#public-api-reference)
4. [Configuration Options](#configuration-options)
5. [Balance Analysis Algorithms](#balance-analysis-algorithms)
6. [Interpreting Test Results](#interpreting-test-results)
7. [Customization Guide](#customization-guide)
8. [Troubleshooting](#troubleshooting)

---

## Quick Start

### Running Balance Tests

```bash
# Run full test suite
npm run test:balance

# Or import directly in JavaScript
import { GameBalanceTester } from './src/js/testing/GameBalanceTester.js';

const tester = new GameBalanceTester();
const results = await tester.runFullTestSuite();
```

### Basic Example

```javascript
import { GameBalanceTester, MetricsCollector, GameSimulator } from './src/js/testing/GameBalanceTester.js';

// Create tester instance
const tester = new GameBalanceTester();

// Run individual tests
const scoringResults = tester.testScoringBalance();
const difficultyResults = tester.testDifficultyCurve();

// Run full suite
const fullResults = await tester.runFullTestSuite({ simulationCount: 100 });

// Generate HTML report
tester.generateHTMLReport(fullResults);
```

---

## Architecture

The balance testing system consists of three main components:

```
┌─────────────────────────────────────────────────────────────┐
│                    GameBalanceTester                         │
├─────────────────────────────────────────────────────────────┤
│  • Orchestrates all balance tests                           │
│  • Generates recommendations                                │
│  • Calculates overall balance score                         │
├─────────────────────────────────────────────────────────────┤
│                    MetricsCollector                          │
│  • Records game metrics during testing                      │
│  • Provides statistical analysis (avg, std dev, percentiles)│
├─────────────────────────────────────────────────────────────┤
│                    GameSimulator                             │
│  • Simulates games without rendering                        │
│  • Tests different play strategies                          │
│  • Estimates game duration and outcomes                     │
└─────────────────────────────────────────────────────────────┘
```

---

## Public API Reference

### GameBalanceTester

The main class for running balance tests.

#### Constructor

```javascript
const tester = new GameBalanceTester(gameScene = null);
```

**Parameters:**
| Parameter | Type | Description |
|-----------|------|-------------|
| `gameScene` | Object (optional) | Phaser game scene instance for live testing |

#### Methods

##### `runFullTestSuite(options)`

Runs all balance tests and returns comprehensive results.

```javascript
const results = await tester.runFullTestSuite({ simulationCount: 100 });
```

**Parameters:**
| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `options.simulationCount` | Number | 100 | Number of game simulations to run |

**Returns:** `Promise<TestResults>`

```javascript
{
  timestamp: Number,
  config: Object,        // Sanitized config snapshot
  tests: {
    scoring: TestResult,
    difficulty: TestResult,
    upgrades: TestResult,
    weapons: TestResult,
    aiPotential: TestResult,
    duration: TestResult
  },
  overallScore: Number,  // 0-100
  recommendations: Array
}
```

##### `testScoringBalance()`

Analyzes the scoring system for balance issues.

```javascript
const result = tester.testScoringBalance();
```

**Returns:** `TestResult`

**Metrics Provided:**
- `tetrisMultiplier`: Ratio of tetris score vs 4 singles
- `singleScore`, `doubleScore`, `tripleScore`, `tetrisScore`: Individual scores
- `comboMultiplier`: Combo bonus multiplier
- `theoreticalMaxScorePerMinute`: Maximum possible score rate

**Thresholds:**
- Tetris multiplier should be ≥ 1.5 (incentivizes clearing 4 lines)
- Combo multiplier should be ≤ 0.8 (prevents exponential growth)

##### `testDifficultyCurve()`

Evaluates wave progression and enemy scaling.

```javascript
const result = tester.testDifficultyCurve();
```

**Returns:** `TestResult` with `waveAnalysis` array

**Metrics Provided:**
- `totalDifficultyScaling`: Total difficulty increase from wave 1 to 20
- `difficultyPerWave`: Average scaling per wave
- `waveAnalysis`: Detailed breakdown per wave

**Thresholds:**
- Total scaling should be 5x-50x (too low = boring, too high = impossible)
- No single wave should have >50% difficulty spike

##### `testUpgradeBalance()`

Analyzes upgrade power levels and variance.

```javascript
const result = tester.testUpgradeBalance();
```

**Returns:** `TestResult` with `upgradeAnalysis` array

**Metrics Provided:**
- `averagePowerScore`: Mean power rating across upgrades
- `powerVariance`: Statistical variance of power scores
- `powerStdDev`: Standard deviation
- `upgradeCount`: Number of upgrades analyzed

**Thresholds:**
- Power score should be 2-8 (below 2 = useless, above 8 = overpowered)
- Variance should be ≤ 10 (consistent balance)

##### `testWeaponBalance()`

Compares weapon effectiveness.

```javascript
const result = tester.testWeaponBalance();
```

**Returns:** `TestResult` with `weaponAnalysis` array

**Metrics Provided:**
- `averageDPS`: Mean damage per second
- `dpsRange`: Difference between max and min DPS
- `dpsRatio`: Ratio of strongest to weakest weapon
- `weaponCount`: Number of weapons

**Thresholds:**
- DPS ratio should be ≤ 3:1 (no weapon should be 3x stronger than weakest)

##### `testAIPotential()`

Evaluates AI learnability and state space.

```javascript
const result = tester.testAIPotential();
```

**Returns:** `TestResult`

**Metrics Provided:**
- `observationSize`: Size of state vector
- `actionSize`: Number of discrete actions
- `theoreticalStateSpace`: Theoretical total states
- `logStateSpace`: Log10 of state space
- `totalNetworkParams`: Neural network parameter count
- Reward ratios and learning parameters

**Thresholds:**
- Log state space should be < 100
- Death penalty should be ≥ 10x tetris reward

##### `testGameDuration(simulationCount)`

Analyzes average game length through simulation.

```javascript
const result = tester.testGameDuration(100);
```

**Parameters:**
| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `simulationCount` | Number | 100 | Number of games to simulate |

**Returns:** `TestResult` with `simulations` array

**Metrics Provided:**
- `averageDurationMs`: Mean game length in milliseconds
- `averageDurationSeconds`: Mean game length in seconds
- `averageWavesSurvived`: Mean waves before death
- `maxWavesSurvived`: Best performance
- `averageScore`: Mean score across simulations

**Thresholds:**
- Average duration should be 30s-600s (30s-10min)

##### `calculateOverallScore(tests)`

Calculates overall balance score from test results.

```javascript
const score = tester.calculateOverallScore(results.tests);
```

**Scoring Formula:**
- Start with 100 points
- Subtract 15 points per failed test
- Subtract 5 points per issue found
- Final score clamped to 0-100

##### `generateRecommendations(tests)`

Generates actionable recommendations based on test results.

```javascript
const recommendations = tester.generateRecommendations(results.tests);
```

**Returns:** Array of recommendation objects

```javascript
{
  category: String,    // 'Scoring', 'Difficulty', 'Weapons', 'AI'
  priority: String,    // 'high', 'medium', 'low'
  suggestion: String   // Human-readable recommendation
}
```

##### `exportResults()`

Exports test results as downloadable JSON file.

```javascript
tester.exportResults();
```

##### `generateHTMLReport(results)`

Generates a styled HTML report.

```javascript
const html = tester.generateHTMLReport(results);
```

**Returns:** HTML string

---

### MetricsCollector

Collects and analyzes game metrics during testing.

#### Constructor

```javascript
const metrics = new MetricsCollector();
```

#### Methods

##### `record(metric, value)`

Records a metric value.

```javascript
metrics.record('scores', 1500);
metrics.record('durations', 45000);
```

**Predefined Metrics:**
- `scores`: Game scores
- `durations`: Game durations (ms)
- `waves`: Waves survived
- `linesCleared`: Total lines cleared
- `enemiesKilled`: Enemy kill count
- `damageDealt`: Total damage dealt
- `damageTaken`: Total damage taken
- `upgradesSelected`: Number of upgrades chosen
- `actionsPerMinute`: Action rate

##### `getAverage(metric)`

Calculates mean value.

```javascript
const avgScore = metrics.getAverage('scores');
```

##### `getStdDev(metric)`

Calculates standard deviation.

```javascript
const scoreStdDev = metrics.getStdDev('scores');
```

##### `getPercentile(metric, percentile)`

Gets value at specified percentile.

```javascript
const median = metrics.getPercentile('scores', 50);
const p95 = metrics.getPercentile('durations', 95);
```

##### `reset()`

Clears all recorded data.

```javascript
metrics.reset();
```

##### `getSummary()`

Returns comprehensive summary of all metrics.

```javascript
const summary = metrics.getSummary();
// Returns:
{
  scores: {
    count: 100,
    average: 1500,
    stdDev: 250,
    min: 500,
    max: 3000,
    p25: 1200,
    p50: 1500,
    p75: 1800
  },
  // ... other metrics
}
```

---

### GameSimulator

Simulates games for balance testing without rendering.

#### Constructor

```javascript
const simulator = new GameSimulator();
```

#### Methods

##### `simulateGame(strategy)`

Runs a single game simulation.

```javascript
const result = simulator.simulateGame('random');
```

**Parameters:**
| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `strategy` | String | 'random' | Play strategy ('random', 'aggressive', 'defensive') |

**Returns:** `SimulationResult`

```javascript
{
  health: Number,
  score: Number,
  wave: Number,
  linesCleared: Number,
  enemiesKilled: Number,
  duration: Number,
  frameCount: Number,
  survived: Boolean
}
```

##### `getLineScore(lines)`

Calculates score for clearing N lines.

```javascript
const score = simulator.getLineScore(4); // Returns tetris score
```

##### `getEnemiesForWave(wave)`

Calculates enemy count for a given wave.

```javascript
const enemyCount = simulator.getEnemiesForWave(5);
```

---

## Configuration Options

All test parameters and thresholds are configurable:

### Test Thresholds

| Test | Parameter | Default | Description |
|------|-----------|---------|-------------|
| Scoring | `tetrisMultiplier.min` | 1.5 | Minimum tetris bonus ratio |
| Scoring | `comboMultiplier.max` | 0.8 | Maximum combo multiplier |
| Difficulty | `totalScaling.min` | 5 | Minimum difficulty scaling |
| Difficulty | `totalScaling.max` | 50 | Maximum difficulty scaling |
| Difficulty | `spikeThreshold` | 0.5 | Max % increase per wave |
| Upgrades | `powerScore.min` | 2 | Minimum upgrade power |
| Upgrades | `powerScore.max` | 8 | Maximum upgrade power |
| Upgrades | `variance.max` | 10 | Maximum power variance |
| Weapons | `dpsRatio.max` | 3 | Max DPS ratio between weapons |
| AI | `logStateSpace.max` | 100 | Maximum log state space |
| Duration | `minSeconds` | 30 | Minimum average game length |
| Duration | `maxSeconds` | 600 | Maximum average game length |

### Simulation Settings

| Parameter | Default | Description |
|-----------|---------|-------------|
| `simulationCount` | 100 | Number of games to simulate |
| `maxFrames` | 36000 | Maximum frames per simulation (10min @ 60fps) |
| `lineClearChance` | 0.015 | Probability of line clear per frame |

### Custom Configuration

```javascript
const tester = new GameBalanceTester();

// Override thresholds
tester.thresholds = {
  scoring: {
    tetrisMultiplier: { min: 2.0 },  // Stricter requirement
    comboMultiplier: { max: 0.6 }
  },
  difficulty: {
    totalScaling: { min: 10, max: 30 }
  }
};

const results = await tester.runFullTestSuite({ 
  simulationCount: 200 
});
```

---

### BalanceTuner

The `BalanceTuner` class provides interactive assistance for applying test recommendations to improve game balance.

#### Constructor

```javascript
const tuner = new BalanceTuner();
```

#### Methods

##### `suggestChanges(testResults)`

Analyzes test results and generates configuration change suggestions.

```javascript
const suggestions = tuner.suggestChanges(fullTestResults);
```

**Parameters:**
| Parameter | Type | Description |
|-----------|------|-------------|
| `testResults` | Object | Full results from `GameBalanceTester.runFullTestSuite()` |

**Returns:** Array of suggestion objects

```javascript
{
  parameter: String,     // CONFIG parameter name
  currentValue: Number|String,  // Current value
  suggestedValue: Number|String, // Recommended value
  reason: String         // Explanation
}
```

**Example Suggestions:**
| Test Result | Parameter | Suggested Change |
|-------------|-----------|------------------|
| `tetrisMultiplier < 1.5` | `SCORE_TETRIS` | Increase by 50% |
| `totalDifficultyScaling < 5` | `ENEMIES_PER_WAVE_INCREASE` | Increase by 1 |
| `logStateSpace > 80` | `AI.HIDDEN_LAYERS` | Increase to `[512, 256, 128]` |

##### `applySuggestion(suggestion)`

Applies a single suggestion to the current CONFIG (logs the change).

```javascript
tuner.applySuggestion(suggestions[0]);
```

**Parameters:**
| Parameter | Type | Description |
|-----------|------|-------------|
| `suggestion` | Object | Suggestion object from `suggestChanges()` |

##### `getHistory()`

Returns all applied tuning suggestions.

```javascript
const history = tuner.getHistory();
// [{timestamp, parameter, currentValue, suggestedValue, reason}, ...]
```

##### `reset()`

Restores CONFIG to original values.

```javascript
tuner.reset();
```

---

## Balance Analysis Algorithms

### Difficulty Curve Analysis

The difficulty curve analysis uses a weighted formula:

```
difficulty = enemyCount × statMultiplier × typeVariety × bossFactor
```

Where:
- **enemyCount**: `baseEnemies × scale^(wave-1)`
- **statMultiplier**: `difficultyScale^(wave-1)`
- **typeVariety**: Increases as new enemy types unlock (1.0 → 2.2)
- **bossFactor**: 2.5 for boss waves, 1.0 otherwise

### Upgrade Power Scoring

Upgrades are scored on a 0-10 scale based on effect types:

| Effect Type | Base Score | Multiplier |
|-------------|------------|------------|
| Damage multiplier | +5 | ×damageMultiplier |
| Max health | +5 | +health/10 |
| Drop speed | +5 | ×speedMultiplier |
| Cooldown reduction | +5 | ×|cooldownMult| |
| Multi-shot | +3 | Flat |
| Piercing | +2 | Flat |
| Critical chance | +5 | ×chance×damage |

### Weapon DPS Estimation

```
estimatedDPS = damage / (cooldown / 1000) × rangeMultiplier + effectBonus
```

Range multipliers:
- `full_width`: 2.0
- `large_aoe`: 1.8
- `medium_aoe`: 1.4
- `chain`: 1.5 × chainCount
- `line`: 1.2
- `adjacent`: 0.8

### Overall Balance Score

```
overallScore = 100 - (failedTests × 15) - (totalIssues × 5)
```

Clamped to range [0, 100].

---

## Interpreting Test Results

### Balance Score Interpretation

| Score | Rating | Description |
|-------|--------|-------------|
| 90-100 | Excellent | Game is well-balanced |
| 70-89 | Good | Minor adjustments recommended |
| 50-69 | Fair | Several balance issues to address |
| 30-49 | Poor | Significant rebalancing needed |
| 0-29 | Critical | Major overhaul required |

### Common Issues and Solutions

#### High Difficulty Scaling
**Symptom:** `totalDifficultyScaling > 50`
**Solution:** Reduce `WAVES.DIFFICULTY_SCALE` or `WAVES.ENEMY_COUNT_SCALE`

#### Low Tetris Incentive
**Symptom:** `tetrisMultiplier < 1.5`
**Solution:** Increase `LINE_CLEAR.SCORES[4]` (tetris score)

#### Weapon Imbalance
**Symptom:** `dpsRatio > 3`
**Solution:** Adjust individual weapon `damage` values in `CONFIG.WEAPONS`

#### Short Game Duration
**Symptom:** `averageDurationSeconds < 30`
**Solution:** Increase `PLAYER.MAX_HEALTH` or reduce enemy damage

#### Large State Space
**Symptom:** `logStateSpace > 100`
**Solution:** Implement feature engineering, reduce grid representation

### Reading the HTML Report

The generated HTML report includes:

1. **Overall Score Badge**
   - Green (≥80): Well-balanced
   - Yellow (60-79): Needs attention
   - Red (<60): Critical issues

2. **Test Cards**
   - Left border color indicates pass/fail
   - Issues listed with warning icons
   - Key metrics displayed as tags

3. **Recommendations**
   - Priority-coded (red/yellow/green)
   - Specific CONFIG parameters to adjust

---

## Customization Guide

### Adding Custom Tests

```javascript
class CustomBalanceTester extends GameBalanceTester {
  testCustomMetric() {
    const results = {
      name: 'Custom Metric',
      passed: true,
      issues: [],
      metrics: {}
    };
    
    // Your analysis logic here
    const value = this.calculateCustomValue();
    results.metrics.customValue = value;
    
    if (value < THRESHOLD) {
      results.issues.push('Custom metric below threshold');
      results.passed = false;
    }
    
    return results;
  }
  
  async runFullTestSuite(options) {
    const results = await super.runFullTestSuite(options);
    results.tests.custom = this.testCustomMetric();
    return results;
  }
}
```

### Custom Metrics Collection

```javascript
const metrics = new MetricsCollector();

// Add custom metric tracking
metrics.data.customMetric = [];

// Record during game simulation
metrics.record('customMetric', calculatedValue);

// Analyze
const avg = metrics.getAverage('customMetric');
const stdDev = metrics.getStdDev('customMetric');
```

### Adjusting Simulation Parameters

```javascript
const simulator = new GameSimulator();

// Override config for testing
simulator.config = {
  ...CONFIG,
  PLAYER: {
    ...CONFIG.PLAYER,
    MAX_HEALTH: 200  // Test with double health
  }
};

const results = simulator.simulateGame();
```

### Batch Testing Multiple Configurations

```javascript
import { compareConfigurations } from './BalanceTestRunner.js';

const configs = {
  'Current': {},
  'High Health': { PLAYER_MAX_HEALTH: 200 },
  'Slower Scaling': { WAVES_DIFFICULTY_SCALE: 1.1 },
  'More Enemies': { WAVES_ENEMY_COUNT_SCALE: 2.0 }
};

const comparison = await compareConfigurations(configs);
```

### CI/CD Integration

```javascript
// In your CI pipeline
const tester = new GameBalanceTester();
const results = await tester.runFullTestSuite();

// Fail build if balance score too low
if (results.overallScore < 70) {
  console.error('Balance test failed:', results.recommendations);
  process.exit(1);
}

// Export report as artifact
fs.writeFileSync('balance-report.json', JSON.stringify(results, null, 2));
```

---

## Troubleshooting

### Common Errors

#### "CONFIG.LINE_CLEAR.SCORES is undefined"
**Cause:** Config not properly imported or frozen
**Solution:** Ensure config.js exports CONFIG and it's imported correctly

#### "Simulation runs too fast/slow"
**Cause:** Frame rate assumptions don't match actual game
**Solution:** Adjust `maxFrames` or timing calculations in `GameSimulator`

#### "Tests always pass/fail"
**Cause:** Thresholds may be too lenient/strict
**Solution:** Review and adjust threshold values in test methods

### Performance Tips

1. **Reduce simulation count for quick tests**
   ```javascript
   await tester.runFullTestSuite({ simulationCount: 20 });
   ```

2. **Run individual tests during development**
   ```javascript
   tester.testScoringBalance();  // Fast, no simulations
   ```

3. **Use MetricsCollector efficiently**
   ```javascript
   metrics.reset();  // Clear between test runs
   ```

### Getting Help

- Check the test output for specific error messages
- Review the CONFIG values being tested
- Compare against known-good balance values
- Use the HTML report for visual analysis

---

## API Version History

| Version | Changes |
|---------|---------|
| 1.0.0 | Initial release with core testing utilities |
| 1.1.0 | Added MetricsCollector statistical methods |
| 1.2.0 | Added HTML report generation |
| 1.3.0 | Added configuration comparison tools |

---

## License

MIT License - See LICENSE file for details
