// Default re-solves the archived counterexamples. --measure emits a new
// independent report. --audit repeats discovery and checks the archive.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {atlas} from './atlas.mjs';
import {certify} from './disks.mjs';
import {cobalt,cubic} from './optics.mjs';
import {cobalt as mesh} from '../../continuation/forward-map.mjs';
import {target} from '../../triptych-reference.mjs';
import {reference} from '../../fold-flux-reference.mjs';
import {probe} from '../../continuation/critical.mjs';

const w=1920,h=1080,pitch=2*13.996*Math.tan(.05)/h;
const lo=Math.ceil(h/2-.5-.66/pitch),hi=Math.floor(h/2-.5-.4/pitch);
const times=[0,20,37,63,87,111,135,29,30,60];
function time(t){
  let s=0;
  for(let i=0;i<t;i++)s=Math.fround(s+Math.fround(1/60));
  return s;
}
function control(){
  const field=atlas(cubic(),{step:4,depth:6});
  const peak=2/(3*Math.sqrt(3));
  let solved=0,unresolved=0;
  for(const x of [...Array.from({length:1001},(_,i)=>(i-500)/1000),peak,-peak,peak-1e-6,peak+1e-6]){
    const count=field.classify(x,.07,true);
    if(Math.abs(x)===peak){assert.equal(count.status,'unresolved');unresolved++;continue;}
    assert.equal(count.roots,Math.abs(x)<peak?3:1);
    solved++;
  }
  return {solved,unresolved};
}
export function truth({t,x,y,count,seeds,rejects}){
  const seconds=time(t);
  const q=reference(x,y,w,seconds);
  const r=q.complete?q:probe(x,y,w,t);
  const roots=r.roots.map(p=>({exit:p.exit.slice(0,2),box:p.box,J:p.jacobianRange??p.determinant,rgbRange:p.rgbRange}));
  assert.equal(roots.length,3);
  assert.equal(roots.filter(a=>a.J[1]<0).length,1);
  return {w,t,x,y,seconds,count,seeds,rejects,solver:q.complete?'reference':'probe',
    boxes:r.boxes,initialUnresolved:q.unresolved.length,expected:roots.length,rgb:r.rgb,rgbRange:r.rgbRange,roots};
}
export function assemble(frames,points){
  const totals={};
  for(const f of frames)for(const [k,v] of Object.entries(f))if(k!=='t')totals[k]=(totals[k]??0)+v;
  totals.pixels=w*(hi-lo+1)*frames.length;
  totals.single=totals.pixels-totals.triples-totals.unresolved;
  totals.counterexamples=points.length;
  totals.silent=points.filter(p=>!p.rejects).length;
  totals.missingRoots=points.reduce((z,p)=>z+p.expected-p.count,0);
  totals.fallbackBoxes=points.reduce((z,p)=>z+p.boxes,0);
  return {w,h,rows:[lo,hi],step:.03,depth:3,control:control(),totals,frames,points};
}
export function measure(visit){
  const frames=[],points=[];
  for(const t of times){
    const seconds=time(t),model=cobalt(seconds),counts=atlas(model),field=mesh(seconds);
    const {stats,exceptional,mask}=counts.raster(w,h,lo,hi,pitch,true);
    let tested=0,triples=0,verified=0;
    for(const [x,y,n] of exceptional.filter((_,i)=>i%3===0)){
      const q=reference(x,y,w,seconds);
      const r=q.complete?q:probe(x,y,w,t);
      assert.equal(n,r.roots.length);
      tested++;
    }
    for(let i=0;i<mask.length;i++){
      if(mask[i]!==3){assert.ok(mask[i]===1||mask[i]===0);continue;}
      triples++;
      const x=i%w,y=lo+Math.floor(i/w),[a,b]=target(x,y,w);
      const {roots,seeds,rejects}=field.query(a,b);
      if(roots.length===3&&roots.filter(p=>p.jacobian<0).length===1&&certify(model,a,b,roots,3)){
        verified++;
        visit?.({x,y,t,a,b,roots});
      }else{
        const record=truth({t,x,y,count:roots.length,seeds,rejects});
        points.push(record);
        visit?.({x,y,t,a,b,rgb:record.rgb});
      }
    }
    frames.push({t,pre:counts.stats.intervalCalls,refined:stats.refined,changes:stats.changes,
      localCalls:stats.calls,unresolved:stats.uncertain,triples,verified,tested});
  }
  return assemble(frames,points);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const mode=process.argv[2]??'--quick';
  assert.ok(['--measure','--quick','--audit'].includes(mode));
  if(mode==='--measure')console.log(JSON.stringify(measure()));
  else{
    const saved=JSON.parse(readFileSync(new URL('../../../evidence/projection/certificate.json',import.meta.url),'utf8'));
    const fresh=mode==='--quick'?assemble(saved.frames,saved.points.map(truth)):measure();
    assert.deepEqual(fresh,saved);
    console.log(JSON.stringify({mode,control:fresh.control,totals:fresh.totals}));
  }
}
