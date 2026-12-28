import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {compile} from '../../src/compile.mjs';
import {validate} from '../../verify/index.mjs';
import {webPage} from '../../src/web.mjs';
import {digest} from '../scatter-beam.mjs';
import {ROOT} from '../util.mjs';
import {resources,observe} from '../orbit-peer/observe.mjs';
import {session} from './host.mjs';
import {bind} from '../industry-orbit/build.mjs';
import {connect,drive} from '../equation-orbit/babylon-drive.mjs';
import {controls,keys,capture} from '../orbit-peer/build.mjs';
import {field} from './field.mjs';
import {grid} from './shared.mjs';
import {babylon as oldBabylon} from '../../evidence/mesh-relief/initial/babylon.mjs';
import {three as oldThree} from '../../evidence/mesh-relief/initial/three.mjs';
import {babylon} from './babylon.mjs';
import {three} from './three.mjs';
export {bind,capture,controls,keys,observeWork};
export const folder=join(ROOT,'evidence/mesh-relief');
export const hash=x=>digest(JSON.stringify(x));
export const peers=['world','babylon','three'];
export {session};
const entry=join(ROOT,'tests/mesh-relief/main.wl');
const begin=performance.now();
const compiled=compile(entry,{portable:true,verify:validate});
assert.deepEqual(compiled.diags.json(),[]);
assert.ok(compiled.proof.ok&&!compiled.meta.universe.adaptive);
assert.deepEqual(compiled.report.equations.map(e=>[e.dimension,e.strategy]),[[1,'newton']]);
assert.equal(compiled.meta.nStatic,grid().count);
assert.equal(compiled.meta.meshes.length,1);
assert.equal(compiled.meta.meshes[0].lods[0][1],grid().indices.length);
const wasm=new WebAssembly.Module(compiled.wasm);
const part=name=>WebAssembly.Module.customSections(wasm,'world.'+name)[0];
const vertices=new Float32Array(part('vertices'));
const reference=grid();
assert.deepEqual(new Uint16Array(part('indices'),0,reference.indices.length),reference.indices);
for(const [i,x] of reference.points.entries())assert.equal(vertices[Math.floor(i/3)*8+i%3],x);
const worldPage=webPage(compiled);
export const compileMs=performance.now()-begin;
const common=Object.fromEntries(['lighting','sky','contact','filter','display'].map(name=>
  [name,readFileSync(new URL('./'+name+'.wgsl',import.meta.url),'utf8')]));
const spiral=Array.from({length:10},(_,i)=>{
  const angle=i*2.39996323,r=(i+.5)/10;
  return 'vec2f('+(r*Math.cos(angle)).toFixed(9)+','+(r*Math.sin(angle)).toFixed(9)+')';
});
common.contact='const offsets=array<vec2f,10>('+spiral.join(',')+');\n'+common.contact;
function observeWork(){
  const views=new WeakMap(),track=new WeakMap(),rows=[];
  const vp=GPUTexture.prototype,create=vp.createView;
  vp.createView=function(...args){
    const v=create.apply(this,args);views.set(v,this);return v;
  };
  const desc=v=>{
    const t=views.get(v);
    return t?[t.format,t.width,t.height,t.sampleCount]:null;
  };
  const cp=GPUCommandEncoder.prototype,begin=cp.beginRenderPass;
  cp.beginRenderPass=function(d){
    const enc=begin.call(this,d);
    const row={depth:desc(d.depthStencilAttachment?.view),
      targets:d.colorAttachments.map(a=>[desc(a?.view),desc(a?.resolveTarget)]),draws:[]};
    track.set(enc,row.draws);rows.push(row);return enc;
  };
  for(const proto of [GPURenderPassEncoder.prototype,GPURenderBundleEncoder.prototype]){
    for(const key of ['drawIndexed','draw','drawIndirect','drawIndexedIndirect']){
      const call=proto[key];
      proto[key]=function(...args){
        if(!track.has(this))track.set(this,[]);
        track.get(this).push([key,args[0],args[1]??1]);return call.apply(this,args);
      };
    }
  }
  const be=GPURenderBundleEncoder.prototype,finish=be.finish;
  be.finish=function(...args){const r=finish.apply(this,args);track.set(r,track.get(this));return r;};
  const pe=GPURenderPassEncoder.prototype,execute=pe.executeBundles;
  pe.executeBundles=function(bs){for(const b of bs)track.get(this).push(...track.get(b));return execute.call(this,bs);};
  globalThis.work=()=>rows.splice(0);
}
export function build(w,check,arithmetic='ordinal'){
  const ordinal=arithmetic==='ordinal';
  const shade={field:field(ordinal?'source':arithmetic),...common};
  const h=w*9/16;
  const trace=(check?`<script>(${resources})();(${observe})();(${observeWork})();</script>`:'');
  const page=fn=>`<!doctype html><html><head>${trace}<style>body{margin:0}canvas{display:block}</style></head>
<body><canvas width="${w}" height="${h}"></canvas>
<script type="module">window.start=async()=> (${connect})(await (${fn})(${w},${h},${JSON.stringify(shade)},${grid}),${drive})</script>
</body></html>`;
  const pages={world:worldPage.replace('<head>','<head>'+trace),babylon:page(ordinal?babylon:oldBabylon),three:page(ordinal?three:oldThree)};
  const info={w,h,source:digest(readFileSync(entry)),wasm:digest(compiled.wasm),
    control:digest(controls.toString()),drive:digest(drive.toString()),shading:hash(shade),
    pages:peers.map(id=>[id,digest(pages[id])])};
  return {pages,info};
}
