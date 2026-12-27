// Build with the branch's regular web host, then include local controls offline.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const out = resolve(process.argv[2] ?? 'dist/inlet.html');
const dir = mkdtempSync(join(tmpdir(), 'wl-water-'));
try {
  const page = join(dir, 'inlet.html');
  execFileSync(process.execPath, ['wl.mjs', 'web', 'examples/water/main.wl',
    '--notice', 'examples/shared/maps/SOURCES.md', '-o', page, '--verify'],
    { cwd: root, stdio: 'inherit' });
  const controls = read('./controls.html')
    .replace('/*COMPARE*/', () => read('./compare.js'))
    .replace('/*PROFILES*/', () => read('../../toolkits/water/profiles.mjs').replace(/^export /gm, ''));
  const html = readFileSync(page, 'utf8').replace('lang="en"', 'lang="zh-CN"');
  if (!html.includes('</body>')) throw Error('Cannot locate web host body');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html.replace('</body>', () => controls + '</body>'));
  console.log('Water comparison written to', out);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
