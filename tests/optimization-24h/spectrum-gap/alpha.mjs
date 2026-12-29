import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync,writeFileSync} from 'node:fs';
import {get,dir} from './gate.mjs';
const action=process.argv[2]??'build';
assert.ok(['record','build','audit'].includes(action));
const {openPages,digest}=await get('ref','scatter-beam');
const source=`use s from "std/stock"
program "Coverage" {tick_rate:60hz,transparent:true}
state shift:f32=0.0
on tick(_dt){shift+=0.04}
material Text display blend {surface(f){return Surface{albedo:vec3(0.7,0.4,0.25),normal:f.normal,opacity:0.45}}}
on view(_alpha){
  camera{eye:vec3(0.0,0.0,3.0),look:vec3(0.0),fov:0.927295218}
  draw s.Panel with Text at Transform{pos:vec3(shift,0.0,0.0),scale:vec3(1.1,0.6,1.0)}
}`;
const pages={},header={source:digest(source)};
for(const key of ['ref','test']){
  const {compile}=await get(key,'../src/compile');
  const {webPage}=await get(key,'../src/web');
  const {validate}=await get(key,'../verify/index');
  const {ROOT,overlay}=await get(key,'util');
  const entry=join(ROOT,'tests/relief-pass/alpha.wl');
  for(const transparent of [true,false]){
    const text=transparent?source:source.replace('transparent:true','transparent:false');
    const c=compile(entry,{readFile:overlay({[entry]:text}),portable:true,verify:validate});
    assert.deepEqual(c.diags.json(),[]);
    assert.equal(!!c.meta.transparent,transparent);
    assert.equal(c.meta.output,'direct');
    assert.ok(c.meta.materials.some(m=>m.blend));
    const name=key+Number(transparent);
    const page=webPage(c);
    pages[name]=page;
    header[name]=[digest(page),digest(c.wasm)];
  }
}
async function check(){
  const ctx=document.querySelector('canvas').getContext('webgpu');
  const frames=[];
  for(let i=0;i<5;i++){
    wl.step(1);wl.frame(0);
    const rgba=await wl.pixels(0);
    let clear=0,partial=0;
    for(let i=3;i<rgba.length;i+=4){if(!rgba[i])clear++;else if(rgba[i]!==255)partial++;}
    const raw=await crypto.subtle.digest('SHA-256',rgba);
    frames.push([clear,partial,Array.from(new Uint8Array(raw)),wl.hash()]);
  }
  return {alpha:ctx.getConfiguration().alphaMode,frames};
}
const file=join(dir,'transparency.json');
if(action==='record'){
  const data={header};
  await openPages(320,pages,async open=>{
    for(const name in pages)data[name]=await open(name,p=>p.ev('('+check+')()'));
  });
  writeFileSync(file,JSON.stringify(data)+'\n',{flag:'wx'});
}
if(action!=='build'){
  const data=JSON.parse(readFileSync(file));
  assert.deepEqual(data.header,header);
  for(const i of [0,1]){
    const entry=data['ref'+i];
    assert.deepEqual(entry,data['test'+i]);
    assert.equal(entry.alpha,i?'premultiplied':'opaque');
    if(i)assert.ok(entry.frames.every(([clear,partial])=>clear>0&&partial>0));
    console.log(i,entry.alpha,entry.frames.map(([a,b])=>[a,b]));
  }
}else console.log('direct blend compiled',header.ref1[1]);
