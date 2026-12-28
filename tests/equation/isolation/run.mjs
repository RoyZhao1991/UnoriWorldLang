// CPU replay. The independent count and radiance references are excluded
// from the queried map's construction, subdivision and final Newton solve.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {audit} from './audit.mjs';
import {compileMap} from '../../../src/equation-isolation.mjs';
import {optical} from './samples.mjs';
import {refine} from './refine.mjs';
import {atlas} from '../../projection/cert/atlas.mjs';
import {reference} from '../../fold-flux-reference.mjs';
import {probe} from '../../continuation/critical.mjs';
import {W,H,pitch,first,last,ticks,seconds} from '../../branches/fold-lines.mjs';
import {rgb} from '../../branches/precision.mjs';
const mode=process.argv[2]??'--quick';
assert.ok(['--quick','--audit','--measure'].includes(mode));
const file=new URL('../../../evidence/equation/isolation.json',import.meta.url);
const config={nx:330,ny:73,bins:256};
function frame(t){
 const model=optical(t),g=compileMap(model,config);
 const ref=atlas(model);
 const {mask,stats:independent}=ref.raster(W,H,first,last,pitch,true);
 assert.equal(independent.uncertain,0);
 let n=0,roots=0,zero=0,total=0,max=0,active=0,links=0;
 const solve={evals:0,checks:0,maxErr:0,maxCorrection:0,maxSteps:0};
 const energy={checked:0,max:0,worst:null,aboveOnePercent:0};
 const hist=new Map();
 for(let k=0;k<mask.length;k++){
   // Frame zero: full Cobalt band. Other poses: all multi-path pixels.
   // The selected screen location is the only per-pixel input to query.
   if(t!==0&&mask[k]===1)continue;
   const i=k%W,j=first+Math.floor(k/W),p=[(i+.5-W/2)*pitch,(H/2-j-.5)*pitch];
   const q=g.query(p);
   assert.notEqual(q.state,'unresolved');
   const c=q.cost.points+q.cost.boxes;
   hist.set(c,(hist.get(c)??0)+1);total+=c;max=Math.max(max,c);
   active+=q.cost.active;links+=q.cost.lookups;
   if(!c)zero++;
   const paths=[];
   for(const box of q.roots){
     const r=refine(model,p,box);
     assert.ok(r.ok,'independent enclosure at '+[t,i,j]);
     solve.evals+=r.evals;solve.checks+=r.checks;
     solve.maxSteps=Math.max(solve.maxSteps,r.evals);
     solve.maxErr=Math.max(solve.maxErr,r.err);
     solve.maxCorrection=Math.max(solve.maxCorrection,r.correction);
     paths.push(r.path);
   }
   assert.equal(paths.length,mask[k]);
   assert.equal(paths.reduce((z,a)=>z+Math.sign(a.jacobian),0),1);
   const linear=rgb(paths,p);
   assert.ok(linear.every(v=>Number.isFinite(v)&&v>0));
   if(paths.length>1||k%257===0){
     const truth=reference(i,j,W,seconds(t));
     const exact=truth.complete?truth:probe(i,j,W,t);
     const e=Math.max(...linear.map((v,index)=>Math.abs(v/exact.rgb[index]-1)));
     if(e>energy.max){energy.max=e;energy.worst=[i,j];}
     energy.aboveOnePercent+=+(e>.01);energy.checked++;
   }
   roots+=paths.length;n++;
 }
 function percentile(f){
   let s=0;
   for(const [k,v] of [...hist].sort(([a],[b])=>a-b)){s+=v;if(s>=f*n)return k;}
 }
 const pre=g.stats.points+g.stats.boxes;
 assert.equal(energy.aboveOnePercent,0);
 return {t,n,roots,solve,energy,zero,max,total,avg:total/n,active:active/n,links:links/n,
  p95:percentile(.95),p99:percentile(.99),pre:g.stats,amortized:(total+pre)/n,
  reference:{pre:ref.stats.intervalCalls,refinement:independent.calls,counts:independent.histogram}};
}
const report={config,audit:audit()};
if(mode!=='--quick'){
 report.frames=ticks.map(frame);
 const n=report.frames.reduce((z,q)=>z+q.reference.counts[3],0);
 assert.equal(n,11516);
}
if(mode==='--measure')writeFileSync(file,JSON.stringify(report,null,2)+'\n');
else {
 const previous=JSON.parse(readFileSync(file,'utf8'));
 if(mode==='--quick')delete previous.frames;
 assert.deepEqual(report,previous);
}
console.log(JSON.stringify({mode,samples:report.audit.light.n,lightMax:report.audit.light.maxColorError,
 frame0:report.frames?.[0],energySamples:report.frames?.reduce((n,f)=>n+f.energy.checked,0),
 peak:report.frames&&Math.max(...report.frames.map(f=>f.energy.max))}));
