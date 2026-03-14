/**
 * Ninja Dungeon RL - Validation Benchmark Suite
 * 
 * Comprehensive benchmarks for dungeon generation validation performance.
 * Tests reachability checking, flood fill performance, and edge case handling
 * across various dungeon sizes and configurations.
 * 
 * @module dungeon/validation-benchmark
 */

import {
  validateDungeon,
  isExitReachable,
  getReachabilityStats,
  ValidationResult,
  ValidationMetrics,
  DEFAULT_VALIDATION_CONFIG
} from './validation';
import { generateDungeon, DungeonGenerationError } from './generator';
import { DungeonState, DungeonGenConfig, DEFAULT_DUNGEON_CONFIG } from '@types/index';

/**
 * Benchmark result for a single test
 */
export interface BenchmarkResult {
  name: string;
  iterations: number;
  totalTimeMs: number;
  avgTimeMs: number;
  minTimeMs: number;
  maxTimeMs: number;
  passed: boolean;
  details?: string;
}

/**
 * Aggregated benchmark suite results
 */
export interface BenchmarkSuite {
  name: string;
  results: BenchmarkResult[];
  totalTests: number;
  passedTests: number;
  failedTests: number;
  totalSuiteTimeMs: number;
}

/**
 * Reachability test result
 */
export interface ReachabilityTestResult {
  seed: number;
  width: number;
  height: number;
  valid: boolean;
  exitReachable: boolean;
  walkablePercentage: number;
  connectedRooms: number;
  totalRooms: number;
  validationTimeMs: number;
  generationTimeMs: number;
}

/**
 * Run a single benchmark test multiple times
 */
function runBenchmark(
  name: string,
  fn: () => void | boolean,
  iterations: number = 100
): BenchmarkResult {
  const times: number[] = [];
  let passed = true;
  
  for (let i = 0; i < iterations; i++) {
    const start = performance.now();
    const result = fn();
    const elapsed = performance.now() - start;
    times.push(elapsed);
    
    if (result === false) {
      passed = false;
    }
  }
  
  times.sort((a, b) => a - b);
  
  return {
    name,
    iterations,
    totalTimeMs: times.reduce((a, b) => a + b, 0),
    avgTimeMs: times.reduce((a, b) => a + b, 0) / times.length,
    minTimeMs: times[0],
    maxTimeMs: times[times.length - 1],
    passed
  };
}

/**
 * Benchmark flood fill performance across different dungeon sizes
 */
export function benchmarkFloodFill(): BenchmarkSuite {
  const results: BenchmarkResult[] = [];
  const startTime = performance.now();
  
  const sizes = [
    { name: 'Small (21x21)', width: 21, height: 21 },
    { name: 'Medium (51x51)', width: 51, height: 51 },
    { name: 'Large (101x101)', width: 101, height: 101 },
    { name: 'Max (201x201)', width: 201, height: 201 }
  ];
  
  for (const size of sizes) {
    const dungeon = generateDungeon({
      seed: 42,
      width: size.width,
      height: size.height,
      minRooms: 5,
      maxRooms: 12
    });
    
    const result = runBenchmark(
      `Flood Fill ${size.name}`,
      () => isExitReachable(dungeon),
      50
    );
    
    results.push(result);
  }
  
  return {
    name: 'Flood Fill Performance',
    results,
    totalTests: results.length,
    passedTests: results.filter(r => r.passed).length,
    failedTests: results.filter(r => !r.passed).length,
    totalSuiteTimeMs: performance.now() - startTime
  };
}

/**
 * Benchmark full validation performance
 */
export function benchmarkValidation(): BenchmarkSuite {
  const results: BenchmarkResult[] = [];
  const startTime = performance.now();
  
  const sizes = [
    { name: 'Small (21x21)', width: 21, height: 21 },
    { name: 'Medium (51x51)', width: 51, height: 51 },
    { name: 'Large (101x101)', width: 101, height: 101 }
  ];
  
  for (const size of sizes) {
    const dungeon = generateDungeon({
      seed: 42,
      width: size.width,
      height: size.height
    });
    
    const result = runBenchmark(
      `Full Validation ${size.name}`,
      () => {
        const validationResult = validateDungeon(dungeon);
        return validationResult.valid;
      },
      50
    );
    
    results.push(result);
  }
  
  return {
    name: 'Full Validation Performance',
    results,
    totalTests: results.length,
    passedTests: results.filter(r => r.passed).length,
    failedTests: results.filter(r => !r.passed).length,
    totalSuiteTimeMs: performance.now() - startTime
  };
}

