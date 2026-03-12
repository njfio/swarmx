import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

/**
 * Tests to verify comprehensive game documentation exists and meets requirements.
 * These tests ensure documentation is properly structured and complete.
 */

// Get the docs directory path relative to project root
const DOCS_PATH = join(__dirname, '../../../../docs/game');

describe('Game Documentation', () => {
  describe('File Existence', () => {
    it('should have README.md documentation file', () => {
      const filePath = join(DOCS_PATH, 'README.md');
      expect(existsSync(filePath)).toBe(true);
    });

    it('should have main game documentation file', () => {
      const filePath = join(DOCS_PATH, 'Pitfall-Excitebike-AI-Game.md');
      expect(existsSync(filePath)).toBe(true);
    });

    it('should have API reference documentation', () => {
      const filePath = join(DOCS_PATH, 'API-Reference.md');
      expect(existsSync(filePath)).toBe(true);
    });

    it('should have quick start guide', () => {
      const filePath = join(DOCS_PATH, 'Quick-Start-Guide.md');
      expect(existsSync(filePath)).toBe(true);
    });

    it('should have testing guide', () => {
      const filePath = join(DOCS_PATH, 'Testing-Guide.md');
      expect(existsSync(filePath)).toBe(true);
    });
  });

  describe('README.md Structure', () => {
    let content: string;

    beforeAll(() => {
      content = readFileSync(join(DOCS_PATH, 'README.md'), 'utf-8');
    });

    it('should have a title', () => {
      expect(content).toMatch(/^# .+/m);
    });

    it('should have documentation index section', () => {
      expect(content).toContain('Documentation Index');
    });

    it('should link to all major documentation files', () => {
      expect(content).toContain('Pitfall-Excitebike-AI-Game.md');
      expect(content).toContain('API-Reference.md');
      expect(content).toContain('Quick-Start-Guide.md');
      expect(content).toContain('Testing-Guide.md');
    });

    it('should have game overview section', () => {
      expect(content).toContain('Game Overview');
    });

    it('should list key features', () => {
      expect(content).toContain('Procedural terrain');
      expect(content).toContain('AI');
    });

    it('should have source code structure', () => {
      expect(content).toContain('Source Code Structure');
    });
  });

  describe('Main Game Documentation Structure', () => {
    let content: string;

    beforeAll(() => {
      content = readFileSync(join(DOCS_PATH, 'Pitfall-Excitebike-AI-Game.md'), 'utf-8');
    });

    it('should have table of contents', () => {
      expect(content).toContain('Table of Contents');
    });

    it('should have game overview section', () => {
      expect(content).toContain('Game Overview');
      expect(content).toContain('Concept');
      expect(content).toContain('Key Features');
    });

    it('should have architecture section', () => {
      expect(content).toContain('Architecture');
      expect(content).toContain('Component Overview');
      expect(content).toContain('File Structure');
    });

    it('should have game mechanics section', () => {
      expect(content).toContain('Game Mechanics');
      expect(content).toContain('Motorcycle Physics');
      expect(content).toContain('Heat System');
      expect(content).toContain('Terrain Generation');
      expect(content).toContain('Hazards');
      expect(content).toContain('Treasures');
      expect(content).toContain('Vine Mechanics');
    });

    it('should have AI learning system section', () => {
      expect(content).toContain('AI Learning System');
      expect(content).toContain('Neural Network');
      expect(content).toContain('State Representation');
      expect(content).toContain('Action Space');
      expect(content).toContain('Q-Learning');
      expect(content).toContain('Reward System');
    });

    it('should have controls section', () => {
      expect(content).toContain('Controls');
      expect(content).toContain('Keyboard');
    });

    it('should have technical implementation section', () => {
      expect(content).toContain('Technical Implementation');
      expect(content).toContain('Phaser');
    });

    it('should have configuration section', () => {
      expect(content).toContain('Configuration');
    });

    it('should have performance section', () => {
      expect(content).toContain('Performance');
    });

    it('should have troubleshooting section', () => {
      expect(content).toContain('Troubleshooting');
    });

    it('should document physics constants', () => {
      expect(content).toContain('MAX_SPEED');
      expect(content).toContain('BRAKE_FORCE');
      expect(content).toContain('JUMP_VELOCITY');
      expect(content).toContain('GRAVITY');
    });

    it('should document AI architecture', () => {
      expect(content).toContain('128');
      expect(content).toContain('64');
      expect(content).toContain('8');
    });

    it('should document state representation values', () => {
      expect(content).toContain('Motorcycle State');
      expect(content).toContain('Terrain Ahead');
      expect(content).toContain('Hazards Ahead');
      expect(content).toContain('Treasures Ahead');
    });
  });

  describe('API Reference Structure', () => {
    let content: string;

    beforeAll(() => {
      content = readFileSync(join(DOCS_PATH, 'API-Reference.md'), 'utf-8');
    });

    it('should document NeuralNetwork class', () => {
      expect(content).toContain('NeuralNetwork');
      expect(content).toContain('forward');
      expect(content).toContain('train');
      expect(content).toContain('trainOnBatch');
      expect(content).toContain('softUpdate');
    });

    it('should document ExperienceReplay class', () => {
      expect(content).toContain('ExperienceReplay');
      expect(content).toContain('add');
      expect(content).toContain('sample');
      expect(content).toContain('size');
    });

    it('should document AIMetricsTracker class', () => {
      expect(content).toContain('AIMetricsTracker');
      expect(content).toContain('getStats');
      expect(content).toContain('addScore');
      expect(content).toContain('recordAction');
    });

    it('should document PitfallExcitebikeScene class', () => {
      expect(content).toContain('PitfallExcitebikeScene');
      expect(content).toContain('getMotorcycleState');
      expect(content).toContain('getTerrainAhead');
      expect(content).toContain('executeAIAction');
    });

    it('should include type definitions', () => {
      expect(content).toContain('Experience');
      expect(content).toContain('AIStats');
      expect(content).toContain('MotorcycleState');
      expect(content).toContain('GameState');
      expect(content).toContain('TerrainSegment');
    });

    it('should include usage examples', () => {
      expect(content).toContain('Example');
      expect(content).toContain('import');
    });
  });

  describe('Quick Start Guide Structure', () => {
    let content: string;

    beforeAll(() => {
      content = readFileSync(join(DOCS_PATH, 'Quick-Start-Guide.md'), 'utf-8');
    });

    it('should have prerequisites section', () => {
      expect(content).toContain('Prerequisites');
      expect(content).toContain('Node.js');
    });

    it('should have installation section', () => {
      expect(content).toContain('Installation');
      expect(content).toContain('npm install');
    });

    it('should have running instructions', () => {
      expect(content).toContain('Running the Game');
      expect(content).toContain('npm run dev');
    });

    it('should document controls', () => {
      expect(content).toContain('Controls');
      expect(content).toContain('Accelerate');
      expect(content).toContain('Brake');
      expect(content).toContain('Jump');
      expect(content).toContain('Toggle AI');
    });

    it('should document AI training', () => {
      expect(content).toContain('Training the AI');
      expect(content).toContain('Exploration');
      expect(content).toContain('Learning');
    });

    it('should document monitoring', () => {
      expect(content).toContain('Monitoring');
      expect(content).toContain('Statistics');
    });

    it('should have troubleshooting section', () => {
      expect(content).toContain('Troubleshooting');
    });
  });

  describe('Testing Guide Structure', () => {
    let content: string;

    beforeAll(() => {
      content = readFileSync(join(DOCS_PATH, 'Testing-Guide.md'), 'utf-8');
    });

    it('should have testing overview', () => {
      expect(content).toContain('Testing Overview');
      expect(content).toContain('Unit Tests');
      expect(content).toContain('Integration Tests');
    });

    it('should have test setup instructions', () => {
      expect(content).toContain('Test Setup');
      expect(content).toContain('vitest');
    });

    it('should have running tests section', () => {
      expect(content).toContain('Running Tests');
      expect(content).toContain('npm test');
    });

    it('should have test categories', () => {
      expect(content).toContain('Test Categories');
      expect(content).toContain('Neural Network');
      expect(content).toContain('Game State');
      expect(content).toContain('Physics');
    });

    it('should have writing tests guidance', () => {
      expect(content).toContain('Writing Tests');
      expect(content).toContain('describe');
      expect(content).toContain('it(');
      expect(content).toContain('expect');
    });

    it('should have coverage section', () => {
      expect(content).toContain('Coverage');
      expect(content).toContain('Statements');
      expect(content).toContain('Branches');
      expect(content).toContain('Functions');
      expect(content).toContain('Lines');
    });

    it('should have CI/CD integration', () => {
      expect(content).toContain('CI/CD');
      expect(content).toContain('GitHub Actions');
    });
  });

  describe('Documentation Content Quality', () => {
    it('should have consistent code examples in main docs', () => {
      const content = readFileSync(join(DOCS_PATH, 'Pitfall-Excitebike-AI-Game.md'), 'utf-8');
      
      // Check for TypeScript code blocks
      expect(content).toContain('```typescript');
    });

    it('should reference actual file paths in codebase', () => {
      const content = readFileSync(join(DOCS_PATH, 'Pitfall-Excitebike-AI-Game.md'), 'utf-8');
      
      // Should reference actual source files
      expect(content).toContain('dashboard/src/game/');
    });

    it('should have version information', () => {
      const content = readFileSync(join(DOCS_PATH, 'README.md'), 'utf-8');
      expect(content).toContain('Version');
    });

    it('should have last updated date', () => {
      const mainDoc = readFileSync(join(DOCS_PATH, 'Pitfall-Excitebike-AI-Game.md'), 'utf-8');
      expect(mainDoc).toContain('Last Updated');
    });
  });

  describe('Documentation Completeness', () => {
    it('should document all game constants from source code', () => {
      const docContent = readFileSync(join(DOCS_PATH, 'Pitfall-Excitebike-AI-Game.md'), 'utf-8');
      
      // These constants are defined in PitfallExcitebikeScene.ts
      expect(docContent).toContain('MAX_SPEED');
      expect(docContent).toContain('BRAKE_FORCE');
      expect(docContent).toContain('JUMP_VELOCITY');
      expect(docContent).toContain('GRAVITY');
      expect(docContent).toContain('HEAT_INCREASE_RATE');
      expect(docContent).toContain('HEAT_DECREASE_RATE');
      expect(docContent).toContain('OVERHEAT_THRESHOLD');
    });

    it('should document all AI action types', () => {
      const docContent = readFileSync(join(DOCS_PATH, 'Pitfall-Excitebike-AI-Game.md'), 'utf-8');
      
      // Actions from types.ts
      expect(docContent).toContain('ACCELERATE');
      expect(docContent).toContain('BRAKE');
      expect(docContent).toContain('TILT_FORWARD');
      expect(docContent).toContain('TILT_BACK');
      expect(docContent).toContain('JUMP');
      expect(docContent).toContain('NOOP');
    });

    it('should document all terrain types', () => {
      const docContent = readFileSync(join(DOCS_PATH, 'Pitfall-Excitebike-AI-Game.md'), 'utf-8');
      
      expect(docContent).toContain('ground');
      expect(docContent).toContain('ramp');
      expect(docContent).toContain('gap');
    });

    it('should document all hazard types', () => {
      const docContent = readFileSync(join(DOCS_PATH, 'Pitfall-Excitebike-AI-Game.md'), 'utf-8');
      
      expect(docContent).toContain('scorpion');
      expect(docContent).toContain('fire');
      expect(docContent).toContain('snake');
      expect(docContent).toContain('log');
    });

    it('should document all treasure types', () => {
      const docContent = readFileSync(join(DOCS_PATH, 'Pitfall-Excitebike-AI-Game.md'), 'utf-8');
      
      expect(docContent).toContain('GOLD');
      expect(docContent).toContain('DIAMOND');
      expect(docContent).toContain('MONEY_BAG');
    });

    it('should document all keyboard controls', () => {
      const docContent = readFileSync(join(DOCS_PATH, 'Pitfall-Excitebike-AI-Game.md'), 'utf-8');
      
      expect(docContent).toContain('Space');
      expect(docContent).toContain('P');
      expect(docContent).toContain('R');
      expect(docContent).toContain('S');
      expect(docContent).toContain('L');
      expect(docContent).toContain('Esc');
    });
  });
});
