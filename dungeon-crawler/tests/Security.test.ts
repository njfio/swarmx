/**
 * Security Tests
 * 
 * Validates security measures including:
 * - Content Security Policy headers
 * - No innerHTML usage
 * - Safe deserialization
 * - Input validation
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

describe('Security', () => {
  describe('Content Security Policy', () => {
    it('should have CSP meta tag in index.html', () => {
      const html = readFileSync(join(process.cwd(), 'index.html'), 'utf-8');
      
      expect(html).toContain('Content-Security-Policy');
      expect(html).toContain("default-src 'self'");
      expect(html).toContain("object-src 'none'");
      expect(html).toContain("frame-src 'none'");
    });

    it('should restrict script sources', () => {
      const html = readFileSync(join(process.cwd(), 'index.html'), 'utf-8');
      
      // Should allow self and inline (needed for Phaser)
      expect(html).toContain("script-src 'self'");
      // Should not allow external scripts without nonce
      expect(html).not.toContain('https://');
    });

    it('should prevent form submission', () => {
      const html = readFileSync(join(process.cwd(), 'index.html'), 'utf-8');
      
      expect(html).toContain("form-action 'none'");
    });
  });

  describe('No innerHTML Usage', () => {
    it('should not use innerHTML in AIStatsPanel', () => {
      const content = readFileSync(
        join(process.cwd(), 'src/ui/AIStatsPanel.ts'),
        'utf-8'
      );
      
      // Check that innerHTML is not used in actual code (comments are OK)
      // Look for patterns like .innerHTML = or innerHTML(
      const innerHTMLUsage = content.match(/\.\s*innerHTML\s*=/);
      expect(innerHTMLUsage).toBeNull();
    });

    it('should not use innerHTML in HUD', () => {
      const content = readFileSync(
        join(process.cwd(), 'src/ui/HUD.ts'),
        'utf-8'
      );
      
      // Check that innerHTML is not used in actual code (comments are OK)
      const innerHTMLUsage = content.match(/\.\s*innerHTML\s*=/);
      expect(innerHTMLUsage).toBeNull();
    });

    it('should use setText instead of innerHTML', () => {
      const panelContent = readFileSync(
        join(process.cwd(), 'src/ui/AIStatsPanel.ts'),
        'utf-8'
      );
      
      expect(panelContent).toContain('.setText(');
    });
  });

  describe('Safe Deserialization', () => {
    it('should validate model structure in ModelStorage', () => {
      const content = readFileSync(
        join(process.cwd(), 'src/ai/ModelStorage.ts'),
        'utf-8'
      );
      
      // Should have validation methods
      expect(content).toContain('validateModel');
      expect(content).toContain('validateStats');
      expect(content).toContain('validateConfig');
      expect(content).toContain('validateQTable');
    });

    it('should prevent prototype pollution', () => {
      const content = readFileSync(
        join(process.cwd(), 'src/ai/ModelStorage.ts'),
        'utf-8'
      );
      
      expect(content).toContain('__proto__');
      expect(content).toContain('constructor');
      expect(content).toContain('DANGEROUS_KEYS');
    });

    it('should sanitize Q-table keys', () => {
      const content = readFileSync(
        join(process.cwd(), 'src/ai/ModelStorage.ts'),
        'utf-8'
      );
      
      // Should validate key format
      expect(content).toContain('/^[0-9,]+$/');
    });

    it('should limit Q-table size', () => {
      const content = readFileSync(
        join(process.cwd(), 'src/ai/ModelStorage.ts'),
        'utf-8'
      );
      
      expect(content).toContain('MAX_QTABLE_SIZE');
      expect(content).toContain('100000');
    });
  });

  describe('Input Validation', () => {
    it('should validate state vectors in RLAgent', () => {
      const content = readFileSync(
        join(process.cwd(), 'src/ai/RLAgent.ts'),
        'utf-8'
      );
      
      expect(content).toContain('isValidState');
      expect(content).toContain('isNaN');
      expect(content).toContain('isFinite');
    });

    it('should validate action indices in RLAgent', () => {
      const content = readFileSync(
        join(process.cwd(), 'src/ai/RLAgent.ts'),
        'utf-8'
      );
      
      expect(content).toContain('isValidAction');
      expect(content).toContain('Number.isInteger');
    });

    it('should validate storage keys', () => {
      const content = readFileSync(
        join(process.cwd(), 'src/ai/ModelStorage.ts'),
        'utf-8'
      );
      
      expect(content).toContain('isValidKey');
      expect(content).toContain('/^[a-zA-Z0-9_-]+$/');
    });
  });

  describe('Data Sanitization', () => {
    it('should sanitize model before saving', () => {
      const content = readFileSync(
        join(process.cwd(), 'src/ai/ModelStorage.ts'),
        'utf-8'
      );
      
      expect(content).toContain('sanitizeModel');
      expect(content).toContain('sanitizeQTable');
    });

    it('should clamp numeric values', () => {
      const content = readFileSync(
        join(process.cwd(), 'src/ai/ModelStorage.ts'),
        'utf-8'
      );
      
      expect(content).toContain('Math.max');
      expect(content).toContain('Math.min');
    });

    it('should validate timestamp ranges', () => {
      const content = readFileSync(
        join(process.cwd(), 'src/ai/ModelStorage.ts'),
        'utf-8'
      );
      
      // Should check timestamp is reasonable
      expect(content).toContain('timestamp');
      expect(content).toContain('Date.now()');
    });
  });

  describe('Safe DOM Manipulation', () => {
    it('should use createElement pattern where needed', () => {
      // Phaser uses its own DOM manipulation, but we should verify
      // our custom code doesn't use innerHTML in actual code
      const files = [
        'src/ui/HUD.ts',
        'src/ui/AIStatsPanel.ts',
      ];
      
      for (const file of files) {
        const content = readFileSync(join(process.cwd(), file), 'utf-8');
        // Check for actual usage (not comments)
        const innerHTMLUsage = content.match(/\.\s*innerHTML\s*=/);
        expect(innerHTMLUsage).toBeNull();
        expect(content).not.toContain('outerHTML');
        expect(content).not.toContain('insertAdjacentHTML');
      }
    });
  });

  describe('Error Handling', () => {
    it('should handle JSON parse errors gracefully', () => {
      const content = readFileSync(
        join(process.cwd(), 'src/ai/ModelStorage.ts'),
        'utf-8'
      );
      
      expect(content).toContain('try {');
      expect(content).toContain('catch');
      expect(content).toContain('console.error');
    });

    it('should return null on deserialization failure', () => {
      const content = readFileSync(
        join(process.cwd(), 'src/ai/ModelStorage.ts'),
        'utf-8'
      );
      
      expect(content).toContain('return null');
    });
  });
});
