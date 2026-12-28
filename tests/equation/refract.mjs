// CPU-only test of the generated refract_solve and refract_eval functions.
// Default: 164 independent witnesses. --sweep: 11,516 three-path pixels
// from the determinant atlas. --quick: first sweep frame. --json: machine
// readable report. --tol=1e-7 or --tol=1e-6 for precision sweeps.
// Default absolute tolerance is 1e-8. --details includes every attempt, without writing files.
// The host never adjusts a WL iterate. References are consulted only after
// the complete, predetermined set of starts for a pixel has finished.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {compile} from '../../src/compile.mjs';
import {instantiate} from '../../wl.mjs';
import {ports} from '../../runtime/ports.js';
import {validate} from '../../verify/index.mjs';
import {forward,target} from '../triptych-reference.mjs';
import {probe} from '../continuation/critical.mjs';
import {reference} from '../fold-flux-reference.mjs';
import {cobalt} from '../projection/cert/optics.mjs';
import {disk} from '../projection/cert/disks.mjs';
import {collect,seconds,ticks,W} from '../branches/fold-lines.mjs';
import {rgb} from '../branches/precision.mjs';

const {abs,hypot,max,min,fround:f}=Math;
const options=process.argv.slice(2),has=k=>options.includes('--'+k);
assert.ok(options.every(x=>['--quick','--sweep','--json','--details'].includes(x)||/^--tol=1e-[678]$/.test(x)));
const tolerances=options.filter(x=>x.startsWith('--tol='));
assert.ok(tolerances.length<=1);
assert.ok(!(has('quick')&&has('sweep')));
const file=fileURLToPath(new URL('./refract.wl',import.meta.url));
const c=compile(file,{portable:true,verify:validate});
assert.deepEqual(c.diags.json(),[]);
assert.ok(c.proof.ok);
const p=instantiate(c);p.init();
const api=ports(p).api;
const digest=x=>createHash('sha256').update(x).digest('hex');
const stream=createHash('sha256');
const eps=f(Number(tolerances[0]?.slice(6)??1e-8));
const plan=c.report.equations.find(e=>e.name==='refract');
assert.ok(plan?.dimension===2&&plan.strategy==='newton'&&plan.updates>0);
const status=['solved',null,'singular','invalid','limit','stalled'];
const norm=([x,y])=>max(abs(x),abs(y));
// Recompute only the norm for auditing. No corrected point is produced.
// Products remain in range on successful paths of this bounded fixture.
function correction(r){
  const [a,b]=r.columnX,[c,d]=r.columnY,[x,y]=r.errorVector;
  const n=(a,b,c,d)=>f(f(a*b)-f(c*d));
  return norm([f(n(x,d,y,c)/r.determinant),f(n(y,a,x,b)/r.determinant)]);
}
function reciprocalCondition(r){
  const [a,b]=r.columnX.map(abs),[c,d]=r.columnY.map(abs);
  return abs(r.determinant)/(max(a+c,b+d)*max(d+c,b+a));
}
const grid=[0,-1,1,-.5,.5],starts=[];
for(const n of [1,3,5])for(let i=0;i<n;i++)for(let j=0;j<n;j++)
  if(n===1||max(i,j)>=n-2)starts.push([grid[i],grid[j]]);
assert.equal(starts.length,25);

function* samples(){
  if(has('sweep')||has('quick')){
    for(const t of has('quick')?[ticks[0]]:ticks)
      for(const {x,y} of collect(t).pixels)yield {w:W,t,x,y,kind:'atlas',expected:3};
  }else{
    const read=name=>JSON.parse(readFileSync(new URL('../../evidence/'+name+'.json',import.meta.url)));
    const rows=read('continuation/forward').rows,hidden=read('projection/certificate').points;
    for(const {w,t,x,y,kind,expected} of rows)yield {w,t,x,y,kind,expected};
    for(const {w,t,x,y,expected} of hidden)yield {w,t,x,y,kind:'hidden',expected};
  }
}

