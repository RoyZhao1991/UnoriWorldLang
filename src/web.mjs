// No server, external scripts or data URLs. Only trusted runtime code is in
// the script. Program data (including user strings) stays in a binary payload.
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const runtime = name => readFileSync(new URL('../runtime/' + name, import.meta.url), 'utf8');
const modules = ['vector.js','quality.js','ports.js','render.js'];
const entry = '<script type="module" src="host.js"></script>';

export function webPage({ wasm, meta, streaming, notices }, store) {
  const pages=streaming?.();
  const manifest=[], blocks=[];
  if(pages) {
    wasm=pages.wasm;
    for (const {id,split,page} of pages.parts) {
      const bytes=gzipSync(page,{level:9});
      const key='detail-'+id;
      const url=store?.(bytes);
      manifest.push([id,split,bytes.length,url]);
      if(!url)blocks.push(`<script type="application/octet-stream" id="${key}">${bytes.toString('base64')}</script>`);
    }
  }
  const vectorOnly = !meta.batches.length && !meta.sky;
  const src = runtime('host.js').replace(/^import .* from '\.\/([^']+)';$/gm, (_, name) => {
    if (!modules.includes(name)) throw new Error('Unknown runtime import ' + name);
    return '';
  });
  const scripts = modules.filter(n => (n!=='ports.js'||meta.ports) && (!vectorOnly||n!=='render.js')).map(runtime);
  if (!vectorOnly) {
    const line = "import { patchCache } from './patches.js';";
    if (!scripts.at(-1).includes(line)) throw new Error('Missing patch runtime import');
    scripts[scripts.length-1] = scripts.at(-1).replace(line, () => runtime('patches.js'));
    scripts[scripts.length-1]=scripts.at(-1).replace("import {poseBank} from './rig.js';",()=>meta.rigs?runtime('rig.js'):'');
    const imp="import {textureBank} from './textures.js';";
    if(!scripts.at(-1).includes(imp))throw Error('Missing texture module');
    scripts[scripts.length-1]=scripts.at(-1).replace(imp,()=>meta.textures ? runtime('textures.js')
      .replace("import {createInk} from './ink.js';",()=>meta.textures.some(x=>x.kind==='paint')?runtime('ink.js'):'') : '')
      .replace(/^import .* from '\.\/vector\.js';$/gm,'');
  }
  const shaders = vectorOnly || meta.output==='direct' ? [] : ['post.wgsl'].map(runtime);
  const code = scripts.concat(src).join('\n');
  const html = runtime('index.html');
  if (!html.includes(entry) || /<\/script/i.test(code)) throw new Error('Invalid web runtime template');
  const compressed = wasm.length > 65536;
  const bin = (compressed ? gzipSync(wasm,{level:9}) : Buffer.from(wasm)).toString('base64');
  const data = JSON.stringify([compressed, ...shaders]).replaceAll('<', '\\u003c');
  // Ask for an adapter while the browser is still parsing binary data.
  // Pure vector documents must never touch WebGPU.
  const warm=vectorOnly?'':`<script>const prewarm=navigator.gpu?.requestAdapter({powerPreference:'high-performance'}).catch(()=>null)</script>`;
  const legal=notices?'<template id="world-notices"><pre>'+notices.replaceAll('&','&amp;').replaceAll('<','&lt;')+'</pre></template>':'';
  return html.replace(entry, () => `${legal}${warm}<script type="application/octet-stream" id="program">${bin}</script>${blocks.join('')}
<script type="module">
const embedded = ${data}, detail = ${JSON.stringify(manifest).replaceAll('<', '\\u003c')};
${code}
</script>`);
}
