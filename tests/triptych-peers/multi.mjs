// Supplemental light samples drawn from the original branch-count mask.
import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from '../util.mjs';
import {digest} from '../scatter-beam.mjs';
import {build,ids} from './build.mjs';
import {header,visit} from './session.mjs';
import {capture} from './client.mjs';
import {audit} from './audit.mjs';
import {atlas} from '../projection/cert/atlas.mjs';
import {cobalt} from '../projection/cert/optics.mjs';
import {reference} from '../fold-flux-reference.mjs';
import {pitch,W} from '../branches/fold-lines.mjs';

// Runs in the supplying renderer's browser page, after the original quality
// capture, before issuing another frame. Hash this second read independently.
async function select(){
  const parts=await Promise.all(['lightA','lightB','lightC','lightD'].map(k=>app.read(k)));
  const a=new Float32Array(parts[0].length*4);
  parts.forEach((v,i)=>a.set(v,i*v.length));
  const multi=[];
  for(let j=3;j<a.length;j+=4)if(a[j]>1)multi.push((j-3)/4);
  const n=Math.min(16,multi.length),samples=[];
  for(let i=0;i<n;i++){
    const rank=Math.floor((i+.5)*multi.length/n),k=multi[rank];
    samples.push([k,...a.slice(4*k,4*k+4)]);
  }
  return {hdr32:new Uint8Array(await crypto.subtle.digest('SHA-256',a)).toHex(),count:multi.length,samples};
}

function verify(q,data){
  assert.equal(data.quality,digest(JSON.stringify(q)));
  const {w,h,fullHeight,y0,phases,ticks}=q.header;
  const {results}=data;
  for(const id of ids){
    const {device,version,frames}=results[id];
    assert.deepEqual(device,q.results[id].setup.device);
    assert.equal(version,q.results[id].setup.version);
    assert.equal(frames.length,phases.length);
    // All samples and hashes must be bit-identical, so the independent
    // optical calculation only has to be performed once per unique target.
    assert.deepEqual(frames,results.world.frames);
    for(const [i,f] of frames.entries()){
      const {output}=q.results[id].frames[i];
      assert.equal(f.phase,phases[i]);
      assert.equal(f.hdr32,output.hdr32);
      assert.deepEqual(f.image,output.image);
    }
  }
  return results.world.frames.map(({phase,count,samples},i)=>{
    const {output}=q.results.world.frames[i];
    // Reconstruct the sampling population independently in row-major order.
    const {mask,stats}=atlas(cobalt(phase)).raster(w,fullHeight,y0,y0+h-1,pitch*W/w,true);
    assert.equal(stats.uncertain,0);
    assert.equal(digest(mask),output.mask);
    assert.deepEqual(stats.histogram,output.histogram);
    const indices=[];
    for(const [k,n] of mask.entries())if(n>1)indices.push(k);
    assert.ok(indices.length>0,'Expected a multi-root region');
    assert.equal(count,indices.length);
    assert.equal(samples.length,Math.min(16,count));
    let worst=0;
    for(const [j,row] of samples.entries()){
      assert.equal(row.length,5);
      const [k,r,g,b,n]=row;
      const rank=Math.floor((2*j+1)*count/(2*samples.length));
      assert.equal(k,indices[rank]);
      assert.equal(n,mask[k]);
      const ref=reference(k%w,y0+Math.floor(k/w),w,phase);
      assert.ok(ref.complete);
      assert.equal(ref.roots.length,n);
      for(const [c,range] of ref.rgbRange.entries())for(const endpoint of range){
        const value=[r,g,b][c];
        assert.ok(Number.isFinite(value)&&value>0&&endpoint>0);
        worst=Math.max(worst,Math.abs(value/endpoint-1));
      }
    }
    assert.ok(worst<=.01,'Relative channel error exceeds 1%');
    return {w,h,tick:ticks[i],multiTargets:count,samples:samples.length,maxRelativeChannelBound:worst};
  });
}

const [mode='--audit',dir=join(ROOT,'evidence/triptych-peers'),...widths]=process.argv.slice(2);
assert.ok(['--audit','--probe'].includes(mode));
for(const w of widths.length?widths.map(Number):[320,1920,3840]){
  const path=join(dir,'multi-'+w+'.json');
  if(mode==='--probe')assert.ok(!existsSync(path),'Use a fresh multi-sample destination');
  const q=JSON.parse(readFileSync(join(dir,'quality-'+w+'.json')));
  const b=build(w,q.header.ticks);
  assert.deepEqual(q.header,header(b));
  audit(q,b);
  const {h,phases}=q.header;
  let data;
  if(mode==='--probe'){
    const results={};
    await visit(b,ids,true,async(id,setup,p)=>{
      assert.deepEqual(setup.device,q.results[id].setup.device);
      const frames=[];
      for(const [i,phase] of phases.entries()){
        const f=await p.ev('('+capture+')('+phase+','+w+','+h+')',120000);
        const {output}=q.results[id].frames[i];
        assert.deepEqual(f.output,output);
        const extra=await p.ev('('+select+')()',120000);
        assert.equal(extra.hdr32,output.hdr32);
        frames.push({phase,image:f.output.image,...extra});
      }
      results[id]={device:setup.device,version:setup.version,frames};
      console.log(w,id,frames.map(f=>f.count));
    });
    data={utc:new Date().toISOString(),quality:digest(JSON.stringify(q)),results};
  }else data=JSON.parse(readFileSync(path));
  const rows=verify(q,data);
  if(mode==='--probe')writeFileSync(path,JSON.stringify(data)+'\n',{flag:'wx'});
  console.log(JSON.stringify(rows));
}