// Binary64 input preparation, one final rounding on the ports. This is
// a favourable local-coordinate experiment, not a GPU hit-point replay.
function execute(x,y,w,t){
  const s=seconds(t),angle=.033*Math.sin(.52*s),a=Math.cos(angle),b=Math.sin(angle);
  const screen=target(x,y,w),origin=[screen[0]+3*a,screen[1]+3*b];
  const inputs={flatBase:[origin[0]-3.6,origin[1]-.6],incident:[-.6*a,-.6*b],elapsed:s,epsilon:eps};
  api.write(inputs);
  const outputs=starts.map(slopeFraction=>{
    api.write({slopeFraction});p.tick();
    const r=api.read();
    assert.ok(status[r.code]&&Number.isInteger(r.steps)&&r.steps>=0&&r.steps<=plan.updates);
    if(r.code===4)assert.equal(r.steps,plan.updates);
    if(!r.code){
      assert.ok(Object.values(r).flat().every(Number.isFinite));
      assert.deepEqual(r.errorVector,r.valueAtPoint);
      const [a,b]=r.columnX,[c,d]=r.columnY;
      assert.ok(abs(r.determinant-(a*d-b*c))<=3e-7*max(1,abs(a*d)+abs(b*c)));
      assert.ok(norm(r.errorVector)<=eps&&correction(r)<=eps);
      assert.ok(reciprocalCondition(r)>0);
    }
    return r;
  });
  assert.ok(outputs[0].initialPoint.every(v=>v===0));
  stream.update(JSON.stringify([x,y,w,t,inputs,outputs]));
  return {screen,s,origin,inputs,outputs};
}

const models=new Map();
// Follow projection/cert/archive's reference selection for the full atlas.
// Its interior isolator validates a representative *within each oracle
// box*. The second interval model also handles rays beyond that crop.
function examine({x,y,w,t,kind,expected},run){
  const {screen:[px,py],s,origin}=run;
  const interior=kind==='atlas'?reference(x,y,w,s):null;
  const ref=interior?.complete?interior:probe(x,y,w,t);
  if(ref===interior)for(const a of ref.roots)a.determinant=a.jacobianRange;
  assert.equal(ref.seconds,s);
  assert.equal(ref.roots.length,expected);
  if(!models.has(t))models.set(t,cobalt(s));
  const model=models.get(t);
  const evidence=run.outputs.map((r,i)=>{
    const row={i,code:r.code,steps:r.steps,native:norm(r.errorVector)};
    if(r.code)return row;
    const [u,v]=origin.map((x,j)=>x+r.resultPoint[j]);
    const exact=forward(u,v,s);
    const physical=hypot(exact.receiver[0]-px,exact.receiver[1]-py);
    const derivative=max(...[...exact.dx,...exact.dy].map((v,j)=>abs(v-[...r.columnX,...r.columnY][j])));
    Object.assign(row,{physical,derivative,correction:correction(r),rcond:reciprocalCondition(r)});
    // Verify a nearby root with the *physical* map, not the WL residual.
    // A label requires a unique interval intersection and the same sign.
    const box=disk(model,px,py,{u,v,jacobian:r.determinant});
    if(!box)return row;
    const labels=ref.roots.map((_,j)=>j).filter(j=>ref.roots[j].box.every(
      ([a,b],k)=>a<=box[2*k+1]&&b>=box[2*k]));
    if(labels.length!==1)return row;
    const j=labels[0],root=ref.roots[j],J=(root.determinant[0]+root.determinant[1])/2;
    if(J*r.determinant<=0)return row;
    const position=hypot(root.exit[0]-u,root.exit[1]-v),detError=abs(r.determinant/J-1);
    // Shading is an independent diagnostic on the unaltered point and
    // generated determinant. No CPU-corrected path enters the score.
    return {...row,j,position,detError,color:rgb([{...exact,jacobian:r.determinant}],[px,py])};
  });
  return {ref,evidence};
}

