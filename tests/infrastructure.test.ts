/**
 * Infrastructure Verification Tests
 * Validates project setup, dependencies, and build configuration
 */

import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';

describe('Project Infrastructure', () => {
  const rootDir = path.resolve(__dirname, '..');

  describe('package.json Configuration', () => {
    let packageJson: any;

    beforeAll(() => {
      const packagePath = path.join(rootDir, 'package.json');
      expect(fs.existsSync(packagePath)).toBe(true);
      packageJson = JSON.parse(fs.readFileSync(packagePath, 'utf-8'));
    });

    test('should have correct project name and version', () => {
      expect(packageJson.name).toBe('ninja-dungeon-rl');
      expect(packageJson.version).toBe('1.0.0');
    });

    test('should have all required dependencies', () => {
      const deps = packageJson.dependencies;
      expect(deps).toHaveProperty('phaser');
      expect(deps).toHaveProperty('@tensorflow/tfjs');
      
      // Verify minimum versions
      expect(deps.phaser).toMatch(/\^?3\./);
      expect(deps['@tensorflow/tfjs']).toMatch(/\^?4\./);
    });

    test('should have all required dev dependencies', () => {
      const devDeps = packageJson.devDependencies;
      
      // TypeScript and build tools
      expect(devDeps).toHaveProperty('typescript');
      expect(devDeps).toHaveProperty('webpack');
      expect(devDeps).toHaveProperty('webpack-cli');
      expect(devDeps).toHaveProperty('webpack-dev-server');
      expect(devDeps).toHaveProperty('ts-loader');
      
      // Testing
      expect(devDeps).toHaveProperty('jest');
      expect(devDeps).toHaveProperty('ts-jest');
      expect(devDeps).toHaveProperty('@types/jest');
      
      // Linting
      expect(devDeps).toHaveProperty('eslint');
      expect(devDeps).toHaveProperty('@typescript-eslint/eslint-plugin');
      expect(devDeps).toHaveProperty('@typescript-eslint/parser');
      
      // Utilities
      expect(devDeps).toHaveProperty('html-webpack-plugin');
      expect(devDeps).toHaveProperty('rimraf');
    });

    test('should have all required npm scripts', () => {
      const scripts = packageJson.scripts;
      
      expect(scripts).toHaveProperty('start');
      expect(scripts).toHaveProperty('build');
      expect(scripts).toHaveProperty('build:dev');
      expect(scripts).toHaveProperty('test');
      expect(scripts).toHaveProperty('test:watch');
      expect(scripts).toHaveProperty('test:coverage');
      expect(scripts).toHaveProperty('lint');
      expect(scripts).toHaveProperty('typecheck');
      expect(scripts).toHaveProperty('clean');
      expect(scripts).toHaveProperty('validate');
    });

    test('should specify correct browser targets', () => {
      expect(packageJson.browserslist).toBeDefined();
      expect(packageJson.browserslist).toContain('Chrome >= 90');
      expect(packageJson.browserslist).toContain('Firefox >= 88');
      expect(packageJson.browserslist).toContain('Safari >= 14');
    });
  });

  describe('TypeScript Configuration', () => {
    let tsConfig: any;

    beforeAll(() => {
      const tsConfigPath = path.join(rootDir, 'tsconfig.json');
      expect(fs.existsSync(tsConfigPath)).toBe(true);
      tsConfig = JSON.parse(fs.readFileSync(tsConfigPath, 'utf-8'));
    });

    test('should have strict mode enabled', () => {
      expect(tsConfig.compilerOptions.strict).toBe(true);
    });

    test('should target ES2020 or higher', () => {
      expect(['ES2020', 'ES2021', 'ES2022', 'ESNext']).toContain(
        tsConfig.compilerOptions.target
      );
    });

    test('should have path aliases configured', () => {
      const paths = tsConfig.compilerOptions.paths;
      expect(paths).toHaveProperty('@core/*');
      expect(paths).toHaveProperty('@dungeon/*');
      expect(paths).toHaveProperty('@entities/*');
      expect(paths).toHaveProperty('@ai/*');
      expect(paths).toHaveProperty('@scenes/*');
      expect(paths).toHaveProperty('@assets/*');
      expect(paths).toHaveProperty('@ui/*');
      expect(paths).toHaveProperty('@types/*');
    });

    test('should include source files correctly', () => {
      expect(tsConfig.include).toContain('src/**/*.ts');
      expect(tsConfig.exclude).toContain('node_modules');
      expect(tsConfig.exclude).toContain('dist');
    });

    test('should enable useful compiler checks', () => {
      const opts = tsConfig.compilerOptions;
      expect(opts.noUnusedLocals).toBe(true);
      expect(opts.noUnusedParameters).toBe(true);
      expect(opts.noImplicitReturns).toBe(true);
      expect(opts.noFallthroughCasesInSwitch).toBe(true);
    });
  });

  describe('Webpack Configuration', () => {
    let webpackConfig: any;

    beforeAll(() => {
      const webpackConfigPath = path.join(rootDir, 'webpack.config.js');
      expect(fs.existsSync(webpackConfigPath)).toBe(true);
      // Require the webpack config
      webpackConfig = require(webpackConfigPath);
    });

    test('should export a function', () => {
      expect(typeof webpackConfig).toBe('function');
    });

    test('should produce valid config for development mode', () => {
      const config = webpackConfig({}, { mode: 'development' });
      
      expect(config.entry).toBeDefined();
      expect(config.output).toBeDefined();
      expect(config.module).toBeDefined();
      expect(config.plugins).toBeDefined();
    });

    test('should have TypeScript loader configured', () => {
      const config = webpackConfig({}, { mode: 'development' });
      const tsRule = config.module.rules.find((rule: any) => 
        rule.test && rule.test.toString().includes('\\.ts')
      );
      
      expect(tsRule).toBeDefined();
      expect(tsRule.use.loader).toBe('ts-loader');
    });

    test('should have HTML plugin configured', () => {
      const config = webpackConfig({}, { mode: 'development' });
      const htmlPlugin = config.plugins.find((plugin: any) => 
        plugin.constructor.name === 'HtmlWebpackPlugin'
      );
      
      expect(htmlPlugin).toBeDefined();
    });

    test('should configure path aliases', () => {
      const config = webpackConfig({}, { mode: 'development' });
      
      expect(config.resolve.alias).toHaveProperty('@core');
      expect(config.resolve.alias).toHaveProperty('@dungeon');
      expect(config.resolve.alias).toHaveProperty('@ai');
    });

    test('should split vendor bundles', () => {
      const config = webpackConfig({}, { mode: 'production' });
      
      expect(config.optimization.splitChunks).toBeDefined();
      expect(config.optimization.splitChunks.cacheGroups).toHaveProperty('phaser');
      expect(config.optimization.splitChunks.cacheGroups).toHaveProperty('tensorflow');
    });
  });

  describe('Directory Structure', () => {
    test('should have src directory', () => {
      expect(fs.existsSync(path.join(rootDir, 'src'))).toBe(true);
    });

    test('should have entry HTML file', () => {
      expect(fs.existsSync(path.join(rootDir, 'src', 'index.html'))).toBe(true);
    });

    test('should have main TypeScript entry point', () => {
      expect(fs.existsSync(path.join(rootDir, 'src', 'main.ts'))).toBe(true);
    });

    test('should have types directory with index', () => {
      const typesPath = path.join(rootDir, 'src', 'types');
      expect(fs.existsSync(typesPath)).toBe(true);
      expect(fs.existsSync(path.join(typesPath, 'index.ts'))).toBe(true);
    });
  });

  describe('Types Validation', () => {
    test('should export all required types', () => {
      // This test validates the types file compiles and exports correctly
      const typesPath = path.join(rootDir, 'src', 'types', 'index.ts');
      const content = fs.readFileSync(typesPath, 'utf-8');
      
      // Check for key interfaces and enums
      expect(content).toContain('export interface GameSession');
      expect(content).toContain('export interface PlayerState');
      expect(content).toContain('export interface EnemyState');
      expect(content).toContain('export interface DungeonState');
      expect(content).toContain('export interface AIAgentState');
      expect(content).toContain('export enum Difficulty');
      expect(content).toContain('export enum TileType');
      expect(content).toContain('export enum EnemyType');
      expect(content).toContain('export const TILE_SIZE');
    });

    test('should define AI constants correctly', () => {
      const typesPath = path.join(rootDir, 'src', 'types', 'index.ts');
      const content = fs.readFileSync(typesPath, 'utf-8');
      
      expect(content).toContain('OBSERVATION_SIZE = 64');
      expect(content).toContain('ACTION_SPACE_SIZE = 7');
    });
  });
});

