// Unit and flow tests for the frontend's pure logic and the local data API.
// Uses Node's built-in test runner; esbuild (already installed by Angular) bundles each test file.
//   npm run test:unit
import { build } from 'esbuild';
import { readdirSync, mkdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '.out');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const files = readdirSync(here).filter(f => f.endsWith('.test.ts'));
await build({
  entryPoints: files.map(f => join(here, f)), outdir: out, bundle: true, platform: 'node', format: 'esm',
  target: 'node20', sourcemap: 'inline', logLevel: 'warning', outExtension: { '.js': '.mjs' },
  banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" },
});
const r = spawnSync(process.execPath, ['--test', '--enable-source-maps', ...files.map(f => join(out, f.replace(/\.ts$/, '.mjs')))], { stdio: 'inherit' });
rmSync(out, { recursive: true, force: true });
process.exit(r.status ?? 1);
