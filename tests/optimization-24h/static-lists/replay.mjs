import {strict as assert} from 'node:assert';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {measure} from '../trials/token-diff.mjs';
import {cases,pairs} from './fixtures.mjs';
import {compile,defaultRead} from '../../../src/compile.mjs';
import {instantiate} from '../../../wl.mjs';
import {ports} from '../../../runtime/ports.js';

const hash=data=>createHash('sha256').update(data).digest('hex');
function replay({name,path:file,flat,rows,count},opt){
  const thermal=name==='thermal-history',stateHash=createHash('sha256');
  function program(code){
    const c=compile(file,{opt,readFile:p=>p===file?code:defaultRead(p)});
    const p=instantiate(c);
    p.init();
    const [lo,hi]=c.meta.stateRange;
    const state=new Uint8Array(p.i32.buffer,lo,hi-lo);
    return {p,api:ports(p).api,state,c};
  }
  const a=program(flat),b=program(rows);
  for(const k of ['state','ports','stateRange','presentation'])assert.deepEqual(b.c.meta[k],a.c.meta[k],k);
  assert.deepEqual(b.c.wgsl,a.c.wgsl);
  assert.deepEqual(b.state,a.state);
  const steps=thermal?912:392,seen=[[24,24]],selections=new Set();
  for(let i=0;i<steps;i++){
    const input=thermal?{offset:i%35,paused:i%67===0,raised:i%100>70,spin:i%76>9,off:i%133<28,closed:i%161>136,aspect:i%180<90?1.77:.86}:{trim:i%7-3};
    for(const {p,api} of [a,b]){
      api.write(input);
      if(!thermal){
        const key=['ArrowRight','ArrowUp','ArrowUp','ArrowRight','ArrowLeft','ArrowDown','ArrowRight','ArrowRight','ArrowLeft','Digit0','ArrowLeft'][i%11];
        p.key(key,1);p.key(key,0);
      }
      p.tick();
    }
    const o=b.api.read();
    assert.deepEqual(a.api.read(),o);
    assert.deepEqual(a.state,b.state);
    stateHash.update(a.state);
    if(thermal){
      assert.equal(o.fault,false);
      if(!input.paused)seen.push([o.hot,o.cold]);
      for(let lag=1;lag<=count;lag++)assert.deepEqual(o['lag'+lag],seen[Math.max(0,seen.length-1-60*lag)]);
    }else{
      selections.add(o.band);
      for(const [index,key] of ['bass','voice','treble','air'].slice(0,count).entries())
        assert.equal(o[key],input.trim+(o.band===index?o.gain:0));
    }
  }
  if(!thermal)assert.equal(selections.size,count);
  for(const x of [a,b])x.p.init();
  assert.deepEqual(a.state,b.state);
  return {name,count,opt,steps,flat:hash(flat),rows:hash(rows),presentation:hash(JSON.stringify(a.c.meta.presentation)),
    states:stateHash.digest('hex'),range:a.c.meta.stateRange,outputs:Object.keys(a.api.read()),
    wasmBytes:[a.c.wasm.byteLength,b.c.wasm.byteLength]};
}
const costs=(a,b)=>measure({'main.wl':a},{'main.wl':b});
const result={
  units:'source o200k_base, git diff --minimal -U0, hunk counts. No inference token measurements.',
  costs:pairs.map(({name,flat,rows,extended:[oldMore,newMore]})=>({
    name,baseline:costs(flat,flat).full,migrate:costs(flat,rows),
    extendFlat:costs(flat,oldMore),extendRows:costs(rows,newMore)
  })),
  tests:Array.from(cases()).flatMap(c=>[true,false].map(opt=>replay(c,opt)))
};
const url=new URL('../../../evidence/optimization-24h/static-lists/state.json',import.meta.url);
if(process.argv.includes('--record'))writeFileSync(url,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
else assert.deepEqual(result,JSON.parse(readFileSync(url,'utf8')));
for(const {name,migrate,extendFlat,extendRows} of result.costs)
  console.log(name,[migrate,extendFlat,extendRows].map(t=>[t.full,t.added,t.deleted,t.hunks]));
console.log(result.tests.length+' pairs, '+result.tests.reduce((n,r)=>n+r.steps,0)+' matched steps');
