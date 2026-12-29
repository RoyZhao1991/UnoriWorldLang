import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {ROOT,mem,overlay} from '../../util.mjs';
import {compile} from '../../../src/compile.mjs';
import {instantiate} from '../../../wl.mjs';
import {ports} from '../../../runtime/ports.js';

export const sha=b=>createHash('sha256').update(b).digest('hex');
// Archive paths change diagnostic source locations in world.meta. Compare
// every standard Wasm section byte-for-byte, including data segments.
function executable(wasm){
  const sections=[wasm.subarray(0,8)];
  let i=8;
  while(i<wasm.length){
    const start=i,id=wasm[i++];
    let len=0,shift=0;
    do{len+=(wasm[i]&127)*2**shift;shift+=7;}while(wasm[i++]&128);
    i+=len;
    assert.ok(i<=wasm.length);
    if(id)sections.push(wasm.subarray(start,i));
  }
  return Buffer.concat(sections);
}
export function sourceId(root=ROOT){
  return Object.fromEntries(['src/network.mjs','src/network-factors.mjs','src/parser.mjs',
    'src/lower.mjs','src/compile.mjs','src/opt.mjs','src/check.mjs','src/equation.mjs','lib/rt.wl','src/network-space.mjs','src/network-plan.mjs'].map(path=>{
      try{return [path,sha(readFileSync(resolve(root,path)))];}
      catch(e){if(e.code==='ENOENT')return [path,null];throw e;}
    }));
}
export const bus=()=>({text:readFileSync(new URL('./bus.wl',import.meta.url),'utf8')});
export function example(name){
  const file=resolve(ROOT,'examples',name,'main.wl');
  return {file,text:readFileSync(file,'utf8')};
}
export function build(program,{compiler=compile,off=false,...opts}={}){
  const file=program.file??mem;
  const text=off?program.text.replace(/^(\s*)(pub\s+)?network\s+/m,'$1@factor_reuse(off) $2network '):program.text;
  const start=performance.now();
  const c=compiler(file,{readFile:overlay({[file]:text}),...opts});
  const compileMs=performance.now()-start;
  assert.deepEqual(c.diags.json(),[]);
  const w=instantiate(c);w.init();
  const link=ports(w);
  const bytes=Buffer.from(w.X.memory.buffer);
  const state=bytes.subarray(...c.meta.stateRange),initial=Buffer.from(state);
  const status=()=>w.i32[c.meta.state['main.status'].addr>>2];
  const cache=c.report.solutionCache??[];
  const counters=()=>cache.map(r=>w.i32[r.base>>2]);
  const plan=c.report.networks[0].factorReuse;
  const code=executable(c.wasm);
  const relations=c.report.relationCache??[];
  const total=fn=>relations.reduce((s,r)=>s+fn(r),0);
  const info={candidates:relations.length,relationWords:total(r=>r.words),keyWords:total(r=>r.inputs),standardSha:sha(code),standardBytes:code.length,srcSha:sha(text),wasmSha:sha(c.wasm),bytes:c.wasm.length,compileMs,plan,
    scratchWords:cache.map(r=>r.words),stateBytes:state.length,memory:bytes.length};
  return {c,w,link,state,initial,counters,status,info,write:link.api.write,
    step(p){if(p)this.write(p);w.tick();return link.api.read();}};
}
export async function versions(baseline,reverse=false){
  const compiler=baseline?(await import(pathToFileURL(resolve(baseline,'src/compile.mjs')))).compile:compile;
  // The archived compiler consumes exactly the same authored source.
  // Without an archive the control disables only factor reuse.
  return program=>{
    const control=()=>build(program,{compiler,off:!baseline});
    return reverse?[build(program),control()].reverse():[control(),build(program)];
  };
}
export function same(duo){
  const [a,b]=duo;
  assert.deepEqual(a.state,b.state);
  assert.deepEqual(a.link.api.read(),b.link.api.read());
}
