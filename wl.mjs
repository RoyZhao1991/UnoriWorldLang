#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile, defaultRead, checkOnly, drainCommands, trapMessage } from './src/compile.mjs';
import { CompileError } from './src/diag.mjs';
import { dumpIr } from './src/dump.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const USAGE = `UnoriWorldLang (wl)
  wl catalog [module or term] [--json]                find standard modules, signatures and source examples
  wl check   <file.wl> [--json]                       type, effect and shader link checks
  wl web     <file.wl> [-o page.html] [--verify] [--gpu-check] [--stream] offline HTML or HTTP detail pages
  wl build   <file.wl> [-o out.wasm] [-O0] [--verify] one self-contained .wasm (code, shaders, meshes, spatial index)
  --notice <file>   append author-provided legal text to web/build (repeatable)
  wl run     <file.wl> [--port 8420] [-O0]            serve locally; rebuild on input changes
  wl exec    <file.wl> [--ticks 600] [-O0]            run the simulation headless and print its state
  wl verify  <file.wl> [--json]                       prove the optimized code equivalent; list every check site
  wl inspect <file.wl> [--ir|--wgsl|--proofs|--meta|--parts] [-O0]   compiler output (default: build report)`;

export function serve(entry, { port = 0, ...options } = {}) {
  const types = { html: 'text/html', js: 'text/javascript', wgsl: 'text/plain' }, files = { '/': 'index.html', '/host.js': 'host.js', '/quality.js': 'quality.js', '/vector.js': 'vector.js', '/textures.js':'textures.js', '/ink.js':'ink.js', '/ports.js':'ports.js', '/render.js': 'render.js', '/rig.js':'rig.js', '/patches.js':'patches.js', '/post.wgsl': 'post.wgsl' };
  // Keep one successful build. Compare content, including transitive
  // imports and external meshes, even after a same-size rapid edit.
  let cached;
  function program() {
    const opts={...options,...srv.options};
    const read=opts.readFile ?? defaultRead;
    const source=new Map();
    const readFile=path=>{
      if(!source.has(path))source.set(path,read(path));
      return source.get(path);
    };
    if(cached && Object.keys(opts).length===Object.keys(cached.opts).length &&
        Object.keys(opts).every(k=>opts[k]===cached.opts[k])) {
      try {
        if([...cached.source].every(([p,s])=>readFile(p)===s))return cached.build;
      } catch { /* removed input: compile the new import graph for diagnostics */ }
    }
    const build=compile(entry,{...opts,readFile});
    cached={build,opts,source};
    return build;
  }
  const srv = createServer((req, res) => {
    const p = new URL(req.url, 'http://x').pathname, send = (code, type, body) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
    if (p === '/program.wasm') { try { const c = program(); srv.last = c; if (c.diags.list.length) console.log(c.diags.render()); return send(200, 'application/wasm', c.wasm); } catch (e) { console.error(e.message); return send(500, 'text/plain; charset=utf-8', e.message); } }
    if (!files[p]) return send(404, 'text/plain', 'not found'); const f = files[p]; send(200, types[f.split('.').at(-1)] + '; charset=utf-8', readFileSync(join(ROOT, 'runtime', f)));
  });
  srv.stop = () => { srv.close(); srv.closeAllConnections(); };
  return new Promise((ok, no) => srv.on('error', no).listen(port, '127.0.0.1', () => ok(Object.assign(srv, { url: `http://localhost:${srv.address().port}/` }))));
}

export function instantiate(c) {
  const { exports: X } = new WebAssembly.Instance(new WebAssembly.Module(c.wasm)), i32 = new Int32Array(X.memory.buffer), f32 = new Float32Array(X.memory.buffer), M = c.meta;
  const guard = f => { try { return f(); } catch (e) { throw new Error('trap: ' + trapMessage(M.sites, i32[0], e.message)); } };
  return { X, i32, f32, meta: M, init: () => guard(X.init), tick: () => guard(X.tick), view: (a = 0, w = 1280, h = 720) => guard(() => X.view(a, w, h)), key: (k, d) => guard(() => X.key(M.keys[k], d)), pointer: (...a) => guard(() => X.pointer(...a)), drain: () => drainCommands(i32, f32, M.layout, M.strings),
    state(n) { const s = M.state[n], v = Array.from((/i32|bool/.test(s.type) ? i32 : f32).subarray(s.addr >> 2, (s.addr >> 2) + s.words)); return v.length === 1 ? v[0] : v; },
    hash() { const [a, b] = M.stateRange; let h = 2166136261; for (let i = a >> 2; i < b >> 2; i++) h = Math.imul(h ^ i32[i], 16777619); return (h >>> 0).toString(16); } };
}