const groups={},details=[];
function score(name,n,id,ref,all){
  const g=groups[name]??={pixels:0,expected:0,attempts:0,status:{solved:0,singular:0,invalid:0,limit:0,stalled:0},certifiedAttempts:0,
    branches:0,negative:0,expectedNegative:0,complete:0,withinOnePercent:0,
    maxIterations:0,totalIterations:0,maxReported:0,maxCorrection:0,minRcond:null,maxPhysical:0,maxDerivative:0,
    maxDistance:0,maxDetError:0,worstComplete:null,firstIncomplete:null};
  const unique=new Map();
  g.pixels++;g.expected+=ref.roots.length;g.attempts+=n;
  g.expectedNegative+=ref.roots.filter(r=>r.determinant[0]<0).length;
  for(const r of all.slice(0,n)){
    g.status[status[r.code]]++;
    g.maxIterations=max(g.maxIterations,r.steps);g.totalIterations+=r.steps;
    if(r.code)continue;
    g.maxReported=max(g.maxReported,r.native);g.maxPhysical=max(g.maxPhysical,r.physical);
    g.maxCorrection=max(g.maxCorrection,r.correction);g.minRcond=min(g.minRcond??1,r.rcond);
    g.maxDerivative=max(g.maxDerivative,r.derivative);
    if(r.j==null)continue;
    g.certifiedAttempts++;
    // First certified attempt per reference branch, never the one with
    // minimum oracle error. This measures coverage, not a native deduper.
    if(!unique.has(r.j))unique.set(r.j,r);
  }
  g.branches+=unique.size;
  for(const [j,r] of unique){
    g.negative+=+(ref.roots[j].determinant[0]<0);
    g.maxDistance=max(g.maxDistance,r.position);g.maxDetError=max(g.maxDetError,r.detError);
  }
  if(unique.size!==ref.roots.length){
    g.firstIncomplete??={id,found:[...unique.keys()],expected:ref.roots.length};
    return;
  }
  g.complete++;
  const error=max(...ref.rgb.map((v,k)=>abs([...unique.values()].reduce((sum,r)=>sum+r.color[k],0)/v-1)));
  assert.ok(Number.isFinite(error));
  g.withinOnePercent+=+(error<=.01);
  if(!g.worstComplete||error>g.worstComplete.error)g.worstComplete={id,error};
}

let count=0;
const difficult=[];
for(const sample of samples()){
  const {x,y,w,t,kind}=sample,id=[w,t,x,y].join('/');
  const run=execute(x,y,w,t);
  const {ref,evidence}=examine(sample,run);
  for(const n of [1,9,25])score('all/'+n,n,id,ref,evidence);
  score(kind+'/25',25,id,ref,evidence);
  if(kind==='critical'||kind==='hidden'){
    const branches=ref.roots.map((r,j)=>{
      const k=evidence.find(a=>a.j===j);
      return {det:(r.determinant[0]+r.determinant[1])/2,first:k?.i??null,
        physical:k?.physical,reported:k?.native,detError:k?.detError};
    });
    difficult.push({id,branches});
  }
  if(has('details'))details.push({id,...run,evidence});
  count++;
}
assert.equal(count,has('sweep')?11516:has('quick')?364:164);
const g=groups['all/25'];
assert.ok(g.complete>0&&g.negative>0&&g.withinOnePercent>0);
assert.ok(g.branches>=groups['all/9'].branches&&groups['all/9'].branches>=groups['all/1'].branches);
const report={count,eps,plan,starts,source:digest(readFileSync(file)),law:digest(readFileSync(new URL('./law.wl',import.meta.url))),wasm:digest(c.wasm),
  native:stream.digest('hex'),groups,difficult,...(has('details')?{details}:{})};
if(has('json')||has('details'))console.log(JSON.stringify(report));
else{
  console.log('Wasm CPU, local f32 inputs; no host root refinement. Error values are fractions.');
  console.table(Object.fromEntries(Object.entries(groups).map(([name,g])=>{
    const {pixels,branches,expected,negative,expectedNegative,complete,withinOnePercent,maxReported,maxPhysical}=g;
    return [name,{pixels,branches,expected,negative,expectedNegative,complete,withinOnePercent,maxReported,maxPhysical}];
  })));
  console.log(JSON.stringify({native:report.native,all:g,difficult}));
}
