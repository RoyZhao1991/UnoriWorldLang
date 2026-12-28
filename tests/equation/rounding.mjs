// Offline only. node tests/equation/rounding.mjs --audit [rounding.json] [refine.json]
// --measure NEW.json [refine.json] records a fresh CPU diagnosis of saved GPU words.
// The independent interval audit runs first. No corrected point enters its counts.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync,writeFileSync} from 'node:fs';
import {parse} from '../../src/parser.mjs';
import {Diags} from '../../src/diag.mjs';
import {instantiate} from '../../wl.mjs';
import {ports} from '../../runtime/ports.js';
import {ROOT,VIEW} from '../util.mjs';
import {digest} from '../scatter-beam.mjs';
import {forward} from '../triptych-reference.mjs';
import {rgb} from '../branches/precision.mjs';
import {certify} from '../projection/cert/disks.mjs';
import {runSearch} from './search.mjs';
import {withRefinement} from './edition.mjs';

const {abs,max,hypot,fround,sin,cos,sqrt}=Math;
const directory=join(ROOT,'evidence/equation');
const [mode='--audit',file=join(directory,'rounding.json'),archive=join(directory,'refine.json')]=process.argv.slice(2);
assert.ok(['--audit','--measure'].includes(mode));
const source=readFileSync(join(ROOT,'tests/equation/law.wl'),'utf8');
const diags=new Diags();
const [law]=parse(source,diags.addFile('law.wl',source),diags);
assert.deepEqual(diags.json(),[]);
assert.equal(law.name,'refract');

// Evaluate the original WL expressions with binary64 intermediates. The
// diagnostic interpreter only accepts the straight-line subset in law.wl.
function evaluate(args,roundLiterals){
  const env=new Map(law.params.map(({name},i)=>[name,args[i]]));
  function expr(e){
    if(e.k==='float')return roundLiterals?fround(e.v):e.v;
    if(e.k==='name'&&env.has(e.name))return env.get(e.name);
    if(e.k==='member'&&(e.name==='x'||e.name==='y'))return expr(e.a)[e.name==='x'?0:1];
    if(e.k==='un'&&e.op==='-')return -expr(e.a);
    if(e.k==='bin'){
      const x=expr(e.a),y=expr(e.b);
      if(e.op==='+')return x+y;
      if(e.op==='-')return x-y;
      if(e.op==='*')return x*y;
      if(e.op==='/')return x/y;
    }
    if(e.k==='call'&&e.f.k==='name'){
      const a=e.args.map(expr);
      if(e.f.name==='vec2')return a;
      if(e.f.name==='sin')return sin(a[0]);
      if(e.f.name==='cos')return cos(a[0]);
      if(e.f.name==='sqrt')return sqrt(a[0]);
    }
    throw Error('unsupported rounding probe expression '+e.k);
  }
  for(const s of law.body.body){
    if(s.k==='return')return expr(s.e);
    assert.ok(s.k==='let'&&!s.mut);
    env.set(s.name,expr(s.e));
  }
  throw Error('missing return in rounding probe');
}

// Isolate the effects of quantizing each input group, then recompute the
// nearby root. The phase is the actual accumulated tick time in all cases.
function inverse({origin,parameters,f},mask){
  const a=.033*sin(.52*f.s);
  const base=mask&1?parameters.slice(0,2):[origin[0]-3.6,origin[1]-.6];
  const light=mask&2?parameters.slice(2):[-.6*cos(a),-.6*sin(a)];
  const field=(s,t)=>evaluate([[s,t],base,light,f.s],mask&4);
  function jet(s,t){
    const [x,y]=field(s,t),h=1e-6;
    const derivative=(i,j)=>{
      const u=field(s+i*h,t+j*h),v=field(s-i*h,t-j*h);
      return u.map((a,k)=>(a-v[k])/(2*h));
    };
    const [a,b]=derivative(1,0),[c,d]=derivative(0,1);
    const jacobian=a*d-b*c;
    return {residual:max(abs(x),abs(y)),jacobian,ds:(d*x-c*y)/jacobian,dt:(a*y-b*x)/jacobian};
  }
  return ({s,t})=>{
    for(let i=0;i<8;i++){
      const {ds,dt}=jet(s,t);
      s-=ds;t-=dt;
    }
    const {residual,jacobian}=jet(s,t);
    assert.ok(residual<1e-14);
    return {s,t,jacobian};
  };
}
const distance=(a,b)=>hypot(a.s-b.s,a.t-b.t);
const levels=['unrounded','base','light','baseLight','literals','baseLiterals','lightLiterals','baseLightLiterals'];
function diagnose({backend,row,x,idsBySlot,error}){
  const {origin,q,f,roots,color}=row;
  const result={backend,t:q.t,x:q.x,y:q.y,certifiedBranchBySlot:idsBySlot};
  // Four outputs can include repeats. Their physical sum is ambiguous.
  if(idsBySlot.length!==3||x[11])return result;
  const raw=idsBySlot.map((_,j)=>({s:x[j*4],t:x[j*4+1],jacobian:x[j*4+2]}));
  const ref=roots.map(({exit,jacobian})=>({s:exit[0]-origin[0],t:exit[1]-origin[1],jacobian}));
  const global=({s,t,jacobian})=>({u:s+origin[0],v:t+origin[1],jacobian});
  function rgbError(points){
    const paths=points.map(global).map(({u,v,jacobian})=>({...forward(u,v,f.s),jacobian}));
    return max(...rgb(paths,q.p).map((x,i)=>abs(x/color[i]-1)));
  }
  result.observedRgbError=rgbError(raw);
  if(error!==undefined)assert.equal(result.observedRgbError,error);
  result.binary64={};
  let rounded;
  for(const [mask,label] of levels.entries()){
    const points=ref.map(inverse(row,mask));
    assert.ok(points.every((v,i)=>v.jacobian*ref[i].jacobian>0));
    const maxOffset=max(...points.map((v,i)=>distance(v,ref[i])));
    if(mask===0)assert.ok(maxOffset<1e-9);
    result.binary64[label]={rgbError:rgbError(points),maxOffset,
      certified:certify(f.model,...q.p,points.map(global),3)};
    if(mask===7)rounded=points;
  }
  // This local correspondence is a diagnostic only. In particular, a
  // null slot in certifiedBranchBySlot must remain null after this step.
  const solve=inverse(row,7);
  result.localComparison=raw.map((p,i)=>{
    const corrected=solve(p);
    const ids=rounded.flatMap((v,k)=>distance(v,corrected)<1e-10&&p.jacobian*v.jacobian>0?[k]:[]);
    assert.equal(ids.length,1);
    const [k]=ids;
    if(idsBySlot[i]!==null)assert.equal(k,idsBySlot[i]);
    return {near:k,observedOffset:distance(p,ref[k]),roundedOffset:distance(rounded[k],ref[k]),
      relativeDetError:abs(p.jacobian/ref[k].jacobian-1)};
  });
  return result;
}

