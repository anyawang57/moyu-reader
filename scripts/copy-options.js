import { mkdir, copyFile } from 'fs/promises';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const outDir = join(root, 'dist', 'options');
const src = join(root, 'src', 'options', 'index.html');
const dest = join(outDir, 'index.html');

await mkdir(outDir, { recursive: true });
await copyFile(src, dest);
console.log('Copied src/options/index.html -> dist/options/index.html');