async function main([cmd, file, ...rest]) {
  const flag = n => rest.includes(n), arg = (n, d) => { const i = rest.indexOf(n); return i < 0 ? d : rest[i + 1]; }, opt = !flag('-O0');
  if (cmd === 'catalog') {
    const {showCatalog} = await import('./src/catalog.mjs');
    return showCatalog(file ? [file, ...rest] : []);
  }
  if (!cmd || !file) { console.log(USAGE); process.exit(cmd && cmd !== 'help' ? 2 : 0); }
  if (cmd === 'check') { const d = checkOnly(file); if (flag('--json')) console.log(JSON.stringify(d.json(), null, 2)); else console.log(d.list.length ? d.render() + `\n\n${d.errors.length} error(s), ${d.list.length - d.errors.length} warning(s)` : 'ok'); process.exit(d.errors.length ? 1 : 0); }
  if (cmd === 'run') { const s = await serve(file, { port: +arg('--port', 8420), opt }); console.log(`${file} at ${s.url}  (edit the source and reload; Ctrl+C stops)`); return; }
  if (!['web', 'build', 'exec', 'inspect', 'verify'].includes(cmd)) { console.error(`unknown command ${cmd}\n${USAGE}`); process.exit(2); }
  const assetNotices=[];
  for(let i=0;i<rest.length;i++)if(rest[i]==='--notice'){
    if(!['build','web'].includes(cmd)||!rest[i+1]||rest[i+1].startsWith('-'))throw Error('--notice requires a file and web or build');
    const note=readFileSync(rest[++i],'utf8');
    if(!note.trim())throw Error('Empty notice');
    assetNotices.push(note);
  }
  const proof = cmd === 'verify' || flag('--verify') ? await import('./verify/index.mjs') : null, c = compile(file, { opt, assetNotices, verify: proof?.validate, portable: cmd === 'web', inspectParts: cmd === 'inspect' && flag('--parts') }); if (c.diags.list.length) console.error(c.diags.render() + '\n');
  if (cmd === 'web') {
    if (proof && !c.proof?.ok) throw new Error('Verification failed. No web page written.');
    const out = resolve(arg('-o', file.replace(/\.wl$/, '') + '.html'));
    if (!/\.html?$/i.test(out) || out === resolve(file)) throw new Error('Choose a separate .html file');
    const { webPage } = await import('./src/web.mjs');
    const chunks=new Map();
    const page=webPage(c,flag('--stream') ? bytes=>{
      const name=createHash('sha256').update(bytes).digest('hex')+'.wlp';
      chunks.set(name,bytes);
      return name;
    } : undefined);
    if (flag('--gpu-check')) {
      const { checkPage } = await import('./src/chrome.mjs');
      await checkPage(page,chunks);
      console.error('WebGPU preflight passed');
    }
    for(const [name,bytes] of chunks) writeFileSync(join(dirname(out),name),bytes);
    writeFileSync(out, page);
    console.log(`${out}  ${(Buffer.byteLength(page) / 1024).toFixed(0)} KiB ${chunks.size ? `HTTP HTML + ${chunks.size} detail pages` : 'offline HTML'}`);
  }
  if (cmd === 'build') { const out = resolve(arg('-o', file.replace(/\.wl$/, '') + '.wasm')); writeFileSync(out, c.wasm); console.log(`${out}  ${(c.wasm.length / 1024).toFixed(0)} KiB in ${c.ms.total} ms`); }
  if (proof && c.proof) { // stderr keeps `verify --json` clean
    const { ok, errors, kept, stats: s } = c.proof; for (const e of errors) console.error(`refused: ${e.message}${e.site ? ` (${c.meta.sites[e.site - 1].msg})` : ''}${e.witness ? `\n  witness: ${e.witness}` : ''}`);
    console.error(ok ? `verified: ${s.functions} functions, ${s.certificates} certificates (${s.clauses} clauses, ${s.steps} steps) in ${c.ms.verify.toFixed(0)} ms${kept.length ? `; ${kept.length} check(s) kept because their proof failed` : ''}` : 'not verified: the unoptimized code is used instead'); if (!ok) process.exitCode = 1;
  }
  if (cmd === 'verify') {
    const sites = proof.siteReport(c); if (flag('--json')) return console.log(JSON.stringify({ ok: c.proof.ok, kept: c.proof.kept, stats: c.proof.stats, sites }, null, 1));
    for (const s of sites) console.log(`${s.status.padEnd(11)}  ${s.path}:${s.line}:${s.col}  ${s.msg}${s.agrees ? '' : `  (the validator says ${s.checked})`}`); return console.log(Object.entries(c.report.sites).map(([k, n]) => `${n} ${k}`).join(', ')); }
  if (cmd === 'exec') { const p = instantiate(c); p.init(); const n = +arg('--ticks', 600); for (let i = 0; i < n; i++) { p.tick(); p.drain().prints.forEach(x => console.log(x)); } for (const k of Object.keys(c.meta.state)) { const v = p.state(k); console.log(`${k} = ${Array.isArray(v) ? v.slice(0, 8).join(', ') + (v.length > 8 ? `, ... (${v.length} words)` : '') : v}`); } console.log(`state hash ${p.hash()} after ${n} ticks`); }
  if (cmd === 'inspect') {
    if (flag('--ir')) return console.log(dumpIr(c.ir)); if (flag('--wgsl')) return console.log(c.wgsl);
    if (flag('--parts')) return console.log(JSON.stringify(c.parts,null,2));
    if (flag('--meta')) return console.log(JSON.stringify(c.meta, null, 1));
    if (flag('--proofs')) { for (const o of c.obligations) if (!o.lib) { const { path, line, col } = c.meta.sites[o.id - 1]; console.log(`${o.status.padEnd(11)}  ${path}:${line}:${col}  ${o.msg}`); }
      console.log(Object.entries(c.report.sites).map(([k, n]) => `${n} ${k}`).join(', ') + ' (including the runtime library)'); return; }
    console.log(JSON.stringify(c.report, null, 2));
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).catch(e => { console.error(e instanceof CompileError || e.message.startsWith('trap') || e.code ? e.message : e.stack); process.exit(1); });
