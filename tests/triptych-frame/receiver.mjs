// Replay the real clock values from the full scene through the .wl map.
// Every lattice point runs through the inverse and the physical sum. No
// sampling mask or reference radiance enters a compute dispatch.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {gzipSync,gunzipSync} from 'node:zlib';
import {compile} from '../../src/compile.mjs';
import {validate} from '../../verify/index.mjs';
import {webPage} from '../../src/web.mjs';
import {ROOT} from '../util.mjs';
import {digest} from '../scatter-beam.mjs';
import {launch} from '../browser.mjs';
import {band} from './band.mjs';

const [mode='--audit',dir=join(ROOT,'evidence/triptych-frame'),...args]=process.argv.slice(2);
assert.ok(['--probe','--audit'].includes(mode));
const source=join(ROOT,'tests/triptych-frame/receiver.wl');
const c=compile(source,{portable:true,verify:validate});
assert.deepEqual(c.diags.json(),[]);assert.ok(c.proof.ok);
const page=webPage(c),plan=c.meta.compute;
const batch=plan.buffers.find(b=>b.name==='points').count;
assert.equal(plan.jobs.length,3);

async function visit(grid,phase,n){
  const g=wl.world.compute,before=g.stats.dispatches;
  wl.io.write({grid,phase});
  await g.prepareFrame();
  // This is a compute-only program. A view may suppress an empty draw.
  wl.frame(0);
  if(wl.trap||wl.lost||wl.renderer.errors.length||g.stats.dispatches-before!==3)
    throw Error('Invalid optical replay '+JSON.stringify([wl.trap,wl.lost,wl.renderer.errors,g.stats.dispatches-before]));
  const result=await g.read('light',0,n),counts=new Uint8Array(n);
  if(result.length!==4*n)throw Error('Invalid output size');
  for(let i=0;i<n;i++){
    const j=i*4,k=result[j+3];
    if(!Number.isInteger(k)||k< -1||k>6||!Number.isFinite(result[j]+result[j+1]+result[j+2]))
      throw Error('Invalid output');
    counts[i]=k<0?255:k;
  }
  globalThis.collected=result;
  return {builds:g.stats.inverseBuilds,counts:counts.toBase64(),hash:new Uint8Array(
    await crypto.subtle.digest('SHA-256',result)).toHex()};
}
function extract(ids){
  const a=new Float32Array(3*ids.length);
  for(const [j,i] of ids.entries())for(let c=0;c<3;c++)a[3*j+c]=collected[4*i+c];
  globalThis.collected=null;
  return new Uint8Array(a.buffer).toBase64();
}
const compressed=b=>gzipSync(b).toString('base64');
const read=(text,n)=>gunzipSync(Buffer.from(text,'base64'),{maxOutputLength:n});
async function capture(w,plans,header){
  const tmp=mkdtempSync(join(tmpdir(),'wl-lattice-'));
  let browser;
  try{
    const file=join(tmp,'test.html');
    writeFileSync(file,page);
    browser=await launch({width:320,height:180,developer:false});
    const p=await browser.page(pathToFileURL(file).href+'?manual=1&quality=native&size=320x180');
    try{
      await p.ready(90000);
      const frames=[];
      for(const {ids,info,mask} of plans){
        const counts=[],values=[],hashes=[];
        for(let offset=0;offset<mask.length;offset+=batch){
          const grid=[w,w*9/16,info.first,offset],n=Math.min(batch,mask.length-offset);
          const {builds,hash,counts:raw}=await p.ev('('+visit+')('+JSON.stringify(grid)+','+info.phase+','+n+')',60000);
          assert.equal(builds,1+frames.length);
          const count=Buffer.from(raw,'base64');assert.equal(count.length,n);
          counts.push(count);hashes.push(hash);
          const start=w*info.first+offset;
          const indices=ids.filter(k=>k>=start&&k<start+n).map(k=>k-start);
          const saved=await p.ev('('+extract+')('+JSON.stringify(indices)+')');
          values.push(Buffer.from(saved,'base64'));
        }
        const count=Buffer.concat(counts),rgb=Buffer.concat(values);
        frames.push({info,counts:compressed(count),hashes,rgb:compressed(rgb),hash:digest(rgb)});
        console.log(w,info.t,mask.length,info.count,digest(count)===info.mask);
      }
      const setup=await p.ev('({adapter:wl.world.metrics().adapter,agent:navigator.userAgent,pool:wl.world.compute.stats.mapPool,bytes:wl.world.compute.stats.bytes})');
      assert.deepEqual(p.errors(),[]);
      return {header,setup,frames,utc:new Date().toISOString()};
    }finally{await p.close();}
  }finally{await browser?.close();rmSync(tmp,{recursive:true,force:true});}
}

for(const w of args.length?args.map(Number):[1920,3840]){
  const original=readFileSync(join(dir,'quality-'+w+'.json')),q=JSON.parse(original);
  const plans=q.frames.filter(f=>f.energy).map(f=>{
    const {info}=f.energy;
    const selection=band(w,info.t,f.phase);
    assert.deepEqual(selection.info,info);
    return selection;
  });
  assert.equal(plans.length,6);
  const file=join(dir,'receiver-'+w+'.json');
  const header={w,batch,source:digest(readFileSync(source)),page:digest(page),program:digest(c.wasm),
    fullScene:digest(original),probe:digest(visit.toString()+extract.toString())};
  const data=mode==='--probe'?await capture(w,plans,header):JSON.parse(readFileSync(file));
  assert.deepEqual(data.header,header);
  assert.deepEqual(data.setup.adapter,q.setup.adapter);
  assert.equal(data.setup.agent,q.setup.agent);
  assert.equal(data.setup.pool.unavailable,0);
  assert.equal(data.setup.pool.builds,plans.length-1);
  assert.equal(data.frames.length,plans.length);
  const tally={w,points:0,roots:0,checked:0,mismatches:0,examples:[]};
  for(const [i,{info,mask,ids}] of plans.entries()){
    const f=data.frames[i];
    assert.deepEqual(f.info,info);
    const counts=read(f.counts,mask.length),rgb=read(f.rgb,ids.length*12);
    assert.equal(counts.length,mask.length);assert.equal(rgb.length,12*ids.length);
    assert.equal(f.hash,digest(rgb));
    assert.equal(f.hashes.length,Math.ceil(mask.length/batch));
    for(const h of f.hashes)assert.match(h,/^[a-f0-9]{64}$/);
    tally.points+=mask.length;tally.checked+=ids.length;
    for(let j=0;j<mask.length;j++){
      if(counts[j]!==255)tally.roots+=counts[j];
      if(counts[j]===mask[j])continue;
      tally.mismatches++;
      if(tally.examples.length<12)tally.examples.push({t:info.t,x:j%w,y:info.first+Math.floor(j/w),found:counts[j],expected:mask[j]});
    }
  }
  if(mode==='--probe')writeFileSync(file,JSON.stringify({...data,tally})+'\n',{flag:'wx'});
  else assert.deepEqual(data.tally,tally);
  console.log(JSON.stringify(tally));
}
