// Replay the frozen WorldLang draft. Only the in-memory input to compile
// changes. Neither the first attempt nor the published program is edited.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {ROOT,overlay} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {digest,openPages} from './scatter-beam.mjs';

const here=join(ROOT,'tests'),file=join(here,'orbit-edit/first/world/main.wl');
const report=join(here,'conditional-text-proof.json');
const record=process.argv.includes('--record'),browser=record||process.argv.includes('--browser');
const count=record||process.argv.includes('--tokens');
const enc=count&&createRequire(import.meta.url)(process.env.WL_TIKTOKEN??'js-tiktoken').getEncoding('o200k_base');
const patch=readFileSync(join(here,'conditional-text-orbit.patch'),'utf8');
const lines=patch.split('\n').slice(2);
assert.equal(lines.filter(x=>x.startsWith('@@')).length,1);
const code=sign=>lines.filter(x=>x.startsWith(sign)).map(x=>x.slice(1)+'\n').join('');
const old=code('-'),updated=code('+'),source=readFileSync(file,'utf8');
assert.equal(source.split(old).length,2);
const variants=[source,source.replace(old,updated)];
const work=variants.map(s=>compile(file,{portable:true,verify:validate,readFile:overlay({[file]:s})}));
for(const c of work)assert.ok(c.proof.ok);
assert.equal(work[0].wgsl,work[1].wgsl);
const programs=work.map(c=>{const p=instantiate(c);p.init();return p;});
const keys=['','KeyM','ArrowUp','ArrowRight','Space','KeyM','KeyR','KeyT','Digit0','Space','KeyL','ArrowDown'];
const width=1280,height=720,steps=44,observations=[];
for(const key of keys){
  if(key)for(const p of programs){p.key(key,1);p.key(key,0);}
  for(let i=0;i<steps;i++){
    const states=programs.map(p=>{
      p.tick();p.view(i/steps,width,height);
      const pose=p.meta.layout.uniforms.addr>>2;
      return {hud:p.drain().hud,state:p.hash(),pose:[...p.i32.slice(pose,pose+4)]};
    });
    assert.deepEqual(states[1],states[0]);
    observations.push(states[0]);
  }
}

const result={
  keys,steps,width,height,frames:observations.length,patch:digest(patch),
  trace:digest(JSON.stringify(observations)),wgsl:digest(work[0].wgsl),
  source:variants.map(s=>({sha256:digest(s),bytes:Buffer.byteLength(s),lines:s.trimEnd().split('\n').length})),
  build:work.map(c=>({wasm:c.wasm.length,code:c.report.codeBytes,sha256:digest(c.wasm)}))
};
if(count)result.o200k_base={section:[old,updated].map(s=>enc.encode(s).length),whole:variants.map(s=>enc.encode(s).length)};

if(browser){
  const pages={before:webPage(work[0]),after:webPage(work[1])};
  await openPages(width,pages,async open=>{
    const run=name=>open(name,async p=>{
      const info=await p.ev('({...wl.renderer.info,userAgent:navigator.userAgent})');
      assert.equal(info.fallback,false);
      const trace=[];
      for(const [i,key] of keys.entries()){
        if(key){await p.key(key,true);await p.key(key,false);}
        await p.ev('wl.step('+steps+');wl.frame('+(steps-1)/steps+');true');
        const bytes=await p.pixels((steps-1)/steps);
        assert.equal(bytes.length,width*height*4);
        const seen=await p.ev(`(()=>{
          const pos=wl.prog.meta.layout.uniforms.addr>>2;
          const labels=[...document.querySelectorAll('#hud text')];
          window.labelsAtStart??=labels;
          return {state:wl.hash(),pose:[...wl.prog.i32.slice(pos,pos+4)],
            stable:labels.every((el,i)=>el===labelsAtStart[i]),
            labels:labels.map(el=>el.textContent),lost:wl.lost,trap:wl.trap};
        })()`);
        const sample=observations[(i+1)*steps-1];
        assert.deepEqual(seen,{state:sample.state,pose:sample.pose,
          labels:sample.hud.filter(v=>v.text!=null).map(v=>v.text),stable:true,lost:0,trap:null});
        trace.push({key,state:seen.state,display:digest(bytes),labels:seen.labels.slice(0,3)});
      }
      return {info,trace};
    });
    const a=await run('before'),b=await run('after');
    assert.deepEqual(b,a);
    result.browser=a;
  });
}
if(record){
  writeFileSync(report,JSON.stringify({utc:new Date().toISOString(),...result},null,2)+'\n');
}else{
  const evidence=JSON.parse(readFileSync(report,'utf8'));
  for(const key of ['keys','steps','width','height','frames','patch','trace','source'])assert.deepEqual(result[key],evidence[key],key);
  if(count)assert.deepEqual(result.o200k_base,evidence.o200k_base);
}
console.log(JSON.stringify({frames:result.frames,trace:result.trace,source:result.source,
  o200k_base:result.o200k_base,adapter:result.browser?.info,displayFrames:result.browser?.trace.length}));
