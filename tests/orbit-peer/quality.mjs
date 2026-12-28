// Compare the actual resolved texture and the canvas, before measuring
// either engine. The only additions on these pages are readback and counters.
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {ROOT} from '../util.mjs';
import {digest} from '../scatter-beam.mjs';
import {session} from './host.mjs';
import {makePages,ready,keys,controls,capture} from './build.mjs';

export const folder=join(ROOT,'evidence/orbital');
export function validate(data,w,info,sequence=keys){
  assert.equal(data.width,w);
  assert.deepEqual(data.info,info);
  assert.deepEqual(data.keys,sequence);
  assert.equal(data.version,'8.30.0');
  const {world,babylon}=data;
  assert.deepEqual(world.device,babylon.device);
  assert.equal(world.device.width,w);
  assert.equal(world.device.height,w*9/16);
  assert.ok(world.device.packed&&!world.device.isFallbackAdapter);
  assert.equal(world.frames.length,sequence.length);
  assert.equal(babylon.frames.length,sequence.length);
  for(const engine of [world,babylon]){
    assert.ok(engine.bytes.complete&&engine.bytes.liveBytes>=w*w*9/16*20);
    assert.ok(engine.bytes.formats.rg11b10ufloat>=2);
    assert.ok(engine.boot>0);
    assert.equal(engine.samples,4);
    assert.deepEqual(engine.errors,[]);
  }
  const tick=controls();
  for(const [i,f] of world.frames.entries()){
    assert.deepEqual(f.state,tick(sequence[i]));
    for(const k of ['hdr','rgba'])assert.match(f[k],/^[a-f0-9]{64}$/);
    assert.equal(f.hdrFormat,'rg11b10ufloat');
    assert.equal(f.canvasFormat,world.device.format);
    assert.ok(f.peak>1&&Number.isFinite(f.peak));
    assert.equal(f.coverage,w*w*9/16);
    assert.deepEqual(babylon.frames[i],f,'image or state mismatch on tick '+(i+1));
  }
  const unique=new Set(world.frames.map(f=>f.hdr)).size;
  assert.ok(unique>=12);
  return {w,frames:sequence.length,unique,peak:Math.max(...world.frames.map(f=>f.peak)),
    world:world.bytes.liveBytes,babylon:babylon.bytes.liveBytes,framesDigest:digest(JSON.stringify(world.frames))};
}
export function quality(w,dir=folder,options={}){
  const data=JSON.parse(readFileSync(join(dir,'quality-'+w+'.json')));
  const summary=validate(data,w,makePages(w,true,options).info);
  return {data,summary};
}
export async function runQuality(w,dir,modules,options={}){
  const file=join(dir,'quality-'+w+'.json');
  assert.ok(!existsSync(file));
  const {pages,info,compileMs}=makePages(w,true,options);
  const data={width:w,utc:new Date().toISOString(),info,version:'8.30.0',keys,compileMs};
  await session(w,pages,async open=>{
    for(const id of ['world','babylon'])await open(id,async(p,start)=>{
      const setup=await ready(id,p,w,start);
      const bytes=await p.ev('orbitBytes()');
      const samples=await p.ev('orbitSamples');
      const frames=[];
      for(const key of keys)frames.push(await capture(p,w,key));
      const errors=await p.ev('globalThis.errs??globalThis.wl?.renderer.errors??[]');
      data[id]={...setup,bytes,samples,frames,errors};
    });
  },modules);
  writeFileSync(file,JSON.stringify(data)+'\n',{flag:'wx'});
  return validate(data,w,info);
}
