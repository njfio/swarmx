/**
 * Ninja Dungeon RL - Performance Benchmark Script
 * 
 * Comprehensive benchmarks demonstrating the performance improvements
 * from path caching, spatial hashing, and validation caching.
 */

import {
  generateDungeon,
  validateDungeon,
  isExitReachable,
  findPath,
  PathCache,
  getPathCache,
  resetPathCache,
  SpatialHashGrid,
  getSpatialGrid,
  resetSpatialGrid,
  ValidationCache,
  getValidationCache,
  resetValidationCache,
  validateDungeonCached
} from '@dungeon/index';

interface BenchmarkResult {
  name: string;
  iterations: number;
  totalTimeMs: number;
  avgTimeMs: number;
  minTimeMs: number;
  maxTimeMs: number;
  opsPerSecond: number;
}

function runBenchmark(
  name: string,
  fn: () => void,
  iterations: number
): BenchmarkResult {
  // Warm up
  for (let i = 0; i < 5; i++) {
    fn();
  }
  
  const times: number[] = [];
  
  for (let i = 0; i < iterations; i++) {
    const start = performance.now();
    fn();
    const elapsed = performance.now() - start;
    times.push(elapsed);
  }
  
  times.sort((a, b) => a - b);
  
  const totalTime = times.reduce((a, b) => a + b, 0);
  const avgTime = totalTime / iterations;
  
  return {
    name,
    iterations,
    totalTimeMs: totalTime,
    avgTimeMs: avgTime,
    minTimeMs: times[0],
    maxTimeMs: times[times.length - 1],
    opsPerSecond: 1000 / avgTime
  };
}

function printResult(result: BenchmarkResult): void {
  console.log(`\n--- ${result.name} ---`);
  console.log(`  Iterations: ${result.iterations}`);
  console.log(`  Total: ${result.totalTimeMs.toFixed(2)}ms`);
  console.log(`  Average: ${result.avgTimeMs.toFixed(4)}ms`);
  console.log(`  Min: ${result.minTimeMs.toFixed(4)}ms`);
  console.log(`  Max: ${result.maxTimeMs.toFixed(4)}ms`);
  console.log(`  Ops/sec: ${result.opsPerSecond.toFixed(0)}`);
}

