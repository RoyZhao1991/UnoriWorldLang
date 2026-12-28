// Samples whose interval boxes survived the first reference. Re-run from
// both versions of the same WL program. Keep a residual even for lit rays.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {archive,editions} from './editions.mjs';
import {critical,seams} from './critical.mjs';
import {digest,openPages} from '../scatter-beam.mjs';
import {frame} from '../grazing-replay.mjs';

const [mode='--audit',dir=archive]=process.argv.slice(2);
assert.ok(['--run','--audit'].includes(mode));
const file=join(dir,'witness.json');
const ids=['original','guided'];
const refs=[...critical(),...seams()];
assert.equal(refs.length,5);
const jobs=[];
for(const {w,t} of refs){
  if(jobs.some(x=>x.w===w&&x.t===t))continue;
  jobs.push({w,t,points:refs.filter(p=>p.w===w&&p.t===t)});
}
function read(w,coords){
  const {hdr}=capture;
  const a=new Float16Array(hdr.buffer,hdr.byteOffset,hdr.byteLength/2);
  const values=coords.map(([x,y])=>{
    const k=4*(w*y+x);
    return [a[k],a[k+1],a[k+2]];
  });
  return {values,seconds:wl.state('main.seconds')};
}
await editions(ids,async({info,pages})=>{
  const header={info,refs,probe:digest(frame.toString()+read.toString())};
  if(mode==='--run'){
    mkdirSync(dir,{recursive:true});assert.ok(!existsSync(file));
    const rows={};
    for(const w of new Set(jobs.map(x=>x.w)))await openPages(w,pages,async open=>{
      for(const id of ids)await open(id,async p=>{
        let previous=0;
        for(const {t,points} of jobs.filter(r=>r.w===w).sort((a,b)=>a.t-b.t)){
          assert.ok(!await p.ev('wl.step('+(t-previous)+')'));previous=t;
          const f=await p.ev('('+frame+')(0,'+w+')',120000);
          const coords=points.map(r=>[r.x,r.y]);
          const r=await p.ev('('+read+')('+w+','+JSON.stringify(coords)+')');
          rows[[w,t,id].join('-')]={...f,...r};
        }
      });
    });
    writeFileSync(file,JSON.stringify({header,rows})+'\n',{flag:'wx'});
  }
  const data=JSON.parse(readFileSync(file));
  assert.deepEqual(data.header,header);
  const sum=a=>a.reduce((x,y)=>x+y,0);
  for(const {w,t,points} of jobs){
    const [old,now]=ids.map(id=>data.rows[[w,t,id].join('-')]);
    for(const row of [old,now]){
      assert.equal(row.faces,40);assert.ok(!row.adapter.fallback);
      assert.deepEqual([row.ticks,row.seconds,row.state],[t,points[0].seconds,old.state]);
      assert.deepEqual(row.adapter,old.adapter);
      for(const k of ['hdr','rgba'])assert.match(row[k],/^[a-f0-9]{64}$/);
      assert.equal(row.values.length,points.length);
      assert.ok(row.values.every(c=>c.length===3&&c.every(x=>Number.isFinite(x)&&x>=0)));
    }
    for(const [j,{x,y,rgb}] of points.entries()){
      assert.ok(sum(rgb)>0);
      const err=row=>sum(row.values[j])/sum(rgb)-1;
      console.log(JSON.stringify({w,t,x,y,expected:rgb,actual:now.values[j],old:err(old),current:err(now)}));
    }
  }
});
