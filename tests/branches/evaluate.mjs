import {collect,build,ticks,W,H} from './fold-lines.mjs';
import {single,rgb} from './precision.mjs';
import {certify} from '../projection/cert/disks.mjs';
import {forward} from '../triptych-reference.mjs';
import {cobalt as original} from '../continuation/forward-map.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const {abs,max,min,hypot,fround:f}=Math;
const mode=process.argv[2]??'--audit';
assert.ok(['--audit','--measure','--quick'].includes(mode));
const quick=mode==='--quick';
const cases=JSON.parse(readFileSync(new URL('../../evidence/projection/certificate.json',import.meta.url))).points;
function summary(a){
  a.sort((a,b)=>a-b);
  return {total:a.reduce((s,v)=>s+v,0),mean:a.reduce((s,v)=>s+v,0)/a.length,
   min:a[0],p50:a[Math.ceil(.5*a.length)-1],p95:a[Math.ceil(.95*a.length)-1],
   p99:a[Math.ceil(.99*a.length)-1],max:a.at(-1)};
}
const modes=['f64','stored','world','relative'];
const rows=Object.fromEntries(modes.map(k=>[k,{residual:[],rgbError:[],position:[],wrong:0,over001:0,over01:0}]));
const frames=[],evals=[],steps=[],nearest=[],determinants=[];
let count=0,other=0,bad=0,mismatch=0;
function check(mode,r,roots,linear,q){
  const row=rows[mode],rgbR=rgb(r,q.p);
  const rel=max(...rgbR.map((x,j)=>abs(x/linear[j]-1)));
  const unused=new Set(roots);
  let position=0,err=0,wrong=0;
  for(const p of r){
    err=max(err,hypot(p.receiver[0]-q.p[0],p.receiver[1]-q.p[1]));
    const ds=roots.map(a=>hypot(a.exit[0]-p.exit[0],a.exit[1]-p.exit[1]));
    const d=min(...ds),target=roots[ds.indexOf(d)];
    if(!target||!unused.delete(target)||p.jacobian*target.jacobian<=0)wrong++;
    position=max(position,d);
  }
  row.wrong+=+(wrong>0);row.residual.push(err);row.rgbError.push(rel);row.position.push(position);
  row.over001+=+(rel>.001);row.over01+=+(rel>.01);
  if(!row.worst||rel>row.worst.rel)row.worst={t:q.t,x:q.x,y:q.y,rel,blue:linear[2],estimate:rgbR[2]};
}
const options={refine:0,margin:0,jTol:1e-5,fTol:1e-8};
for(const t of quick?[ticks[0]]:ticks){
  const f0=collect(t),ref=original(f0.s),b=build(f0,options);
  let n=0,fix=0;
  for(const q of f0.pixels){
    const a=b.query(q),actual=a.roots;
    if(!certify(f0.model,...q.p,actual,3)){bad++;continue;}
    count++;evals.push(a.evals);other+=+(a.used===2);
    n+=a.evals;
    for(const p of actual){
      steps.push(p.i);determinants.push(abs(p.jacobian));
      for(const r of actual)if(p!==r)nearest.push(hypot(p.u-r.u,p.v-r.v));
    }
    const c=cases.find(p=>p.t===t&&p.x===q.x&&p.y===q.y);
    const expected=c?c.roots.map(p=>({exit:p.exit,jacobian:p.J[0]})):ref.query(...q.p).roots;
    const linear=c?c.rgb:rgb(expected,q.p);
    if(c){
      fix++;
      const sum=rgb(actual,q.p);
      if(sum.some((x,i)=>x<c.rgbRange[i][0]||x>c.rgbRange[i][1]))mismatch++;
    }
    check('f64',actual,expected,linear,q);
    const stored=actual.map(r=>forward(f(r.u),f(r.v),f0.s));
    check('stored',stored,actual,rgb(actual,q.p),q);
    check('world',a.initial.map(single(q.p,f0.s,false)),actual,rgb(actual,q.p),q);
    check('relative',a.initial.map(single(q.p,f0.s,true)),actual,rgb(actual,q.p),q);
  }
  const {corners,edgeSamples,segments,items,charts}=b.stats;
  // Illustrative packed layout. Excludes the independent count certificate,
  // the root output, prefix-scan scratch and all host-side objects.
  const packedBytes=4*corners+32*edgeSamples+8*segments+16*items+48*charts+4*(W+H+2);
  frames.push({t,points:f0.pixels.length,...b.stats,evals:n,fix,packedBytes});
}
const precision={};
for(const [k,r] of Object.entries(rows)){
  precision[k]={...r,residual:summary(r.residual),rgbError:summary(r.rgbError),position:summary(r.position)};
}
const pre={};
for(const key of ['corners','edgeSamples','segments','items','charts','foldSamples','packedBytes'])
 pre[key]=summary(frames.map(f=>f[key]));
const report={options,count,other,bad,mismatch,pre,frames,evals:summary(evals),steps:summary(steps),
 smallestGap:min(...nearest),minAbsJ:min(...determinants),precision};
assert.ok(count===(quick?364:11516)&&!bad&&!mismatch);
assert.equal(frames.reduce((n,r)=>n+r.fix,0),quick?2:15);
assert.equal(precision.f64.wrong,0);
assert.ok(precision.f64.rgbError.max<1e-7);
if(mode==='--measure')console.log(JSON.stringify(report));
else{
  const saved=JSON.parse(readFileSync(new URL('../../evidence/branches/lines.json',import.meta.url)));
  if(quick)assert.deepEqual(frames[0],saved.frames[0]);
  else assert.deepEqual(report,saved);
  console.log(JSON.stringify({mode,count,verified:count*3,other,bad,mismatch,
    worstResidual:precision.f64.residual.max,worstRGB:precision.f64.rgbError.max}));
}
