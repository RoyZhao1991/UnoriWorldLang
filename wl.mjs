#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile, defaultRead, checkOnly, drainCommands, trapMessage } from './src/compile.mjs';
import { CompileError } from './src/diag.mjs';
import {requireVerification} from './src/scene-link.mjs';
import {webPage as previewPage} from './src/web.mjs';
import {assetBytes} from './src/presentation.mjs';
import { dumpIr } from './src/dump.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const USAGE = `UnoriWorldLang (wl)
  wl outline <text> -o path.wl [--count N] [--font family]   bake closed contours for offline use
  node toolkits/assets/import.mjs model.glb -o NEW_DIRECTORY    after npm ci --prefix toolkits/assets --ignore-scripts
  wl matter "轻微氧化的拉丝铜" [--with JSON]               resolve and explain a physical material
  wl catalog [module or term] [--json]                find standard modules, signatures and source examples
  wl docs    [TERM|JSON] [--compact]                 search manuals, query {"api":"rect"} or {"lookup":["for","round","@keys"]}
  wl isolate <file.wl> --equation NAME --domain '[xmin,xmax,ymin,ymax]' [--parameters '[]'] [--target '[0,0]'] [--limit N]
  wl invert  <file.wl> --equation NAME --domain '[xmin,xmax,ymin,ymax]' [--parameters '[]'] --targets '[[x,y],...]' [--grid '[16,16]'] [--capacity 8] [--verify]
  wl check   <file.wl> [--json|--session]             check once or read JSON lines, group files with {"edits":[...]}
  wl check   <file.wl> --context NAME|JSON            bound source sites or current diagnostics
  wl check   <file.wl> --find TERM                    locate literal source matches for position queries
  wl check   <file.wl> --session [--compact|--reuse-lines]    group source matches or reuse earlier full lines
  wl check   <file.wl> --session [--semantic-cache|--explain]   try typed reuse or explain each function check
  wl check   <file.wl> --session --semantic-cache=checks        keep a successful check for follow-up queries
  wl fix     <file.wl> [-o NEW_FILE.wl] [--json]      preview exact count repairs or write a checked copy
  wl web     <file.wl> [-o page.html] [--verify] [--gpu-check] [--stream] offline HTML or HTTP detail/scene pages
  wl build   <file.wl> [-o out.wasm] [-O0] [--verify] one self-contained .wasm (code, shaders, meshes, spatial index)
  --notice <file>   append author-provided legal text to web/build (repeatable)
  --cache-visibility          permit an exact 4-byte/pixel visibility cache when eligible
  --release [--sign NAME]     compact web/build, optionally sign the final artifact
  --minify                    optional Terser identifier mangling for web --release
  wl keygen --name NAME [--import encrypted.pem]     create or import a local P-256 key
  wl check-signature <file> [--key public.pub] [--json]  offline HTML/Wasm verification
  wl run     <file.wl> [--port 8420] [-O0]            serve locally; rebuild on input changes
  wl exec    <file.wl> [--ticks 600] [-O0] [--gpu]    run headless (Chrome automatic for readback/checkpoint)
  wl verify  <file.wl> [--json]                       prove the optimized code equivalent; list every check site
  wl contract <file.wl>                               run presentation behaviour checks separately
  wl refs     <file.wl> --id NAME                      find references in presentation literals
  wl edit     <file.wl> --id ID --field title --value JSON -o NEW_FILE.wl
  wl inspect <file.wl> --render-plan [--viewport WxH] [--compact|--focus material]
  wl inspect <file.wl> [--equations [--focus name [--observe JSON]]|--impact name [--through [--to target]]|--domains|--ir|--wgsl|--proofs|--meta|--parts] [-O0]   compiler output (default: build report)`;

export function serve(entry, { port = 0, ...options } = {}) {
  const types = { html: 'text/html', js: 'text/javascript', wgsl: 'text/plain' }, files = { '/ray-cloud.js':'ray-cloud.js', '/ray-deform.js':'ray-deform.js', '/ray-geometry.js':'ray-geometry.js', '/cinema.js':'cinema.js', '/': 'index.html', '/host.js': 'host.js', '/quality.js': 'quality.js', '/vector.js': 'vector.js', '/textures.js':'textures.js', '/ink.js':'ink.js', '/ports.js':'ports.js', '/scene-switch.js':'scene-switch.js', '/scene-preload.js':'scene-preload.js', '/scene-plan.js':'scene-plan.js', '/scene-pool.js':'scene-pool.js', '/scene-device.js':'scene-device.js', '/render.js': 'render.js', '/device.js':'device.js', '/rig.js':'rig.js', '/patches.js':'patches.js', '/post.wgsl': 'post.wgsl' };
  files['/programs.js']='programs.js';
  files['/diagnostics.js']='diagnostics.js';
  files['/mesh.js']='mesh.js';
  // A custom host may reuse a mutable buffer between calls. Keep our
  // previous snapshot independent, and never use size or mtime as identity.
  function binary(read=readFileSync){
    const data=new Map();
    function get(path){
      if(!data.has(path)){
        const bytes=read(path);
        data.set(path,read===readFileSync?bytes:Buffer.from(assetBytes(bytes)));
      }
      return data.get(path);
    }
    function matches(previous){
      for(const [path,old] of previous)if(!get(path).equals(old))return false;
      return true;
    }
    return {data,get,matches};
  }
  // Keep one successful build. Compare all input files, including transitive
  // imports, meshes, texture maps and embedded presentation resources.
  let cached;
  function program() {
    const opts={...options,...srv.options};
    const read=opts.readFile ?? defaultRead;
    const source=new Map(),images=binary(opts.readImage);
    const assets=opts.readImage===opts.readAsset?images:binary(opts.readAsset);
    const readFile=path=>{
      if(!source.has(path))source.set(path,read(path));
      return source.get(path);
    };
    if(cached && Object.keys(opts).length===Object.keys(cached.opts).length &&
        Object.keys(opts).every(k=>opts[k]===cached.opts[k])) {
      try {
        if([...cached.source].every(([p,s])=>readFile(p)===s)&&
           images.matches(cached.images)&&(images===assets||assets.matches(cached.assets)))return cached.build;
      } catch { /* removed input: compile the new import graph for diagnostics */ }
    }
    const build=compile(entry,{stableShaderNames:true,...opts,readFile,readImage:images.get,readAsset:assets.get});
    cached={build,opts,source,images:images.data,assets:assets.data};
    return build;
  }
  const srv = createServer((req, res) => {
    const p = new URL(req.url, 'http://x').pathname, send = (code, type, body) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
    if(p==='/'){
      try{
        const build=program();
        if(build.meta.presentation||build.meta.universe){srv.last=build;return send(200,'text/html; charset=utf-8',previewPage(build));}
      }catch{/* Keep the existing diagnostic route for invalid source. */}
    }
    if (p === '/program.wasm') { try { const c = program(); srv.last = c; if (c.diags.list.length) console.log(c.diags.render()); return send(200, 'application/wasm', c.wasm); } catch (e) { console.error(e.message); return send(500, 'text/plain; charset=utf-8', e.message); } }
    if (!files[p]) return send(404, 'text/plain', 'not found'); const f = files[p]; send(200, types[f.split('.').at(-1)] + '; charset=utf-8', readFileSync(join(ROOT, 'runtime', f)));
  });
  srv.stop = () => { srv.close(); srv.closeAllConnections(); };
  return new Promise((ok, no) => srv.on('error', no).listen(port, '127.0.0.1', () => ok(Object.assign(srv, { url: `http://localhost:${srv.address().port}/` }))));
}

