import assert from 'node:assert/strict';
import {line} from '../cohort-portable-proof/main-roles/tests/optimization-24h/spatial/cases.mjs';
import {build,same,sha} from '../cohort-portable-proof/main-roles/tests/optimization-24h/spatial/harness.mjs';
import {schedule} from '../cohort-portable-proof/main-roles/tests/optimization-24h/spatial/oracle.mjs';
import {compile as candidate} from './candidate/src/compile.mjs';
import {compile as witness} from './witness/src/compile.mjs';
import {solve} from './independent.mjs';
const key=q=>q.c.report.solutionCache.find(x=>x.stage==='factor');
export const branched=(n,heat)=>line(n,{heat}).replace('  probe flow1','  override (b0,b'+(n-1)+')=author\n  override (b1,b'+(n-2)+')=author\n  probe flow1');
function run(n,heat,steps=512){
 const program={text:branched(n,heat)};
 const world=build(program),trial=build(program,{compiler:candidate}),instrument=build(program,{compiler:witness});
 const apps=[world,trial,instrument];
 const k=key(instrument);
 assert.ok(k.guarded&&k.marker>0);
 const seen={sparse:0,dense:0,cached:0,negativeZero:0,reconnected:0,released:0,wrap:0};
 const identity=Array.from({length:n},(_,i)=>i),ord=world.c.report.networks[0].systems[0].steps.map(s=>Number(s.pivot.slice(1)));
 let previous=identity.slice(),lastDense=-1,maxError=0,maxFlow=0,maxGain=0;
 const notes=[];
 for(let t=0;t<steps;t++){
  const x=schedule(t);
  if(t<8){
   x.mode=[1,1,1,1,0,2,1,0][t];
   x.boost=[0,-0,-0,0,0,.625,.25,0][t];
   x.gap=t>3?.25:0;
  }
  if(t===64){
   for(const app of apps)app.w.i32[key(app).base>>2]=-1;
  }
  const marker=k.marker>>2;
  instrument.w.i32[marker]=-1;
  const before=instrument.w.i32[k.base>>2];
  for(const app of apps){
   app.write(x);
   if(Object.is(x.boost,-0))app.w.f32[app.c.meta.state['main.boost'].addr>>2]=-0;
   app.step();
   if(app!==world)same([world,app]);
  }
  const b=world.link.api.read();assert.equal(b.status,0);
  if(x.renew||x.resetStep)previous=identity.map(i=>i+(x.renew?x.seed:0));
  const ref=solve(n,heat,world.link.inputs(),previous,t%2?1:-1);
  previous=ref.v;
  for(let i=0;i<n;i++)maxError=Math.max(maxError,Math.abs(b['b'+i+'v']+b['b'+i+'c']-ref.v[i]));
  maxFlow=Math.max(maxFlow,Math.abs(b.rate-ref.flow));
  maxGain=Math.max(maxGain,Math.abs(b.gain-ref.g),Math.abs(b.autom-ref.conduct));
  assert.equal(b.area,ref.area);
  const generation=instrument.w.i32[k.base>>2],used=instrument.w.i32[marker];
  assert.equal(generation,trial.w.i32[key(trial).base>>2]);
  assert.equal(generation,world.w.i32[key(world).base>>2]);
  if(before===-1&&generation===0)seen.wrap++;
  const gains=new Float32Array(instrument.w.X.memory.buffer,k.base+4,k.inputs);
  const negativeZero=gains.some(g=>Object.is(g,-0));
  const degree=Array(n).fill(0);
  for(const [i,j] of ref.links)degree[Math.min(ord.indexOf(i),ord.indexOf(j))]++;
  const expected=negativeZero||degree.some(d=>d>1)?1:0;
  if(t<8||t>=63&&t<=66)notes.push({t,mode:x.mode,boost:negativeZero?'-0':x.boost,expected,used,generation});
  if(before===generation){
   assert.equal(used,-1);
   seen.cached++;
  }else{
   assert.equal(used,expected,'branch at '+t+' '+JSON.stringify(notes));
   seen[used?'dense':'sparse']++;
   if(negativeZero)seen.negativeZero++;
   if(lastDense===0&&used)seen.reconnected++;
   if(lastDense===1&&!used)seen.released++;
   lastDense=used;
  }
 }
 assert.ok(maxError<2e-6&&maxFlow<2e-6&&maxGain<2e-6,JSON.stringify({maxError,maxFlow,maxGain}));
 for(const k in seen)assert.ok(seen[k],k+' '+JSON.stringify(notes));
 return {n,heat,steps,seen,notes,maxError,maxFlow,maxGain,standardBytes:[world.info.standardBytes,trial.info.standardBytes],stateSha:sha(world.state)};
}
for(const heat of [false,true])console.log(JSON.stringify(run(6,heat)));