async function main(): Promise<void> {
  console.log('========================================');
  console.log('Dungeon Performance Benchmark Suite');
  console.log('========================================\n');
  
  // 1. Dungeon Generation Benchmarks
  console.log('\n=== DUNGEON GENERATION ===');
  
  const genSizes = [
    { name: 'Small (41x41)', width: 41, height: 41 },
    { name: 'Medium (51x51)', width: 51, height: 51 },
    { name: 'Large (81x81)', width: 81, height: 81 },
    { name: 'Extra Large (101x101)', width: 101, height: 101 }
  ];
  
  for (const size of genSizes) {
    let seed = 1000;
    const result = runBenchmark(
      `Generate ${size.name}`,
      () => {
        generateDungeon({ seed: seed++, width: size.width, height: size.height });
      },
      20
    );
    printResult(result);
  }
  
  // 2. Validation Benchmarks
  console.log('\n=== DUNGEON VALIDATION ===');
  
  const valDungeon51 = generateDungeon({ width: 51, height: 51, seed: 42 });
  const valDungeon101 = generateDungeon({ width: 101, height: 101, seed: 42 });
  
  printResult(runBenchmark(
    'Validate 51x51 (uncached)',
    () => validateDungeon(valDungeon51),
    100
  ));
  
  printResult(runBenchmark(
    'Validate 101x101 (uncached)',
    () => validateDungeon(valDungeon101),
    50
  ));
  
  // 3. Validation Cache Benchmarks
  console.log('\n=== VALIDATION CACHING ===');
  
  resetValidationCache();
  const valCache = getValidationCache();
  
  // First call (cache miss)
  const firstCallStart = performance.now();
  validateDungeonCached(valDungeon51);
  const firstCallTime = performance.now() - firstCallStart;
  
  // Subsequent calls (cache hits)
  const cachedResult = runBenchmark(
    'Validate 51x51 (cached)',
    () => validateDungeonCached(valDungeon51),
    1000
  );
  
  console.log(`\n  First call (cache miss): ${firstCallTime.toFixed(4)}ms`);
  console.log(`  Cache hit time: ${cachedResult.avgTimeMs.toFixed(6)}ms`);
  console.log(`  Speedup: ${(firstCallTime / cachedResult.avgTimeMs).toFixed(0)}x faster`);
  
  const valStats = valCache.getStats();
  console.log(`\n  Cache Stats:`);
  console.log(`    Hits: ${valStats.hits}`);
  console.log(`    Misses: ${valStats.misses}`);
  console.log(`    Hit Rate: ${(valStats.hitRate * 100).toFixed(1)}%`);
  console.log(`    Time Saved: ${valStats.savedTimeMs.toFixed(2)}ms`);
  
  // 4. Pathfinding Benchmarks
  console.log('\n=== PATHFINDING ===');
  
  const pathDungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
  const pathStart = pathDungeon.entryPosition;
  const pathEnd = pathDungeon.exitPosition;
  
  // Uncached pathfinding
  let pathSeed = 1000;
  const uncachedPaths = runBenchmark(
    'Pathfinding (uncached)',
    () => {
      findPath(pathDungeon, pathStart, pathEnd);
    },
    100
  );
  printResult(uncachedPaths);
  
  // Path cache benchmark
  console.log('\n=== PATH CACHING ===');
  
  resetPathCache();
  const pathCache = getPathCache();
  
  // Store some paths
  const pathsToCache = [
    { start: pathStart, end: pathEnd },
    { start: { x: 10, y: 10 }, end: { x: 40, y: 40 } },
    { start: { x: 5, y: 5 }, end: { x: 45, y: 45 } }
  ];
  
  for (const p of pathsToCache) {
    // Make sure positions are walkable
    const startX = Math.min(Math.max(p.start.x, 0), pathDungeon.width - 1);
    const startY = Math.min(Math.max(p.start.y, 0), pathDungeon.height - 1);
    const endX = Math.min(Math.max(p.end.x, 0), pathDungeon.width - 1);
    const endY = Math.min(Math.max(p.end.y, 0), pathDungeon.height - 1);
    
    const result = findPath(pathDungeon, { x: startX, y: startY }, { x: endX, y: endY });
    if (result) {
      pathCache.set(
        { x: startX, y: startY },
        { x: endX, y: endY },
        { path: result, cost: result.length, nodesExplored: 100, success: true }
      );
    }
  }
  
  // Retrieve cached path
  printResult(runBenchmark(
    'Path retrieval (cached)',
    () => {
      pathCache.get(pathStart, pathEnd, pathDungeon);
    },
    1000
  ));
  
  const pathStats = pathCache.getStats();
  console.log(`\n  Path Cache Stats:`);
  console.log(`    Size: ${pathCache.size}`);
  console.log(`    Hits: ${pathStats.hits}`);
  console.log(`    Misses: ${pathStats.misses}`);
  console.log(`    Hit Rate: ${(pathStats.hitRate * 100).toFixed(1)}%`);
  
  // 5. Spatial Hash Grid Benchmarks
  console.log('\n=== SPATIAL HASH GRID ===');
  
  resetSpatialGrid();
  const spatialGrid = getSpatialGrid({ cellSize: 64 });
  
  // Insert many entities
  const entityCount = 500;
  for (let i = 0; i < entityCount; i++) {
    spatialGrid.insert({
      id: `entity-${i}`,
      x: Math.random() * 1000,
      y: Math.random() * 1000,
      width: 16,
      height: 16
    });
  }
  
  console.log(`  Inserted ${entityCount} entities`);
  
  // Query performance
  printResult(runBenchmark(
    'Spatial query (radius 100)',
    () => {
      spatialGrid.queryRadius(500, 500, 100);
    },
    1000
  ));
  
  printResult(runBenchmark(
    'Spatial query (area 200x200)',
    () => {
      spatialGrid.query(400, 400, 200, 200);
    },
    1000
  ));
  
  const spatialStats = spatialGrid.getStats();
  console.log(`\n  Spatial Grid Stats:`);
  console.log(`    Total Entities: ${spatialStats.totalEntities}`);
  console.log(`    Total Buckets: ${spatialStats.totalBuckets}`);
  console.log(`    Avg Entities/Bucket: ${spatialStats.avgEntitiesPerBucket.toFixed(2)}`);
  console.log(`    Max Entities in Bucket: ${spatialStats.maxEntitiesInBucket}`);
  
  // 6. Combined Benchmark - Simulating AI Training
  console.log('\n=== AI TRAINING SIMULATION ===');
  console.log('  (100 episodes of generation + validation + pathfinding)\n');
  
  resetValidationCache();
  resetPathCache();
  
  const trainingStart = performance.now();
  let totalGenerations = 0;
  let totalValidations = 0;
  let totalPaths = 0;
  
  for (let episode = 0; episode < 100; episode++) {
    const seed = episode * 7 + 13;
    
    // Generate dungeon
    const dungeon = generateDungeon({ seed, width: 51, height: 51 });
    totalGenerations++;
    
    // Validate with cache
    validateDungeonCached(dungeon);
    totalValidations++;
    
    // Find some paths
    const result = findPath(dungeon, dungeon.entryPosition, dungeon.exitPosition);
    if (result) totalPaths++;
  }
  
  const trainingTime = performance.now() - trainingStart;
  
  console.log(`  Total time: ${trainingTime.toFixed(2)}ms`);
  console.log(`  Generations: ${totalGenerations}`);
  console.log(`  Validations: ${totalValidations}`);
  console.log(`  Paths found: ${totalPaths}`);
  console.log(`  Avg time per episode: ${(trainingTime / 100).toFixed(2)}ms`);
  
  // Final stats
  const finalValStats = getValidationCache().getStats();
  const finalPathStats = getPathCache().getStats();
  
  console.log(`\n  Final Cache Stats:`);
  console.log(`    Validation Cache Hit Rate: ${(finalValStats.hitRate * 100).toFixed(1)}%`);
  console.log(`    Path Cache Hit Rate: ${(finalPathStats.hitRate * 100).toFixed(1)}%`);
  console.log(`    Total Time Saved: ${(finalValStats.savedTimeMs).toFixed(2)}ms`);
  
  console.log('\n========================================');
  console.log('Benchmark Complete');
  console.log('========================================');
}

// Run if called directly
if (require.main === module) {
  main().catch(console.error);
}

export { main, runBenchmark, printResult };