/**
 * Benchmark generation + validation pipeline
 */
export function benchmarkGenerationPipeline(): BenchmarkSuite {
  const results: BenchmarkResult[] = [];
  const startTime = performance.now();
  
  const configs = [
    { name: 'Minimal (21x21, 3 rooms)', width: 21, height: 21, minRooms: 3, maxRooms: 5 },
    { name: 'Standard (51x51, 8 rooms)', width: 51, height: 51, minRooms: 5, maxRooms: 8 },
    { name: 'Large (101x101, 12 rooms)', width: 101, height: 101, minRooms: 8, maxRooms: 12 }
  ];
  
  for (const config of configs) {
    let seed = 1000;
    
    const result = runBenchmark(
      `Generate + Validate ${config.name}`,
      () => {
        const dungeon = generateDungeon({
          seed: seed++,
          width: config.width,
          height: config.height,
          minRooms: config.minRooms,
          maxRooms: config.maxRooms
        });
        
        return isExitReachable(dungeon);
      },
      20
    );
    
    results.push(result);
  }
  
  return {
    name: 'Generation Pipeline',
    results,
    totalTests: results.length,
    passedTests: results.filter(r => r.passed).length,
    failedTests: results.filter(r => !r.passed).length,
    totalSuiteTimeMs: performance.now() - startTime
  };
}

/**
 * Test reachability across many random seeds
 * Validates that the generator always produces valid dungeons
 */
export function testReachabilityAcrossSeeds(
  count: number = 100,
  width: number = 51,
  height: number = 51
): { results: ReachabilityTestResult[]; summary: string } {
  const results: ReachabilityTestResult[] = [];
  let validCount = 0;
  let invalidCount = 0;
  
  console.log(`Testing reachability across ${count} random seeds (${width}x${height})...`);
  
  for (let i = 0; i < count; i++) {
    const seed = i * 7 + 13; // Pseudo-random seeds
    const genStart = performance.now();
    
    try {
      const dungeon = generateDungeon({
        seed,
        width,
        height,
        minRooms: 5,
        maxRooms: 12
      });
      
      const genTime = performance.now() - genStart;
      const valStart = performance.now();
      const validationResult = validateDungeon(dungeon);
      const valTime = performance.now() - valStart;
      
      const result: ReachabilityTestResult = {
        seed,
        width,
        height,
        valid: validationResult.valid,
        exitReachable: isExitReachable(dungeon),
        walkablePercentage: validationResult.metrics.walkablePercentage,
        connectedRooms: validationResult.metrics.connectedRooms,
        totalRooms: validationResult.metrics.totalRooms,
        validationTimeMs: valTime,
        generationTimeMs: genTime
      };
      
      results.push(result);
      
      if (validationResult.valid) {
        validCount++;
      } else {
        invalidCount++;
        console.warn(`Invalid dungeon at seed ${seed}:`, validationResult.errors);
      }
    } catch (e) {
      invalidCount++;
      console.error(`Generation failed at seed ${seed}:`, e);
      results.push({
        seed,
        width,
        height,
        valid: false,
        exitReachable: false,
        walkablePercentage: 0,
        connectedRooms: 0,
        totalRooms: 0,
        validationTimeMs: 0,
        generationTimeMs: performance.now() - genStart
      });
    }
  }
  
  const avgGenTime = results.reduce((sum, r) => sum + r.generationTimeMs, 0) / results.length;
  const avgValTime = results.reduce((sum, r) => sum + r.validationTimeMs, 0) / results.length;
  const avgWalkable = results.reduce((sum, r) => sum + r.walkablePercentage, 0) / results.length;
  
  const summary = `
=== Reachability Test Summary ===
Total seeds tested: ${count}
Valid dungeons: ${validCount} (${((validCount / count) * 100).toFixed(1)}%)
Invalid dungeons: ${invalidCount} (${((invalidCount / count) * 100).toFixed(1)}%)

Performance:
  Avg generation time: ${avgGenTime.toFixed(2)}ms
  Avg validation time: ${avgValTime.toFixed(2)}ms

Dungeon Quality:
  Avg walkable area: ${avgWalkable.toFixed(1)}%
  All exits reachable: ${results.every(r => r.exitReachable) ? 'YES' : 'NO'}
`.trim();
  
  return { results, summary };
}

/**
 * Stress test: Generate and validate many dungeons rapidly
 */
