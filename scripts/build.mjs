import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const tscBin = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc');

execFileSync(process.execPath, [tscBin, '-p', path.join(root, 'tsconfig.json')], {
  cwd: root,
  stdio: 'inherit',
});

await import('./build-injected.mjs');

const testTsconfig = path.join(root, 'tsconfig.test.json');
if (fs.existsSync(testTsconfig)) {
  execFileSync(process.execPath, [tscBin, '-p', testTsconfig], {
    cwd: root,
    stdio: 'inherit',
  });
}
