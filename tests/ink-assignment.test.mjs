import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {orderKernel} from '../src/ink-order.mjs';
import {matchInk as portable} from '../runtime/ink-match.js';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {mem,rng,src,VIEW} from './util.mjs';

// Use the packaged lexical environment, instrumented at the module boundary.
// Compare with an independent invocation of the portable implementation.
const read=name=>readFileSync(new URL('../runtime/ink-'+name+'.js',import.meta.url),'utf8').replace(/^export /gm,'');
const load=Function('inkOrderProgram','inkOrderLimit','WebAssembly',
  read('assignment')+'\n'+read('match')+'\nreturn matchInk;');

function build(limit,disabled=false){
  const {bytes,memBytes}=orderKernel(limit);
  const program=Buffer.from(bytes).toString('base64');
  assert.ok(WebAssembly.validate(bytes));
  const module=new WebAssembly.Module(bytes);
  assert.deepEqual(WebAssembly.Module.imports(module),[]);
  assert.deepEqual(WebAssembly.Module.exports(module).map(e=>e.name),['memory','source','target','pair','repair']);
  const calls={instances:0,source:0,target:0,pair:0,repair:0};
  const match=load(program,limit,{Module:WebAssembly.Module,Instance:class {
    constructor(m){
      calls.instances++;
      if(disabled)throw Error('denied in this host');
      const raw=new WebAssembly.Instance(m).exports;
      this.exports={memory:raw.memory};
      assert.equal(raw.memory.buffer.byteLength,Math.ceil(memBytes/65536)*65536);
      for(const k of ['source','target','pair','repair'])this.exports[k]=(...args)=>{
        calls[k]++;
        return raw[k](...args);
      };
    }
  }});
  return {match,calls};
}

function cloud(n,seed,levels,groups=1){
  const a=new Float32Array(new ArrayBuffer(n*16+32),12,n*4),random=rng(seed);
  const coord=()=>levels===0?random()-0.5:(Math.floor(random()*levels)+1)/levels;
  for(let i=0;i<n;i++){
    a[i*4]=coord();a[i*4+1]=coord();a[i*4+2]=random()-.5;
    a[i*4+3]=Math.floor(random()*groups);
  }
  return a;
}

test('large outline correspondences keep stable ties, group order and independent maps',()=>{
  const {match,calls}=build(65536);
  let saved,first;
  for(const [n,levels,aspect,groups=1]of [
    [8192,65536,1.5],[8193,7,1,4],[12288,3,1.25,3],[12345,0,.125],
    [16384,16,Number.MIN_VALUE],[8192,4,Number.MAX_VALUE],[65536,256,1.3,4]
  ]){
    const a=cloud(n,39,levels,groups),b=cloud(n,774,levels,groups);
    const opts={aspect,...(groups>1&&{beforeText:'岛XY岛',afterText:'岛岛Z岛'})};
    const expected=portable(a,b,opts),av=a.slice(),bv=b.slice();
    const prior=calls.source;
    const result=match(a,b,opts);
    assert.deepEqual(result,expected);
    assert.equal(result.length,n);
    assert.equal(new Set(result).size,n);
    assert.deepEqual(a,av);assert.deepEqual(b,bv);
    if(!levels)assert.equal(calls.source,prior);
    if(!first){first=result;saved=expected;}
    assert.deepEqual(match(b,b),Uint32Array.from({length:n},(_,i)=>i));
    assert.deepEqual(first,saved);
  }
  assert.equal(calls.instances,1);
  for(const k of ['source','target','pair','repair'])assert.ok(calls[k]>0,k);
});

test('proof construction, short or oversized inputs and unavailable modules keep portable semantics',()=>{
  for(const n of [0,-1,1.25,65537,NaN])assert.throws(()=>orderKernel(n),/workspace/);
  const {match,calls}=build(8192);
  for(const n of [0,1,8191,8193]){
    const a=cloud(n,15,8),b=cloud(n,9,16);
    assert.deepEqual(match(a,b),portable(a,b));
  }
  const a=cloud(8192,38,65536),b=cloud(8192,42,65536);
  const actual={},expected={};
  assert.deepEqual(match(a,b,{},actual),portable(a,b,{},expected));
  assert.deepEqual(actual,expected);
  assert.equal(calls.instances,0);
  const denied=build(8192,true);
  for(let i=0;i<2;i++)assert.deepEqual(denied.match(a,b),portable(a,b));
  assert.equal(denied.calls.instances,1);
  const bad=b.slice();bad[5]=Infinity;
  assert.throws(()=>match(a,bad),/finite/);
  assert.throws(()=>match(a,b,{aspect:NaN}),/aspect/);
  assert.deepEqual(match(a,b),portable(a,b));
  assert.equal(calls.instances,1);
  assert.ok(calls.pair>0);
});

test('only changing distance fields at eligible counts ship the assignment module',()=>{
  const node={id:'caption',kind:'text',rich:[{id:'word',text:'岛'}]};
  const presentation=JSON.stringify({chapters:[{id:'a',title:'A',nodes:[node]}]});
  for(const release of [false,true])for(const [n,suffix,has]of [
    [64,'morph 200ms profile field 64',false],
    [8192,'morph 200ms profile',false],
    [8192,'profile field 64',false],
    [8192,'morph 200ms profile field 64',true],
    [65536,'morph 200ms profile field 64',true],
    [65537,'morph 200ms profile field 64',false]
  ]){
    const text='imprint ink['+n+'] from "caption.word" fit '+suffix+'\npresentation '+presentation+VIEW;
    const c=compile(mem,{...src(text),release,portable:true});
    const html=webPage(c);
    assert.equal(html.includes('inkOrderProgram'),has);
    if(has)assert.ok(html.includes(Buffer.from(orderKernel(n).bytes).toString('base64')));
  }
});
