// No server, external scripts or data URLs. Only trusted runtime code is in
// the script. Program data (including user strings) stays in a binary payload.
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const runtime = name => readFileSync(new URL('../runtime/' + name, import.meta.url), 'utf8');
const modules = ['vector.js','quality.js','render.js'];
const entry = '<script type="module" src="host.js"></script>';

export function webPage({ wasm, meta }) {
  const vectorOnly = !meta.batches.length && !meta.sky;
  const src = runtime('host.js').replace(/^import .* from '\.\/([^']+)';$/gm, (_, name) => {
    if (!modules.includes(name)) throw new Error('Unknown runtime import ' + name);
    return '';
  });
  const scripts = modules.filter(n => !vectorOnly || n !== 'render.js').map(runtime);
  if (!vectorOnly) {
    const line = "import { patchKernel, patchCache } from './patches.js';";
    if (!scripts.at(-1).includes(line)) throw new Error('Missing patch runtime import');
    scripts[scripts.length-1] = scripts.at(-1).replace(line, () => runtime('patches.js'));
  }
  const shaders = vectorOnly ? [] : ['render.wgsl','post.wgsl'].map(runtime);
  const code = scripts.concat(src).join('\n');
  const html = runtime('index.html');
  if (!html.includes(entry) || /<\/script/i.test(code)) throw new Error('Invalid web runtime template');
  const compressed = wasm.length > 65536;
  const bin = (compressed ? gzipSync(wasm) : Buffer.from(wasm)).toString('base64');
  const data = JSON.stringify([compressed, ...shaders]).replaceAll('<', '\\u003c');
  return html.replace(entry, () => `<script type="application/octet-stream" id="program">${bin}</script>
<script type="module">
const embedded = ${data};
${code}
</script>`);
}
