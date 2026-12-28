import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {gzipSync,gunzipSync} from 'node:zlib';
import {compile} from '../../src/compile.mjs';
import {validate} from '../../verify/index.mjs';
import {webPage} from '../../src/web.mjs';
import {ROOT} from '../util.mjs';
import {launch} from '../browser.mjs';
import {digest} from '../scatter-beam.mjs';
import {observe} from '../orbit-peer/observe.mjs';
import {input} from './field.mjs';
import {atlas} from '../projection/cert/atlas.mjs';
import {cobalt} from '../projection/cert/optics.mjs';
import {W,H,first,last,pitch,seconds} from '../branches/fold-lines.mjs';
import {probe} from '../continuation/critical.mjs';
import {reference} from '../fold-flux-reference.mjs';

const [mode='--audit',file=join(ROOT,'evidence/equation/inverse/receiver.json'),preview]=process.argv.slice(2);
assert.ok(['--measure','--audit'].includes(mode));
const entry=join(ROOT,'tests/equation/receiver.wl');
const c=compile(entry,{portable:true,verify:validate}),page=webPage(c);
assert.deepEqual(c.diags.json(),[]);assert.ok(c.proof.ok);
const {buffers,jobs}=c.meta.compute;
assert.equal(buffers.filter(b=>b.immutable).length,1);
assert.deepEqual(jobs.filter(j=>j.inverse).map(j=>j.inverse.table),['$inverse0','$inverse0']);
assert.deepEqual(jobs.filter(j=>j.inverse).map(j=>j.rate),['start','frame']);
const w=1280,h=720,t=111,s=seconds(t),n=W*(last-first+1);
const sequence=[{ticks:0},{ticks:65},{key:'Space'},{key:'KeyC'},
  {pointer:[1,.3,.21]},{pointer:[0,.46,.23]},{pointer:[2,.46,.23]},{wheel:3},{key:'KeyR'}];
const header={w,h,sequence,page:digest(page),wasm:digest(c.wasm),
  program:digest(readFileSync(entry)),law:digest(readFileSync(join(ROOT,'tests/equation/law.wl'))),
  render:digest(observe.toString()),probe:digest(sample.toString()),t};
async function sample(steps,w,h,opening){
  const g=wl.world.compute,before=g.stats.dispatches;
  if(wl.step(steps)||!wl.frame(0))throw Error('Frame error');
  const image=await readOrbit(wl.renderer.device,w,h);
  const values=await g.read('field');
  const histogram={},issues=[];let peak=0;
  for(let i=0;i<values.length;i+=4){
    const k=values[i+3];
    if(k!==1&&k!==3&&issues.length<4){
      const at=i/4,read=async (key,j,n)=>Array.from(await g.read(key,j,n));
      issues.push({at,p:await read('pixels',at,1),r:await read('branches',at*7,7)});
    }
    histogram[k]=(histogram[k]??0)+1;
    for(let j=0;j<3;j++){
      if(!(values[i+j]>0&&Number.isFinite(values[i+j])))throw Error('Invalid optical output '+i+','+k);
      peak=Math.max(peak,values[i+j]);
    }
  }
  if(opening)globalThis.band=new Uint8Array((await g.read('light')).buffer);
  if(wl.trap||wl.lost||wl.renderer.errors.length||g.stats.dispatches-before!==3)throw Error('Invalid draw');
  return {image,histogram,peak,issues,hash:new Uint8Array(await crypto.subtle.digest('SHA-256',values)).toHex(),
    state:['scan','live','marked'].map(k=>wl.state('receiver.'+k)),samples:orbitSamples};
}
async function run(){
  const dir=mkdtempSync(join(tmpdir(),'wl-receiver-')),path=join(dir,'receiver.html');
  writeFileSync(path,page);
  const browser=await launch({width:w,height:h,developer:false});
  try{
    const p=await browser.page('about:blank'),frames=[];
    try{
      await p.cdp('Page.addScriptToEvaluateOnNewDocument',{source:'('+observe+')()'});
      await p.cdp('Page.navigate',{url:pathToFileURL(path).href+'?manual=1&quality=native&size=1280x720'});
      await p.ready(90000);
      const setup=await p.ev('({adapter:wl.world.metrics().adapter,agent:navigator.userAgent,bytes:wl.world.compute.stats.bytes})');
      for(const [i,e] of sequence.entries()){
        await input(p,e,w);
        const f=await p.ev('('+sample+')('+(e.ticks??1)+','+w+','+h+','+(i===0)+')',60000);
        frames.push(f);
        console.log(i,JSON.stringify([f.state,f.histogram,f.peak,f.issues]));
        if(preview&&i===0)await p.shot(resolve(preview));
      }
      const bytes=Buffer.alloc(n*16);
      const step=512*1024;
      for(let i=0;i<bytes.length;i+=step){
        const chunk=await p.ev('band.subarray('+i+','+(i+step)+').toBase64()');
        assert.equal(bytes.write(chunk,i,'base64'),Math.min(step,bytes.length-i));
      }
      assert.deepEqual(p.errors(),[]);
      return {header,setup,frames,utc:new Date().toISOString(),bytes};
    }finally{await p.close();}
  }finally{await browser.close();rmSync(dir,{recursive:true,force:true});}
}