// Counterexample to the experimental common-witness merge. With r=2^15 x,
// F=(2^-27 r(r²-1)(r²-4), y) has five simple zeros. Feeding three exact
// positive-orientation roots in the order -2,+2,0 hides the two intervening
// negative roots. The middle point then matches BOTH outer roots. Exercise
// the patched admission function directly, independently of seed order.
async function counterexample(){
  const code=`
use solve from "std/solve"
output sizes:vec3=vec3(0.0)
output slopes:vec3=vec3(0.0)
output status:vec4=vec4(0.0)
@equation fn field(q:vec2)->vec2{
  let r=32768.0*q.x
  return vec2(7.450580596923828125e-9*r*(r*r-1.0)*(r*r-4.0),q.y)
}
fn witness(k:f32,tol:f32)->solve.Root2{
  let point=vec2(k/32768.0,0.0)
  return solve.step2(point,field_eval(point),tol,0)
}
on tick(_dt){
  let h=vec2(1.0)
  let tol=5.9604644775390625e-8
  let left=witness(-2.0,tol)
  let right=witness(2.0,tol)
  let middle=witness(0.0,tol)
  let a=solve.admit(solve.beginSearch(-h,h,tol,3),left,-h,h,tol)
  let b=solve.admit(a,right,-h,h,tol)
  let c=solve.admit(b,middle,-h,h,tol)
  sizes=vec3(f32(a.count),f32(b.count),f32(c.count))
  slopes=vec3(left.det,right.det,middle.det)
  status=vec4(f32(left.status),f32(right.status),f32(middle.status),f32(c.status))
}`+VIEW;
  return withRefinement(async root=>{
    const {compile,defaultRead}=await import(join(root,'src/compile.mjs'));
    const entry=join(root,'counterexample.wl');
    const c=compile(entry,{portable:true,readFile:p=>p===entry?code:defaultRead(p)});
    assert.deepEqual(c.diags.json(),[]);
    const p=instantiate(c);p.init();p.tick();
    const observed=ports(p).api.read();
    assert.deepEqual(observed,{sizes:[1,2,1],slopes:[6/1024,6/1024,1/1024],status:[0,0,0,6]});
    return {warning:'Three distinct same-orientation roots can collapse to one. PARTIAL does not certify uniqueness.',
      x:[-2,2,0].map(r=>r/32768),unseenX:[-1/32768,1/32768],tolerance:2**-24,...observed};
  });
}

const issues=[];
const reports=await runSearch('--audit',archive,'--refine',issue=>{
  if(issue.n===25)issues.push(issue);
});
const cases=issues.map(diagnose);
for(const backend of ['cpu','gpu']){
  const r=reports[backend].find(x=>x.trials===25);
  assert.equal(cases.filter(c=>c.backend===backend).length,r.queries-r.within1);
}
const report={archive:digest(readFileSync(archive)),law:digest(source),trials:25,
  scope:'All cases outside the complete-set and 1% RGB gate. RGB on uncertified triplets is diagnostic only.',
  counterexample:await counterexample(),cases};
if(mode==='--measure')writeFileSync(file,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
else assert.deepEqual(report,JSON.parse(readFileSync(file)));
console.log(JSON.stringify({counterexample:report.counterexample,cases:cases.length,
  unverified:cases.filter(x=>x.certifiedBranchBySlot.includes(null))}));