export function instantiate(c) {
  const { exports: X } = new WebAssembly.Instance(new WebAssembly.Module(c.wasm)), i32 = new Int32Array(X.memory.buffer), f32 = new Float32Array(X.memory.buffer), M = c.meta;
  const guard = f => { try { return f(); } catch (e) { throw new Error('trap: ' + trapMessage(M.sites, i32[0], e.message)); } };
  return { X, i32, f32, meta: M, init: () => guard(X.init), tick: () => guard(X.tick), view: (a = 0, w = 1280, h = 720) => guard(() => X.view(a, w, h)), key: (k, d) => guard(() => X.key(M.keys[k], d)), pointer: (...a) => guard(() => X.pointer(...a)), ...(X.touch?{touch:(...a)=>guard(()=>X.touch(...a))}:{}), drain: () => drainCommands(i32, f32, M.layout, M.strings),
    state(n) { const s = M.state[n], v = Array.from((/i32|bool/.test(s.type) ? i32 : f32).subarray(s.addr >> 2, (s.addr >> 2) + s.words)); return v.length === 1 ? v[0] : v; },
    hash() { const [a, b] = M.stateRange; let h = 2166136261; for (let i = a >> 2; i < b >> 2; i++) h = Math.imul(h ^ i32[i], 16777619); return (h >>> 0).toString(16); } };
}

