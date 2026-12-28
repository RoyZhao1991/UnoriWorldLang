import {editions} from '../projection/editions.mjs';
import {openPages} from '../scatter-beam.mjs';
import {frame} from '../grazing-replay.mjs';
import {ROOT} from '../util.mjs';
import {target} from '../triptych-reference.mjs';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';

const read=s=>JSON.parse(readFileSync(join(ROOT,'evidence',s+'.json')));
const points=[...read('continuation/forward').rows,...read('projection/certificate').points.map(r=>({...r,kind:'hidden',
  branches:r.roots.map(b=>[...b.exit,(b.J[0]+b.J[1])/2])}))];
const baseline=read('projection/field/quality').rows;
const [out,...patches]=process.argv.slice(2);
assert.ok(out);
process.env.WL_FIELD='1';
const {pages:{projected},info}=await editions(false,patches.length?patches:[join(ROOT,'evidence/branches/probe.patch')]);
const rows=[];
async function inspect(w,points){
  const a=new Float16Array(capture.hdr.buffer,capture.hdr.byteOffset,capture.hdr.byteLength/2);
  const probes=await globalThis.pullProbe();
  return points.map(([x,y],i)=>{
    const j=(y*w+x)*4;
    return {raw:probes[i],rgb:[a[j],a[j+1],a[j+2]]};
  });
}
for(const w of [1920,320,640,960,1280]){
  await openPages(w,{projected},open=>open('projected',async p=>{
    const ticks=[...new Set(points.filter(r=>r.w===w).map(r=>r.t))].sort((a,b)=>a-b);
    const ask=(fn,...args)=>p.ev('('+fn+')(...'+JSON.stringify(args)+')',90000);
    let last=0;
    for(const t of ticks){
      if(t>last)assert.ok(!await p.ev('wl.step('+(t-last)+')'));
      last=t;
      const pts=points.filter(r=>r.w===w&&r.t===t),xy=pts.map(r=>[r.x,r.y]);
      await ask(async q=>{globalThis.pullProbe=await wl.world.cinema.inspectTransport(q);},xy);
      const f=await ask(frame,0,w);
      const prior=baseline.find(r=>r.w===w&&r.k==='projected'&&r.t===t);
      assert.equal(f.state,prior.state);
      const words=await ask(inspect,w,xy);
      const values=pts.map(({kind,x,y,rgb,branches},i)=>{
        const {raw,rgb:observed}=words[i];
        assert.equal(raw[3],1);
        const location=raw.slice(0,3),sun=raw.slice(4,7),hint=raw.slice(8,12);
        const [layers,count,n,straight]=raw.slice(12,16);
        const attempts=Array.from({length:n},(_,j)=>raw.slice(16+8*j,24+8*j));
        assert.equal(count,attempts.filter(r=>r[7]===1).length+Number(straight>0));
        return {kind,x,y,location,target:target(x,y,w),sun,hint,layers,count,straight,attempts,observed,
          expected:rgb,branches:branches.map(r=>r.slice(0,3))};
      });
      rows.push({w,t,...f,identical:f.hdr===prior.hdr&&f.rgba===prior.rgba,values});
    }
    console.log(w,ticks.length,'frames');
  }));
}
writeFileSync(out,JSON.stringify({info,rows})+'\n');