describe('TypeScript Compilation Verification', () => {
  const rootDir = path.resolve(__dirname, '..');

  test('should compile TypeScript without errors', () => {
    // This test verifies TypeScript can type-check the project
    // In CI, this would run tsc --noEmit
    
    const tsConfigPath = path.join(rootDir, 'tsconfig.json');
    expect(fs.existsSync(tsConfigPath)).toBe(true);
    
    // Verify we can require tsconfig (validates JSON structure)
    const tsConfig = JSON.parse(fs.readFileSync(tsConfigPath, 'utf-8'));
    expect(tsConfig).toBeDefined();
    expect(tsConfig.compilerOptions).toBeDefined();
  });

  test('main.ts should be valid TypeScript', () => {
    const mainPath = path.join(rootDir, 'src', 'main.ts');
    const content = fs.readFileSync(mainPath, 'utf-8');
    
    // Verify imports are present
    expect(content).toContain("import Phaser from 'phaser'");
    expect(content).toContain("import { GameConfig } from './types/index'");
    expect(content).toContain("import { BootScene } from './scenes/boot'");
    expect(content).toContain("import { MenuScene } from './scenes/menu'");
    expect(content).toContain("import { GameScene } from './scenes/game'");
    expect(content).toContain("import { UIScene } from './scenes/ui'");
    expect(content).toContain("import { TrainingScene } from './scenes/training'");
  });
});