function execTicks(args) {
  let ticks=600,seen=false;
  for(let i=0;i<args.length;i++){
    const option=args[i];
    if(option==='--ticks'){
      const value=args[++i];
      if(seen || !/^\d+$/.test(value??'') || !Number.isSafeInteger(Number(value)))
        throw Error('--ticks requires one non-negative safe integer in decimal notation');
      ticks=Number(value);
      seen=true;
    }else if(!['--gpu','-O0','--verify'].includes(option))throw Error('Invalid exec option: '+option);
  }
  return ticks;
}

// Also runs inside the offline page. Keep the full state in its Wasm memory,
// even for multi-million-element tables. Only the preview crosses DevTools.
function stateLines({meta,i32,f32}) {
  return Object.entries(meta.state).map(([name,{addr,words,type}])=>{
    const start=addr>>2,view=/i32|bool/.test(type)?i32:f32;
    const preview=view.subarray(start,start+Math.min(words,8)).join(', ');
    return name+' = '+preview+(words>8?', ... ('+words+' words)':'');
  });
}

async function execute(c,ticks,gpu) {
  if(!gpu && !c.meta.compute?.readbacks?.length && !c.meta.checkpoint && !c.meta.residency){
    const p=instantiate(c);
    p.init();
    for(let i=0;i<ticks;i++){
      p.tick();
      for(const line of p.drain().prints)console.log(line);
    }
    return {lines:stateLines(p),hash:p.hash()};
  }
  const {withManualPage}=await import('./src/chrome.mjs');
  return withManualPage(previewPage(c),async page=>{
    // Batch long runs so a slow GPU cannot consume the entire DevTools
    // timeout in one request, and flush printed lines in execution order.
    let remaining=ticks;
    do{
      const count=Math.min(remaining,128);
      // Residency is decided by the union of visible levels and prefetches.
      // Give each simulated step a view in programs that consume its status.
      const trap=await page.ev(`(async()=>{
        if(wl.prog.meta.residency){
          for(let i=0;i<${count} && !wl.trap;i++){
            await wl.step(1);
            if(wl.prog.sections.detail){
              wl.prog.X.view(0,960,540);
              await wl.prog.sections.detail.request(true);
              wl.frame(0,true);
            }else wl.frame(0);
          }
        }else await wl.step(${count});
        return wl.trap;
      })()`,120000);
      for(const entry of page.log.splice(0)){
        if(entry.type==='log')console.log(entry.text);
        else page.log.push(entry);
      }
      if(trap)throw Error('trap: '+trap);
      remaining-=count;
    }while(remaining>0);
    return page.ev(`({lines:(${stateLines})(wl.prog),hash:wl.hash()})`);
  });
}

