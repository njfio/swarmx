/**
 * Vite configuration for Ninja Gaiden Roguelike
 * 
 * This configuration sets up the build tooling for our Phaser 3 game with:
 * - TypeScript support with strict type checking
 * - Path aliases for clean imports (@/ -> src/)
 * - Development server with hot module replacement
 * - Optimized production builds
 */
import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
  // Base public path when served in production
  base: './',
  
  // Path resolution configuration
  resolve: {
    alias: {
      '@': resolve(__dirname, './src'),
    },
  },
  
  // Development server configuration
  server: {
    port: 3000,
    host: true, // Listen on all addresses
  },
  
  // Build configuration
  build: {
    target: 'ES2020',
    outDir: 'dist',
    sourcemap: true,
    // Phaser doesn't work well with code splitting
    rollupOptions: {
      output: {
        manualChunks: undefined,
      },
    },
  },
  
  // Optimize dependencies
  optimizeDeps: {
    include: ['phaser', '@tensorflow/tfjs'],
  },
});