const data=mode==='--measure'?await run():JSON.parse(readFileSync(file));
assert.deepEqual(data.header,header);
const {frames,setup}=data;
assert.equal(frames.length,sequence.length);
assert.equal(setup.adapter.fallback,false);
for(const f of frames){
  assert.ok(f.peak>1&&f.image.peak>1&&f.image.coverage===w*h);
  assert.equal(f.samples,4);
  assert.equal(f.image.hdrFormat,'rg11b10ufloat');
  assert.equal((f.histogram[1]??0)+(f.histogram[3]??0),1280*336);
}
assert.notEqual(frames[0].hash,frames[1].hash);
assert.equal(frames[1].hash,frames[2].hash);
assert.equal(frames[2].hash,frames[3].hash);
assert.notEqual(frames[2].image.rgba,frames[3].image.rgba);
assert.notEqual(frames[4].hash,frames[5].hash);
assert.equal(frames[5].hash,frames[6].hash);
assert.notEqual(frames[6].hash,frames[7].hash);
assert.equal(frames[8].state[1],1);
assert.equal(frames[8].state[2],0);
// Independent counts across the entire receiver. Compare the actual
// GPU Fresnel/absorption and summed RGB against interval energy bounds.
const {mask,stats}=atlas(cobalt(s)).raster(W,H,first,last,pitch,true);
assert.equal(stats.uncertain,0);
const indices=[];
for(let i=0;i<n;i++)if(mask[i]>1||i%257===0)indices.push(i);
let saved;
if(data.bytes){
  const a=new Float32Array(data.bytes.buffer,data.bytes.byteOffset,n*4);
  for(let i=0;i<n;i++){
    assert.equal(a[4*i+3],mask[i],'wrong branch count at '+i);
    for(let j=0;j<3;j++)assert.ok(a[4*i+j]>0&&Number.isFinite(a[4*i+j]));
  }
  saved=new Float32Array(indices.length*4);
  for(const [i,k] of indices.entries())saved.set(a.subarray(k*4,k*4+4),i*4);
  data.digest=digest(data.bytes);delete data.bytes;
  data.saved=gzipSync(saved).toString('base64');
}else{
  const raw=gunzipSync(Buffer.from(data.saved,'base64'),{maxOutputLength:indices.length*16});
  assert.equal(raw.length,indices.length*16);
  saved=new Float32Array(raw.buffer,raw.byteOffset,indices.length*4);
}
const result={histogram:stats.histogram,checked:indices.length,worst:0};
for(const [i,k] of indices.entries()){
  const x=k%W,y=first+Math.floor(k/W);
  const trial=reference(x,y,W,s),ref=trial.complete?trial:probe(x,y,W,t);
  assert.equal(saved[i*4+3],ref.roots.length);
  for(const [j,range] of ref.rgbRange.entries())for(const endpoint of range){
    const delta=Math.abs(saved[i*4+j]/endpoint-1);
    if(delta>result.worst){result.worst=delta;result.pixel=[x,y,j];}
  }
}
console.log(result);
assert.ok(result.worst<=.01);
if(mode==='--measure')writeFileSync(file,JSON.stringify({...data,result})+'\n',{flag:'wx'});
else assert.deepEqual(data.result,result);