async function main([cmd, file, ...rest]) {
  const flag = n => rest.includes(n), arg = (n, d) => { const i = rest.indexOf(n); return i < 0 ? d : rest[i + 1]; }, opt = !flag('-O0');
  const required = name => {
    const value = arg(name);
    if (!value || value.startsWith('-') || rest.indexOf(name) !== rest.lastIndexOf(name))
      throw Error(name+' requires exactly one value');
    return value;
  };
  if(cmd!=='inspect'&&flag('--observe')){
    console.error('--observe requires inspect');process.exitCode=1;return;
  }
  if(flag('--viewport')&&!flag('--render-plan'))throw Error('--viewport requires --render-plan');
  if(flag('--render-plan')){
    if(cmd!=='inspect')throw Error('--render-plan requires inspect');
    const viewport=flag('--viewport')?required('--viewport'):undefined;
    const focus=flag('--focus')?required('--focus'):undefined,compact=flag('--compact');
    const allowed=new Set(['--render-plan','-O0','--viewport',viewport,'--compact','--focus',focus]);
    if(rest.some(x=>!allowed.has(x))||new Set(rest).size!==rest.length||(compact&&focus!==undefined))
      throw Error('Use inspect --render-plan [--viewport WIDTHxHEIGHT] [--compact|--focus material] [-O0]');
    const {inspectRender,selectRender}=await import('./src/render-plan.mjs');
    const c=compile(file,{opt,portable:true});
    if(c.diags.list.length)console.error(c.diags.render());
    console.log(JSON.stringify(selectRender(inspectRender(c,viewport,instantiate),{focus,compact})));
    return;
  }
  if (cmd === 'matter' || (cmd === 'catalog' && file==='matter')) {
    const {resolveMatter,searchMatter,pack,declaration,units,limits,lawUnits} = await import('./src/matter.mjs');
    if (cmd === 'catalog') {
      const items=searchMatter(arg('--find',''));
      console.log(flag('--json')?JSON.stringify({items,units,limits,lawUnits},null,2):items.map(m=>[m.id,m.group,m.name,m.structure].join('  ')).join('\n'));
      return;
    }
    const recipe=resolveMatter(file,JSON.parse(flag('--with')?required('--with'):'{}'));
    console.log(JSON.stringify({...recipe,packet:pack(recipe.profile),source:declaration(recipe.profile),units,lawUnits},null,2));
    return;
  }
  if (cmd === 'outline') {
    for(let i=0;i<rest.length;i+=2){
      if (!['-o','--count','--font'].includes(rest[i])) throw Error('Unknown outline option '+rest[i]);
      required(rest[i]);
    }
    const out=required('-o'), count=Number(arg('--count','1024'));
    if(!out.endsWith('.wl') || !Number.isSafeInteger(count) || count<3) throw Error('Expected a .wl output and an integer sample count >= 3');
    const {textOutline}=await import('./src/outline.mjs');
    writeFileSync(out,await textOutline(file,count,arg('--font')));
    return;
  }
  if (cmd === 'keygen') {
    if (file !== '--name' || !rest[0] || (rest.length !== 1 && (rest.length !== 3 || rest[1] !== '--import')))
      throw Error('Usage: wl keygen --name NAME [--import encrypted.pem]');
    const {addKey} = await import('./src/author.mjs');
    const result = await addKey(rest[0], flag('--import') ? required('--import') : undefined);
    console.log(result.publicKey, result.kid);
    return;
  }
  if (cmd === 'check-signature') {
    const json = flag('--json');
    let result;
    try {
      if (!file || rest.length !== Number(json) + 2 * Number(flag('--key'))) throw Error('Invalid arguments');
      const {checkFile} = await import('./src/signature.mjs');
      const key = flag('--key') ? (await import('./src/author.mjs')).publicKey(required('--key')) : undefined;
      result = checkFile(file, key);
    } catch { result = {status:'INVALID', reason:'INPUT_OR_KEY'}; }
    console.log(json ? JSON.stringify(result) : [result.status,result.reason,result.kid].filter(Boolean).join(' '));
    if (result.status !== 'VERIFIED') process.exitCode = 1;
    return;
  }
  // A misspelled signing option must never silently produce an unsigned artifact.
  if (['build','web'].includes(cmd)) {
    const flags = ['--release','--verify','-O0','--cache-visibility'];
    if (cmd === 'web') flags.push('--gpu-check','--stream','--minify');
    for (let i=0; i<rest.length; i++) {
      const name = rest[i];
      if (['--sign','-o','--notice'].includes(name)) {
        if (name !== '--notice') required(name);
        i++;
      } else if (!flags.includes(name)) throw Error('Invalid '+cmd+' option: '+name);
    }
  }
  const release = flag('--release'), alias = flag('--sign') ? required('--sign') : null;
  if ((release || alias) && !['web','build'].includes(cmd)) throw Error('Use --release or --sign with web or build');
  if (flag('--minify') && !(release && cmd === 'web')) throw Error('--minify requires web --release');
  async function output(input, chunks) {
    if (!alias) return input;
    const {authorKey} = await import('./src/author.mjs');
    const {signArtifact} = await import('./src/signature.mjs');
    return signArtifact(input, await authorKey(alias), chunks);
  }
  if (cmd === 'catalog') {
    const {showCatalog} = await import('./src/catalog.mjs');
    return showCatalog(file ? [file, ...rest] : []);
  }
  if(cmd==='docs'){
    const {manual}=await import('./src/manual-query.mjs');
    try{
      if(rest.length>Number(flag('--compact')))throw Error('quote the search text or pass one JSON query');
      const raw=file?.trimStart();
      const value=raw?.startsWith('{')||raw?.startsWith('[')?JSON.parse(raw):file;
      const compact=flag('--compact')?(await import('./src/compact-pages.mjs')).compactPages():undefined;
      const result=manual(value,compact);
      console.log(JSON.stringify(result));
      if(!result.ok)process.exitCode=1;
    }catch(error){console.log(JSON.stringify({ok:false,error:error.message}));process.exitCode=1;}
    return;
  }
  if (!cmd || !file) { console.log(USAGE); process.exit(cmd && cmd !== 'help' ? 2 : 0); }
  if(cmd==='invert'){
    const {invert}=await import('./src/equation-invert.mjs');
    const result=await invert(file,rest);
    console.log(JSON.stringify(result,(_,v)=>typeof v==='number'&&!Number.isFinite(v)?String(v):v));
    if(result.status==='unresolved')process.exitCode=1;
    return;
  }
  if(cmd==='isolate'){
    for(let i=0;i<rest.length;i+=2){
      if(!['--equation','--parameters','--target','--domain','--limit'].includes(rest[i]))
        throw Error('Unknown isolate option '+rest[i]);
      required(rest[i]);
    }
    const name=required('--equation'),domain=JSON.parse(required('--domain'));
    const parameters=JSON.parse(arg('--parameters','[]')),target=JSON.parse(arg('--target','[0,0]'));
    const limit=Number(arg('--limit','4000'));
    const {equationModel,isolateModel}=await import('./src/equation-model.mjs');
    const model=equationModel(file,name,parameters);
    const analysis={equation:name,model:'binary64',operations:model.operations,domain,target,parameters,limit};
    let result;
    try{
      const map=isolateModel(model,domain);
      result={...map.solve(target,{limit}),precompute:map.stats};
    }catch(error){
      if(!(error instanceof RangeError)||error.message.startsWith('Invalid '))throw error;
      result={status:'unresolved',roots:[],unresolved:[error.message]};
    }
    console.log(JSON.stringify({...analysis,...result},null,2));
    if(result.status!=='isolated')process.exitCode=1;
    return;
  }
  if(cmd==='fix'){
    const out=flag('-o')?required('-o'):undefined;
    if(rest.length!==2*Number(!!out)+Number(flag('--json')))
      throw Error('Usage: wl fix <file.wl> [-o NEW_FILE.wl] [--json]');
    const {repair}=await import('./src/repair.mjs');
    const report=repair(file,out);
    console.log(JSON.stringify(report,null,2));
    if(report.status==='manual')process.exitCode=1;
    return;
  }
  if(['contract','edit','refs'].includes(cmd)){
    const {author,verifyStory}=await import('./src/contracts.mjs');
    if(cmd==='contract'){
      const {validate}=await import('./verify/index.mjs');
      const result=verifyStory(file,{validate});console.log(JSON.stringify(result,null,2));
      if(!result.ok)process.exitCode=1;return;
    }
    const a=author(resolve(file)),id=required('--id');
    if(cmd==='refs')return console.log(JSON.stringify(a.refs(id),null,2));
    const {text,...info}=a.edit(id,required('--field'),JSON.parse(required('--value')));
    const out=resolve(required('-o'));
    if(!out.endsWith('.wl')||dirname(out)!==dirname(resolve(file)))throw Error('Output must be an adjacent .wl file to preserve imports');
    writeFileSync(out,text,{flag:'wx'});console.log(JSON.stringify(info));return;
  }
  if(cmd==='check'&&(flag('--session')||flag('--context')||flag('--find')||flag('--semantic-cache=checks'))){
    const {createInterface}=await import('node:readline');
    const {editSession}=await import('./src/edit-session.mjs');
    if(flag('--reuse-lines')&&!flag('--session'))throw Error('--reuse-lines requires --session');
    const retain=flag('--semantic-cache=checks');
    if(retain&&!flag('--session'))throw Error('--semantic-cache=checks requires --session');
    const check=editSession(file,{semantic:retain||flag('--semantic-cache')||flag('--explain'),explain:flag('--explain'),
      contextCache:retain?'checks':undefined,
      compact:flag('--compact'),reuseLines:flag('--reuse-lines')});
    if(flag('--context')||flag('--find')){
      if(flag('--session')||flag('--context')&&flag('--find'))throw Error('send one query at a time');
      try{
        const raw=flag('--find')?required('--find'):required('--context').trim();
        const {context}=check(flag('--find')?{find:raw}:{context:raw.startsWith('{')||raw.startsWith('[')?JSON.parse(raw):raw});
        console.log(JSON.stringify(context));
        if(!context.ok)process.exitCode=1;
      }catch(error){console.log(JSON.stringify({ok:false,error:error.message}));process.exitCode=1;}
      return;
    }
    for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
      if(!line.trim())continue;
      try{
        const d=check(JSON.parse(line));
        console.log(JSON.stringify(d.context??{ok:!d.errors.length,diagnostics:d.json(),...d.incremental}));
      }catch(error){console.log(JSON.stringify({ok:false,error:error.message}));}
    }
    return;
  }
  if (cmd === 'check') { const d = checkOnly(file); if (flag('--json')) console.log(JSON.stringify(d.json(), null, 2)); else console.log(d.list.length ? d.render() + `\n\n${d.errors.length} error(s), ${d.list.length - d.errors.length} warning(s)` : 'ok'); process.exit(d.errors.length ? 1 : 0); }
  if (cmd === 'run') { const s = await serve(file, { port: +arg('--port', 8420), opt }); console.log(`${file} at ${s.url}  (edit the source and reload; Ctrl+C stops)`); return; }
  if (!['web', 'build', 'exec', 'inspect', 'verify'].includes(cmd)) { console.error(`unknown command ${cmd}\n${USAGE}`); process.exit(2); }
  if(cmd==='inspect'&&flag('--observe')){
    const {observationOptions,observeTicks}=await import('./src/relation-trace.mjs');
    try{
      const options=observationOptions(rest);
      const c=compile(file,{opt:false});
      if(c.diags.list.length)console.error(c.diags.render());
      const observation=observeTicks(c,options,instantiate);
      console.log(JSON.stringify(observation));
      if(!observation.ok)process.exitCode=1;
    }catch(e){console.error(e.message);process.exitCode=1;}
    return;
  }
  const ticks=cmd==='exec'?execTicks(rest):0;
  const assetNotices=[];
  for(let i=0;i<rest.length;i++)if(rest[i]==='--notice'){
    if(!['build','web'].includes(cmd)||!rest[i+1]||rest[i+1].startsWith('-'))throw Error('--notice requires a file and web or build');
    const note=readFileSync(rest[++i],'utf8');
    if(!note.trim())throw Error('Empty notice');
    assetNotices.push(note);
  }
  const proof = cmd === 'verify' || flag('--verify') ? await import('./verify/index.mjs') : null;
  const c=compile(file,{opt,release,assetNotices,verify:proof?.validate,portable:cmd==='web',
    cacheVisibility:flag('--cache-visibility'),inspectParts:cmd==='inspect'&&flag('--parts')});
  if (c.diags.list.length) console.error(c.diags.render() + '\n');
  if (cmd === 'web') {
    if(proof)requireVerification(c.proof,'web page');
    const out = resolve(arg('-o', file.replace(/\.wl$/, '') + '.html'));
    if (!/\.html?$/i.test(out) || out === resolve(file)) throw new Error('Choose a separate .html file');
    const { webPage } = await import('./src/web.mjs');
    const chunks=new Map();
    const store = flag('--stream') ? bytes => {
      const name=createHash('sha256').update(bytes).digest('hex')+'.wlp';
      chunks.set(name,bytes);
      return name;
    } : undefined;
    let minify;
    if (flag('--minify')) {
      const {minify_sync} = await import('terser').catch(() => { throw Error('Install Terser 5.31+ locally or omit --minify'); });
      minify = js => minify_sync(js, {module:true, compress:false, mangle:true, format:{comments:'some'}}).code;
    }
    const page = webPage(c, store, {minify});
    if (flag('--gpu-check')) {
      const { checkPage } = await import('./src/chrome.mjs');
      // Keep the inspection tools in a temporary copy only. Also draw the actual release page.
      if (release) await checkPage(webPage({...c,release:false}, store), chunks, page);
      else await checkPage(page,chunks);
      console.error('WebGPU preflight passed');
    }
    const result = await output(page, chunks);
    for(const [name,bytes] of chunks) writeFileSync(join(dirname(out),name),bytes);
    writeFileSync(out, result);
    const kind=c.meta.scenes?'scene':'detail';
    console.log(`${out}  ${(Buffer.byteLength(result) / 1024).toFixed(0)} KiB ${chunks.size ? `HTTP HTML + ${chunks.size} ${kind} pages` : 'offline HTML'}`);
  }
  if (cmd === 'build') {
    const out = resolve(arg('-o', file.replace(/\.wl$/, '') + '.wasm'));
    if (out === resolve(file) || (alias && !/\.wasm$/i.test(out))) throw Error('Choose a separate .wasm file');
    if(proof)requireVerification(c.proof,'module');
    const result = await output(c.wasm);
    writeFileSync(out, result);
    console.log(`${out}  ${(result.length / 1024).toFixed(0)} KiB in ${c.ms.total} ms`);
  }
  if (proof && c.proof) { // stderr keeps `verify --json` clean
    const { ok, errors, kept, keptCount=kept.length, stats: s } = c.proof; for (const e of errors) console.error(`refused: ${e.message}${e.site ? ` (${c.meta.sites[e.site - 1].msg})` : ''}${e.witness ? `\n  witness: ${e.witness}` : ''}`);
    console.error(ok ? `verified: ${s.functions} functions, ${s.certificates} certificates (${s.clauses} clauses, ${s.steps} steps) in ${c.ms.verify.toFixed(0)} ms${keptCount ? `; ${keptCount} check(s) kept because their proof failed` : ''}` : 'not verified: the unoptimized code is used instead'); if (!ok) process.exitCode = 1;
  }
  if (cmd === 'verify') {
    if(!c.proof)throw Error('No verification result. Omit -O0 when verifying.');
    const sites=proof.siteReport(c),entries=c.proof.entries?.map(entry=>({
      id:entry.id,file:entry.file,ok:entry.proof.ok,kept:entry.proof.kept,
      stats:entry.proof.stats,sites:proof.siteReport(entry)
    }));
    if(flag('--json'))return console.log(JSON.stringify({ok:c.proof.ok,kept:c.proof.kept,
      keptCount:c.proof.keptCount,stats:c.proof.stats,sites,entries},null,1));
    const totals={...c.report.sites};
    function show(rows){
      for(const s of rows)console.log(`${s.status.padEnd(11)}  ${s.path}:${s.line}:${s.col}  ${s.msg}${s.agrees?'':`  (the validator says ${s.checked})`}`);
    }
    show(sites);
    for(const row of entries??[]){
      console.log(row.file);
      show(row.sites);
      for(const s of row.sites)totals[s.status]=(totals[s.status]??0)+1;
    }
    return console.log(Object.entries(totals).map(([k,n])=>`${n} ${k}`).join(', '));
  }
  if (cmd === 'exec') {
    const {lines,hash}=await execute(c,ticks,flag('--gpu'));
    for(const line of lines)console.log(line);
    console.log(`state hash ${hash} after ${ticks} ticks`);
  }
  if (cmd === 'inspect') {
    if(flag('--through')&&!flag('--impact'))throw Error('--through requires --impact');
    if(flag('--to')&&!flag('--through'))throw Error('--to requires --through');
    if(flag('--through')){
      const {dependencies}=await import('./src/dependency-graph.mjs');
      const graph=dependencies(c.prog,c.diags);
      try{
        const report=graph.through(required('--impact'),flag('--to')?required('--to'):null);
        return console.log(JSON.stringify(report));
      }catch(e){console.error(e.message);process.exitCode=1;return;}
    }
    if(flag('--domains'))return console.log(JSON.stringify(c.report.domains??[],null,2));
    if(flag('--impact')){
      const {explainImpact}=await import('./src/impact.mjs');
      try{return console.log(JSON.stringify(explainImpact(c.prog,c.diags,arg('--impact')),null,2));}
      catch(e){console.error(e.message);process.exitCode=1;return;}
    }
    if(flag('--focus')&&!flag('--equations'))throw Error('--focus requires --equations');
    if(flag('--equations')){
      const {explainNetwork}=await import('./src/network.mjs');
      const networks=c.report.networks??[];
      if(!networks.length){console.error('No network declarations in this program');process.exitCode=1;return;}
      if(flag('--focus')){
        const {explainFocus}=await import('./src/equation-trace.mjs');
        try{return console.log(explainFocus(networks,arg('--focus')));}
        catch(e){console.error(e.message);process.exitCode=1;return;}
      }
      return console.log(networks.map(explainNetwork).join('\n\n'));
    }
    if (flag('--ir')) return console.log(dumpIr(c.ir)); if (flag('--wgsl')) return console.log(c.wgsl);
    if (flag('--parts')) return console.log(JSON.stringify(c.parts,null,2));
    if (flag('--meta')) return console.log(JSON.stringify(c.meta, null, 1));
    if (flag('--proofs')) { for (const o of c.obligations) if (!o.lib) { const { path, line, col } = c.meta.sites[o.id - 1]; console.log(`${o.status.padEnd(11)}  ${path}:${line}:${col}  ${o.msg}`); }
      console.log(Object.entries(c.report.sites).map(([k, n]) => `${n} ${k}`).join(', ') + ' (including the runtime library)'); return; }
    console.log(JSON.stringify(c.report, null, 2));
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).catch(e => {
  if(['exec','invert'].includes(process.argv[2]) && !(e instanceof CompileError))console.error('wl '+process.argv[2]+': '+e.message);
  else console.error(e instanceof CompileError || e.message.startsWith('trap') || e.code ? e.message : e.stack);
  process.exit(1);
});
