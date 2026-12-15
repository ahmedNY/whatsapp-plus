import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const entry = path.join(root, 'src', 'injected', 'whatsapp-mod.ts');
const outFile = path.join(root, 'dist', 'injected', 'whatsapp-mod.js');

fs.mkdirSync(path.dirname(outFile), { recursive: true });

await esbuild.build({
  entryPoints: [entry],
  outfile: outFile,
  bundle: true,
  format: 'iife',
  target: ['chrome120'],
  platform: 'browser',
  minify: false,
  sourcemap: false,
});

console.log(`Bundled injected script -> ${outFile}`);