export function stressTest(
  iterations: number = 1000,
  width: number = 51,
  height: number = 51
): { passed: boolean; stats: object } {
  console.log(`Stress testing: ${iterations} iterations of ${width}x${height} dungeons...`);
  
  const startTime = performance.now();
  let failures = 0;
  let seed = 1;
  
  for (let i = 0; i < iterations; i++) {
    try {
      const dungeon = generateDungeon({
        seed: seed++,
        width,
        height
      });
      
      if (!isExitReachable(dungeon)) {
        failures++;
      }
    } catch (e) {
      failures++;
    }
  }
  
  const totalTime = performance.now() - startTime;
  const avgTime = totalTime / iterations;
  
  const stats = {
    iterations,
    totalTimeMs: totalTime.toFixed(2),
    avgTimeMs: avgTime.toFixed(2),
    failures,
    successRate: (((iterations - failures) / iterations) * 100).toFixed(2) + '%'
  };
  
  console.log('Stress test results:', stats);
  
  return {
    passed: failures === 0,
    stats
  };
}

/**
 * Run complete benchmark suite
 */
export function runFullBenchmarkSuite(): void {
  console.log('====================================');
  console.log('Dungeon Validation Benchmark Suite');
  console.log('====================================\n');
  
  const suites: BenchmarkSuite[] = [
    benchmarkFloodFill(),
    benchmarkValidation(),
    benchmarkGenerationPipeline()
  ];
  
  for (const suite of suites) {
    console.log(`\n--- ${suite.name} ---`);
    for (const result of suite.results) {
      console.log(`  ${result.name}:`);
      console.log(`    Avg: ${result.avgTimeMs.toFixed(2)}ms`);
      console.log(`    Min: ${result.minTimeMs.toFixed(2)}ms`);
      console.log(`    Max: ${result.maxTimeMs.toFixed(2)}ms`);
      console.log(`    Passed: ${result.passed ? '✓' : '✗'}`);
    }
  }
  
  console.log('\n--- Reachability Across Seeds ---');
  const reachabilityResult = testReachabilityAcrossSeeds(50, 51, 51);
  console.log(reachabilityResult.summary);
  
  console.log('\n--- Stress Test ---');
  const stressResult = stressTest(500, 51, 51);
  console.log(`Stress test ${stressResult.passed ? 'PASSED' : 'FAILED'}`);
}

/**
 * Quick validation demo - useful for debugging
 */
export function demoValidation(seed: number = 42, width: number = 51, height: number = 51): void {
  console.log('====================================');
  console.log('Dungeon Validation Demo');
  console.log('====================================\n');
  
  console.log(`Generating dungeon (seed=${seed}, ${width}x${height})...`);
  
  const genStart = performance.now();
  const dungeon = generateDungeon({ seed, width, height });
  const genTime = performance.now() - genStart;
  
  console.log(`Generation complete in ${genTime.toFixed(2)}ms`);
  console.log(`  Rooms: ${dungeon.rooms.length}`);
  console.log(`  Entry: (${dungeon.entryPosition.x}, ${dungeon.entryPosition.y})`);
  console.log(`  Exit: (${dungeon.exitPosition.x}, ${dungeon.exitPosition.y})`);
  console.log(`  Spawn points: ${dungeon.spawnPoints.length}`);
  console.log(`  Loot points: ${dungeon.lootPoints.length}`);
  
  console.log('\nValidating dungeon...');
  const valStart = performance.now();
  const result = validateDungeon(dungeon);
  const valTime = performance.now() - valStart;
  
  console.log(`Validation complete in ${valTime.toFixed(2)}ms`);
  console.log(`  Valid: ${result.valid}`);
  console.log(`  Strict valid: ${result.strictValid}`);
  console.log(`  Errors: ${result.errors.length}`);
  console.log(`  Warnings: ${result.warnings.length}`);
  
  if (result.errors.length > 0) {
    console.log('\nErrors:');
    for (const error of result.errors) {
      console.log(`  [${error.severity}] ${error.code}: ${error.message}`);
    }
  }
  
  if (result.warnings.length > 0) {
    console.log('\nWarnings:');
    for (const warning of result.warnings) {
      console.log(`  [${warning.severity}] ${warning.code}: ${warning.message}`);
    }
  }
  
  console.log('\nMetrics:');
  console.log(`  Walkable tiles: ${result.metrics.walkableTiles} (${result.metrics.walkablePercentage.toFixed(1)}%)`);
  console.log(`  Connected rooms: ${result.metrics.connectedRooms}/${result.metrics.totalRooms} (${result.metrics.connectedRoomPercentage.toFixed(1)}%)`);
  console.log(`  Entry to exit distance: ${result.metrics.entryToExitDistance} tiles`);
  console.log(`  Flood fill size: ${result.metrics.floodFillSize} tiles`);
}
