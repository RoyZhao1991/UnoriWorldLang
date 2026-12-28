// Test the compiler-generated mathematical model. Only the checker sees
// reference branch counts, coordinates, independent interval tests or flux.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {equationModel,isolateModel} from '../../../src/equation-model.mjs';
import {ROOT} from '../../util.mjs';
import {digest} from '../../scatter-beam.mjs';
import {ticks,collect,build} from '../../branches/fold-lines.mjs';
import {forward} from '../../triptych-reference.mjs';
import {rgb} from '../../branches/precision.mjs';
import {certify} from '../../projection/cert/disks.mjs';

const [mode='--quick',file=join(ROOT,'evidence/equation/compiled.json')]=process.argv.slice(2);
assert.ok(['--measure','--audit','--quick'].includes(mode));
const entry=join(ROOT,'tests/equation/search.wl');
const config={nx:330,ny:73,bins:256};
function run(t){
  const f=collect(t);
  const angle=.033*Math.sin(.52*f.s),a=Math.cos(angle),b=Math.sin(angle);
  const model=equationModel(entry,'law.refract',[[0,0],[-.6*a,-.6*b],f.s]);
  // Translate to one local chart for the whole optical surface. The flat
  // receiver shift and the light direction are independent of the target.
  const D=f.model.domain.map((x,i)=>x-(i<2?3.6:.6));
  const map=isolateModel(model,D,config);
  const solved=f.pixels.map(({p})=>map.solve([p[0]+3*a-3.6,p[1]+3*b-.6]));
  const ref=build(f,{refine:0,margin:0,jTol:1e-5,fTol:1e-8});
  let paths=0,verified=0,within1=0,worst=0,steps=0,intervals=0;
  const failed=[];
  for(const [k,{status,roots,unresolved,cost}] of solved.entries()){
    intervals+=cost.points+cost.boxes;
    paths+=roots.length;
    const q=f.pixels[k],{p}=q;
    const points=roots.map(r=>({u:r.point?.[0]+3.6,v:r.point?.[1]+.6,jacobian:r.det}));
    if(status!=='isolated'||roots.length!==3||!certify(f.model,...p,points,3)){
      failed.push({x:q.x,y:q.y,status,count:roots.length,unresolved});continue;
    }
    verified++;
    steps+=roots.reduce((s,r)=>s+r.steps,0);
    const wanted=ref.query(q).roots;
    assert.ok(certify(f.model,...p,wanted,3));
    const color=rgb(wanted,p);
    const actual=rgb(points.map(({u,v,jacobian})=>({...forward(u,v,f.s),jacobian})),p);
    const e=Math.max(...actual.map((v,i)=>Math.abs(v/color[i]-1)));
    if(e<=.01)within1++;
    worst=Math.max(worst,e);
  }
  const report={t,ops:model.operations,pre:map.stats,queries:f.pixels.length,paths,verified,within1,worst,
    intervals,steps,failed:failed.slice(0,5),digest:digest(JSON.stringify(solved))};
  console.log(JSON.stringify(report));
  assert.equal(verified,report.queries);assert.equal(within1,report.queries);
  return report;
}
const frames=(mode==='--quick'?[0,111,30]:ticks).map(run);
const result={config,source:digest(readFileSync(join(ROOT,'tests/equation/law.wl'))),frames};
if(mode==='--measure')writeFileSync(file,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
if(mode==='--audit')assert.deepEqual(result,JSON.parse(readFileSync(file)));
