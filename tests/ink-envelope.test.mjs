import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inkProfile} from '../runtime/ink-profile.js';
import {inkEnvelopeKernel,envelopeBytes} from '../src/ink-wasm.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {faceIndices} from '../src/imprint.mjs';
import {mem,src,VIEW} from './util.mjs';

const kernel=inkEnvelopeKernel(),code=Buffer.from(kernel).toString('base64');
// Supply the lexical bindings of the packaged script without modifying the
// host globals. Record which implementations actually ran for each axis.
const script=readFileSync(new URL('../runtime/ink-profile.js',import.meta.url),'utf8');
const load=Function('inkProgram','WebAssembly',script.replace(/^export /gm,'')+';return inkProfile');
function runner(deny=false){
  const calls={x:0,y:0,instances:0};
  const sample=load(code,{Module:WebAssembly.Module,Instance:class {
    constructor(module){
      calls.instances++;
      if(deny)throw Error('disabled in this host');
      const raw=new WebAssembly.Instance(module).exports;
      assert.equal(raw.memory.buffer.byteLength,envelopeBytes);
      this.exports={memory:raw.memory};
      for(const k of ['x','y'])this.exports[k]=(...args)=>{calls[k]++;return raw[k](...args);};
    }
  }});
  return {calls,sample};
}
function compare(run,w,h,alpha,expected){
  const mask=new Uint8ClampedArray(w*h*4),bounds=new Uint32Array(h*2);
  let area=0;
  for(let y=0;y<h;y++){
    let lo=w,hi=0;
    for(let x=0;x<w;x++){
      const a=alpha(x,y);
      mask[(y*w+x)*4+3]=a;
      if(a){area+=a;lo=Math.min(x,lo);hi=x+1;}
    }
    bounds.set([lo,hi],2*y);
  }
  const p=new Float32Array([0,0,0,0,1,1,0,0,.17,.64,0,0,.5,.5,0,0]);
  const actual=new Float32Array(65**2),reference=new Float32Array(actual.length);
  const before={...run.calls};
  const b=inkProfile(mask,w,h,p,reference);
  const a=run.sample(mask,w,h,p,actual,bounds,area);
  assert.deepEqual(['x','y'].map(k=>run.calls[k]>before[k]),expected);
  for(const [left,right] of [[actual,reference],[a,b]]){
    assert.ok(left.every(Number.isFinite));
    assert.equal(Buffer.compare(Buffer.from(left.buffer),Buffer.from(right.buffer)),0);
  }
  return actual;
}

test('only a moving field with alternative declared faces ships the private contour kernel',()=>{
  assert.ok(WebAssembly.validate(kernel));
  const m=new WebAssembly.Module(kernel);
  assert.deepEqual(WebAssembly.Module.imports(m),[]);
  assert.deepEqual(WebAssembly.Module.exports(m).map(x=>x.name),['memory','x','y']);
  const chapter=(id,w)=>({id,title:id,nodes:[{id:"group",kind:"group",nodes:[
    {id:"title",kind:"text",rich:[{id:"word",text:"岛",font:"Ink Team",weight:w}]}
  ]}]});
  const fonts=[500,550].map(weight=>({family:'Ink Team',weight,src:weight+'.woff2'}));
  for(const release of [true,false])for(const [field,w,has] of [
    ['morph 500ms profile field 64',550,true],['morph 500ms profile field 64',500,false],
    ['morph 200ms profile',550,false],['profile field 64',550,false],['morph 100ms profile field 1025',550,false]
  ]){
    const spec={chapters:[chapter('a',500),chapter('b',w)],fonts};
    const text='imprint ink[64] from "title.word" fit '+field+'\npresentation '+JSON.stringify(spec)+VIEW;
    const c=compile(mem,{...src(text),readAsset:()=>Buffer.alloc(4),release,portable:true});
    assert.equal(webPage(c).includes(code),has);
    assert.deepEqual(faceIndices(c.meta),has?[[0,1]]:undefined);
  }
});

test('sparse, mixed and dense outlines keep both f32 rounding points and never retain scratch views',()=>{
  const live=runner(),both=[true,true];
  const original=compare(live,256,160,()=>255,both);
  const saved=original.slice();
  // For a completely opaque rectangle the center is exactly half a height
  // from the top and bottom, minus half a pixel at the two bilinear sites.
  assert.equal(original[32*65+32],Math.fround(79.5/160));
  compare(live,240,154,(_,y)=>y%2?255:0,[true,false]);
  compare(live,240,154,x=>x%2?255:0,[false,true]);
  compare(live,240,154,(x,y)=>(x+y)%2?128:127,[false,false]);
  compare(live,256,160,(x,y)=>x===y||x===255||y===159?128:0,both);
  compare(live,256,160,()=>127,[false,false]);
  assert.equal(live.calls.instances,1);
  assert.deepEqual(original,saved);
});

test('oversize distances stay in binary64, failed instantiation falls back once',()=>{
  const live=runner(),direct=[false,false],blocked=runner(true);
  compare(live,1,50000,(_,y)=>y?0:255,direct);
  compare(live,50000,1,x=>x?0:255,direct);
  compare(live,16,8,(x,y)=>x<y?255:0,direct);
  assert.equal(live.calls.instances,0);
  for(const w of [256,300])compare(blocked,w,160,(x,y)=>x<y?255:0,direct);
  assert.equal(blocked.calls.instances,1);
});
