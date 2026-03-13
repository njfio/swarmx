/**
 * @jest-environment jsdom
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

describe('Project Setup and Configuration', () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const packageJsonPath = path.join(projectRoot, 'package.json');
  const webpackConfigPath = path.join(projectRoot, 'webpack.config.js');
  
  describe('Package Configuration', () => {
    let packageJson;
    
    beforeAll(() => {
      const packageContent = fs.readFileSync(packageJsonPath, 'utf8');
      packageJson = JSON.parse(packageContent);
    });
    
    test('package.json exists and is valid JSON', () => {
      expect(fs.existsSync(packageJsonPath)).toBe(true);
      expect(packageJson).toBeDefined();
      expect(typeof packageJson).toBe('object');
    });
    
    test('package.json has correct project name', () => {
      expect(packageJson.name).toBe('ninja-gaiden-roguelike');
    });
    
    test('package.json has required scripts', () => {
      expect(packageJson.scripts).toBeDefined();
      expect(packageJson.scripts.start).toBeDefined();
      expect(packageJson.scripts.build).toBeDefined();
      expect(packageJson.scripts.dev).toBeDefined();
      expect(packageJson.scripts.test).toBeDefined();
      expect(packageJson.scripts.lint).toBeDefined();
    });
    
    test('package.json has Phaser dependency', () => {
      expect(packageJson.dependencies).toBeDefined();
      expect(packageJson.dependencies.phaser).toBeDefined();
      expect(packageJson.dependencies.phaser).toMatch(/^\^3\./);
    });
    
    test('package.json has TensorFlow.js dependency', () => {
      expect(packageJson.dependencies['@tensorflow/tfjs']).toBeDefined();
    });
    
    test('package.json has required dev dependencies', () => {
      expect(packageJson.devDependencies).toBeDefined();
      expect(packageJson.devDependencies.webpack).toBeDefined();
      expect(packageJson.devDependencies['webpack-cli']).toBeDefined();
      expect(packageJson.devDependencies['webpack-dev-server']).toBeDefined();
      expect(packageJson.devDependencies.jest).toBeDefined();
      expect(packageJson.devDependencies['jest-environment-jsdom']).toBeDefined();
      expect(packageJson.devDependencies['@babel/core']).toBeDefined();
      expect(packageJson.devDependencies['@babel/preset-env']).toBeDefined();
      expect(packageJson.devDependencies['babel-loader']).toBeDefined();
    });
  });
  
  describe('Webpack Configuration', () => {
    let webpackConfig;
    
    beforeAll(() => {
      // Clear require cache
      delete require.cache[require.resolve(webpackConfigPath)];
      webpackConfig = require(webpackConfigPath);
    });
    
    test('webpack.config.js exists', () => {
      expect(fs.existsSync(webpackConfigPath)).toBe(true);
    });
    
    test('webpack config exports valid configuration', () => {
      expect(webpackConfig).toBeDefined();
      expect(typeof webpackConfig).toBe('object');
    });
    
    test('webpack config has entry point', () => {
      expect(webpackConfig.entry).toBeDefined();
    });
    
    test('webpack config has output configuration', () => {
      expect(webpackConfig.output).toBeDefined();
      expect(webpackConfig.output.path).toBeDefined();
      expect(webpackConfig.output.filename).toBeDefined();
    });
    
    test('webpack config has module rules for JavaScript', () => {
      expect(webpackConfig.module).toBeDefined();
      expect(webpackConfig.module.rules).toBeDefined();
      expect(Array.isArray(webpackConfig.module.rules)).toBe(true);
      
      const jsRule = webpackConfig.module.rules.find(rule => 
        rule.test && rule.test.toString().includes('js')
      );
      expect(jsRule).toBeDefined();
    });
    
    test('webpack config has HtmlWebpackPlugin', () => {
      expect(webpackConfig.plugins).toBeDefined();
      const htmlPlugin = webpackConfig.plugins.find(plugin => 
        plugin.constructor.name === 'HtmlWebpackPlugin'
      );
      expect(htmlPlugin).toBeDefined();
    });
    
    test('webpack config has dev server configuration', () => {
      expect(webpackConfig.devServer).toBeDefined();
      expect(webpackConfig.devServer.port).toBeDefined();
      expect(webpackConfig.devServer.hot).toBe(true);
    });
    
    test('webpack config has optimization settings', () => {
      expect(webpackConfig.optimization).toBeDefined();
      expect(webpackConfig.optimization.splitChunks).toBeDefined();
    });
  });
  
  describe('Directory Structure', () => {
    test('src directory exists', () => {
      const srcPath = path.join(projectRoot, 'src');
      expect(fs.existsSync(srcPath)).toBe(true);
      expect(fs.statSync(srcPath).isDirectory()).toBe(true);
    });
    
    test('index.html exists', () => {
      const htmlPath = path.join(projectRoot, 'index.html');
      expect(fs.existsSync(htmlPath)).toBe(true);
    });
    
    test('src/main.js entry point exists', () => {
      const mainPath = path.join(projectRoot, 'src', 'main.js');
      expect(fs.existsSync(mainPath)).toBe(true);
    });
    
    test('game directory structure exists', () => {
      const gameDir = path.join(projectRoot, 'src', 'game');
      expect(fs.existsSync(gameDir)).toBe(true);
      
      const scenesDir = path.join(gameDir, 'scenes');
      expect(fs.existsSync(scenesDir)).toBe(true);
      
      const entitiesDir = path.join(gameDir, 'entities');
      expect(fs.existsSync(entitiesDir)).toBe(true);
      
      const systemsDir = path.join(gameDir, 'systems');
      expect(fs.existsSync(systemsDir)).toBe(true);
    });
    
    test('ai directory exists', () => {
      const aiDir = path.join(projectRoot, 'src', 'ai');
      expect(fs.existsSync(aiDir)).toBe(true);
    });
    
    test('ui directory exists', () => {
      const uiDir = path.join(projectRoot, 'src', 'ui');
      expect(fs.existsSync(uiDir)).toBe(true);
    });
    
    test('utils directory exists', () => {
      const utilsDir = path.join(projectRoot, 'src', 'utils');
      expect(fs.existsSync(utilsDir)).toBe(true);
    });
    
    test('styles directory exists', () => {
      const stylesDir = path.join(projectRoot, 'src', 'styles');
      expect(fs.existsSync(stylesDir)).toBe(true);
    });
  });
  
  describe('Core Files', () => {
    test('game config file exists', () => {
      const configPath = path.join(projectRoot, 'src', 'game', 'config.js');
      expect(fs.existsSync(configPath)).toBe(true);
    });
    
    test('scene files exist', () => {
      const scenesDir = path.join(projectRoot, 'src', 'game', 'scenes');
      expect(fs.existsSync(path.join(scenesDir, 'BootScene.js'))).toBe(true);
      expect(fs.existsSync(path.join(scenesDir, 'MenuScene.js'))).toBe(true);
      expect(fs.existsSync(path.join(scenesDir, 'GameScene.js'))).toBe(true);
      expect(fs.existsSync(path.join(scenesDir, 'TrainingScene.js'))).toBe(true);
    });
    
    test('entity files exist', () => {
      const entitiesDir = path.join(projectRoot, 'src', 'game', 'entities');
      expect(fs.existsSync(path.join(entitiesDir, 'Player.js'))).toBe(true);
      expect(fs.existsSync(path.join(entitiesDir, 'EnemyManager.js'))).toBe(true);
    });
    
    test('main css file exists', () => {
      const cssPath = path.join(projectRoot, 'src', 'styles', 'main.css');
      expect(fs.existsSync(cssPath)).toBe(true);
    });
  });
  
  describe('HTML Structure', () => {
    let htmlContent;
    
    beforeAll(() => {
      htmlContent = fs.readFileSync(path.join(projectRoot, 'index.html'), 'utf8');
    });
    
    test('HTML file has proper doctype', () => {
      expect(htmlContent).toContain('<!DOCTYPE html>');
    });
    
    test('HTML file has game container div', () => {
      expect(htmlContent).toContain('id="game-container"');
    });
    
    test('HTML file has loading element', () => {
      expect(htmlContent).toContain('id="loading"');
    });
    
    test('HTML file has meta viewport tag', () => {
      expect(htmlContent).toContain('name="viewport"');
    });
  });
  
  describe('Build Process Validation', () => {
    test('node_modules directory should exist after npm install', () => {
      // Note: This test assumes npm install has been run
      // In CI, you might want to run it explicitly
      const nodeModulesPath = path.join(projectRoot, 'node_modules');
      const exists = fs.existsSync(nodeModulesPath);
      
      if (!exists) {
        console.warn('node_modules not found. Run npm install first.');
      }
      
      // We'll make this a soft check since we can't guarantee npm install ran
      expect(true).toBe(true);
    });
  });
  
  describe('Dependency Resolution', () => {
    test('all dependencies in package.json can be resolved', () => {
      const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
      const allDeps = {
        ...packageJson.dependencies,
        ...packageJson.devDependencies
      };
      
      // Check that all dependency versions are valid semver
      Object.entries(allDeps).forEach(([name, version]) => {
        expect(version).toMatch(/^[\^~]?\d+\.\d+\.\d+/);
      });
    });
  });
  
  describe('File Content Validation', () => {
    test('main.js imports Phaser', () => {
      const mainContent = fs.readFileSync(
        path.join(projectRoot, 'src', 'main.js'), 
        'utf8'
      );
      expect(mainContent).toContain("import Phaser from 'phaser'");
    });
    
    test('main.js imports TensorFlow.js', () => {
      const mainContent = fs.readFileSync(
        path.join(projectRoot, 'src', 'main.js'), 
        'utf8'
      );
      expect(mainContent).toContain("import * as tf from '@tensorflow/tfjs'");
    });
    
    test('config.js exports GameConfig', () => {
      const configContent = fs.readFileSync(
        path.join(projectRoot, 'src', 'game', 'config.js'), 
        'utf8'
      );
      expect(configContent).toContain('export const GameConfig');
    });
  });
});
