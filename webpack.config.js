/**
 * Webpack Configuration for Ninja Dungeon RL
 * 
 * This configuration handles the build process for the Phaser.js game
 * with TensorFlow.js AI capabilities. It's optimized for development
 * (with HMR and source maps) and production (with code splitting).
 */

const path = require('path');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const CopyWebpackPlugin = require('copy-webpack-plugin');

module.exports = (env, argv) => {
  // Determine build mode from CLI argument
  const isProduction = argv.mode === 'production';

  return {
    // ============================================
    // Entry Points
    // ============================================
    // Main application entry - starts the Phaser game engine
    entry: {
      main: './src/main.ts'
    },

    // ============================================
    // Output Configuration
    // ============================================
    output: {
      // Use content hash for cache busting in production
      filename: '[name].[contenthash].js',
      path: path.resolve(__dirname, 'dist'),
      // Clean dist folder before each build
      clean: true,
      // Base path for all assets
      publicPath: '/'
    },

    // ============================================
    // Module Resolution
    // ============================================
    resolve: {
      // File extensions to resolve automatically
      extensions: ['.ts', '.tsx', '.js', '.jsx'],
      // Path aliases matching tsconfig.json for cleaner imports
      // e.g., import { config } from '@core/config'
      alias: {
        '@core': path.resolve(__dirname, 'src/core'),
        '@dungeon': path.resolve(__dirname, 'src/dungeon'),
        '@entities': path.resolve(__dirname, 'src/entities'),
        '@ai': path.resolve(__dirname, 'src/ai'),
        '@scenes': path.resolve(__dirname, 'src/scenes'),
        '@assets': path.resolve(__dirname, 'src/assets'),
        '@ui': path.resolve(__dirname, 'src/ui'),
        '@utils': path.resolve(__dirname, 'src/utils'),
        '@types': path.resolve(__dirname, 'src/types')
      }
    },

    // ============================================
    // Module Loaders
    // ============================================
    module: {
      rules: [
        // TypeScript loader - compiles .ts files to JavaScript
        {
          test: /\.ts$/,
          use: {
            loader: 'ts-loader',
            options: {
              // In production, skip type checking for faster builds
              // (assumes typecheck was run separately)
              transpileOnly: isProduction,
              compilerOptions: {
                // Only generate source maps in development
                sourceMap: !isProduction
              }
            }
          },
          exclude: /node_modules/
        },
        // CSS loader - allows importing CSS files
        {
          test: /\.css$/,
          use: ['style-loader', 'css-loader']
        },
        // Asset loader - handles images as separate files
        {
          test: /\.(png|svg|jpg|jpeg|gif)$/i,
          type: 'asset/resource'
        },
        // Font loader - handles web fonts
        {
          test: /\.(woff|woff2|eot|ttf|otf)$/i,
          type: 'asset/resource'
        }
      ]
    },

    // ============================================
    // Plugins
    // ============================================
    plugins: [
      // Generates index.html with injected script tags
      new HtmlWebpackPlugin({
        template: './src/index.html',
        title: 'Ninja Dungeon RL',
        favicon: false
      }),
      // Copies static assets to dist folder
      new CopyWebpackPlugin({
        patterns: [
          {
            from: 'src/static',
            to: 'static',
            // Don't error if static folder doesn't exist
            noErrorOnMissing: true
          }
        ]
      })
    ],

    // ============================================
    // Development Server
    // ============================================
    devServer: {
      static: {
        directory: path.join(__dirname, 'dist')
      },
      // Enable gzip compression
      compress: true,
      // Port for dev server
      port: 8080,
      // Hot Module Replacement for instant updates
      hot: true,
      // Auto-open browser
      open: true,
      // Support HTML5 history API
      historyApiFallback: true,
      client: {
        overlay: {
          // Show errors as overlay in browser
          errors: true,
          // Don't show warnings (too noisy)
          warnings: false
        }
      }
    },

    // ============================================
    // Optimization
    // ============================================
    optimization: {
      // Split code into chunks for better caching
      splitChunks: {
        chunks: 'all',
        cacheGroups: {
          // Separate Phaser.js into its own chunk (~1MB)
          phaser: {
            test: /[\\/]node_modules[\\/]phaser[\\/]/,
            name: 'phaser',
            priority: 20
          },
          // Separate TensorFlow.js into its own chunk (~2MB)
          tensorflow: {
            test: /[\\/]node_modules[\\/]@tensorflow[\\/]/,
            name: 'tensorflow',
            priority: 10
          },
          // Other vendor libraries
          vendors: {
            test: /[\\/]node_modules[\\/]/,
            name: 'vendors',
            priority: 1
          }
        }
      },
      // Separate runtime for better long-term caching
      runtimeChunk: 'single'
    },

    // ============================================
    // Source Maps
    // ============================================
    // Production: Full source maps for debugging in production
    // Development: Fast eval source maps with column mapping
    devtool: isProduction ? 'source-map' : 'eval-source-map',

    // ============================================
    // Performance Budgets
    // ============================================
    performance: {
      // Warn on large bundles in production only
      hints: isProduction ? 'warning' : false,
      // Maximum entry point size (2MB - Phaser + TF.js are large)
      maxEntrypointSize: 2048000,
      // Maximum individual asset size (1MB)
      maxAssetSize: 1024000
    },

    // ============================================
    // Build Output Stats
    // ============================================
    stats: {
      colors: true,
      // Reduce noise in build output
      modules: false,
      children: false,
      chunks: false,
      chunkModules: false
    }
  };
};
