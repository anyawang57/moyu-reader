import { defineConfig } from 'vite';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, 'src');
const target = process.env.BUILD_TARGET || 'all';

const configs = {
  background: {
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      rollupOptions: {
        input: resolve(root, 'background/index.ts'),
        output: {
          entryFileNames: 'background.js',
          format: 'iife',
          inlineDynamicImports: true
        }
      },
      minify: false,
      sourcemap: true
    },
    publicDir: false
  },
  content: {
    build: {
      outDir: 'dist',
      emptyOutDir: false,
      rollupOptions: {
        input: resolve(root, 'content/content-script.ts'),
        output: {
          entryFileNames: 'content.js',
          format: 'iife',
          inlineDynamicImports: true
        }
      },
      minify: false,
      sourcemap: true
    },
    publicDir: false
  },
  options: {
    build: {
      outDir: 'dist',
      emptyOutDir: false,
      rollupOptions: {
        input: resolve(root, 'options/options.ts'),
        output: {
          entryFileNames: 'options/options.js',
          format: 'iife',
          inlineDynamicImports: true
        }
      },
      minify: false,
      sourcemap: true
    },
    publicDir: false
  }
} as const;

const config = target === 'all' ? configs.background : configs[target as keyof typeof configs];
if (!config) throw new Error('BUILD_TARGET must be background | content | options | all');

export default defineConfig(config);
