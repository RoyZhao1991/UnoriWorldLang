// Command-line batch adapter for bounded inversion of a checked .wl equation.
// Never replace, append, merge or Newton-correct a GPU candidate on the CPU.
import {equationModel} from './equation-model.mjs';
import {compileMap} from './equation-isolation.mjs';
import {mul,sub} from './equation-bounds.mjs';
import {packTargets,patchMap} from './equation-patches.mjs';
import {dispatchMap} from './equation-gpu.mjs';

const limits={residual:1e-6,relativeDeterminant:.01};
const finite=x=>Number.isFinite(x)&&Number.isFinite(Math.fround(x));
const tuple=(a,n)=>Array.isArray(a)&&a.length===n&&a.every(finite);
function options(args){
  const fields=new Map();
  for(let i=0;i<args.length;i++){
    const key=args[i];
    if(fields.has(key))throw Error('Duplicate invert option '+key);
    if(key==='--verify'){fields.set(key,true);continue;}
    if(!['--equation','--domain','--parameters','--grid','--targets','--capacity'].includes(key))
      throw Error('Unknown invert option '+key);
    const raw=args[++i];
    if(!raw||raw.startsWith('--'))throw Error(key+' requires a value');
    try{fields.set(key,key==='--equation'?raw:JSON.parse(raw));}
    catch{throw Error('Invalid JSON for '+key);}
  }
  const {equation,domain,parameters=[],targets,grid=[16,16],capacity=8,verify=false}=
    Object.fromEntries([...fields].map(([k,v])=>[k.slice(2),v]));
  if(!equation)throw Error('Missing --equation');
  if(!tuple(domain,4)||domain[0]>=domain[1]||domain[2]>=domain[3])
    throw RangeError('Expected --domain [xmin,xmax,ymin,ymax] with increasing finite bounds');
  if(!Array.isArray(parameters)||!parameters.every(v=>finite(v)||Array.isArray(v)&&v.length>=2&&v.length<=4&&v.every(finite)))
    throw RangeError('Expected --parameters array of finite scalars or vectors');
  if(!tuple(grid,2)||!grid.every(n=>Number.isInteger(n)&&n>=1&&n<=1024)||grid[0]*grid[1]>65536)
    throw RangeError('Expected --grid [nx,ny] with 1..1024 per axis and at most 65536 tiles');
  if(!Number.isInteger(capacity)||capacity<1||capacity>16)
    throw RangeError('Expected --capacity 1..16');
  // This CLI returns all rows as one JSON document. Bound the result
  // before allocating storage, building charts or requesting a GPU.
  if(!Array.isArray(targets)||!targets.length||targets.length>65536||!targets.every(p=>tuple(p,2)))
    throw RangeError('Expected --targets array of 1..65536 finite coordinate pairs');
  return {equation,domain,parameters,targets,grid,capacity,verify};
}

function check(model,map,{target,roots,overflow}){
  const seeds=roots.map(r=>[r.u,r.v]);
  const {state,uncertain,roots:boxes,missing,cost}=map.query(target,seeds);
  const reasons=new Set(uncertain);
  if(overflow)reasons.add('overflow');
  if(missing.length)reasons.add('missing');
  if(cost.rejected)reasons.add('unconfirmed');
  if(cost.duplicates)reasons.add('duplicate');
  if(boxes.length!==roots.length)reasons.add('count');
  // The isolator visits proposals first, in order. Their boxes correspond
  // one-to-one only if every proposal passed and coverage is complete.
  const paired=state==='complete'&&!cost.rejected&&!cost.duplicates&&boxes.length===roots.length;
  let residual=0,relativeDeterminant=0;
  for(const [i,{u,v,jacobian}] of roots.entries()){
    const [x,y,a,b,c,d]=model.eval(u,v),det=a*d-b*c;
    residual=Math.max(residual,Math.abs(x-target[0]),Math.abs(y-target[1]));
    if(!(det*jacobian>0))reasons.add('orientation');
    relativeDeterminant=Math.max(relativeDeterminant,Math.abs(jacobian/det-1));
    if(!paired)continue;
    const {box,orientation}=boxes[i];
    if(orientation*jacobian<=0)reasons.add('orientation');
    // Bound the true determinant over the entire enclosure, not just at
    // the reported point. Near singularities residual alone is misleading.
    const {J:[A,B,C,D]}=model.image(box);
    const [lo,hi]=sub(mul(A,D),mul(B,C));
    if(lo*orientation<=0||hi*orientation<=0)reasons.add('singular');
    relativeDeterminant=Math.max(relativeDeterminant,Math.abs(jacobian/lo-1),Math.abs(jacobian/hi-1));
  }
  if(!(residual<=limits.residual))reasons.add('residual');
  if(!(relativeDeterminant<=limits.relativeDeterminant))reasons.add('determinant');
  return {ok:paired&&!reasons.size,reasons:[...reasons],isolated:boxes.length,missing:missing.length,
    rejected:cost.rejected,duplicates:cost.duplicates,residual,relativeDeterminant};
}

export function prepareInversion(file,args){
  const {equation,domain,parameters,targets,grid,capacity,verify}=options(args);
  const model=equationModel(file,equation,parameters),[nx,ny]=grid;
  const patches=patchMap(model,domain,{nx,ny});
  const plan=patches.plan(targets.length,capacity);
  function decode(words){
    if(!(words instanceof Float32Array)||words.length!==targets.length*4*(capacity+1))
      throw RangeError('Invalid GPU response size');
    let map,error;
    if(verify){
      try{map=compileMap({...model,domain},{nx,ny,bins:32});}
      catch(e){if(!(e instanceof RangeError))throw e;error=e.message;}
    }
    let overflow=0,failed=false;
    const results=targets.map((target,i)=>{
      const row={target,...patches.read(words,i,capacity)};
      if(![row.overflow,row.attempts,row.critical].every(n=>Number.isSafeInteger(n)&&n>=0))
        throw RangeError('Invalid GPU result metadata');
      overflow+=row.overflow;
      if(row.roots.some(r=>![r.u,r.v,r.jacobian].every(Number.isFinite)))row.error='nonfinite';
      if(verify){
        try{
          row.verification=error||row.error?{ok:false,reasons:[error||row.error]}:check(model,map,row);
        }catch(e){
          if(!(e instanceof RangeError))throw e;
          row.verification={ok:false,reasons:[e.message]};
        }
      }
      if(row.error||row.overflow||row.verification?.ok===false)failed=true;
      return row;
    });
    const status=failed?'unresolved':verify?'verified':'candidates';
    return {status,equation,domain,parameters,grid,capacity,charts:patches.stats,overflow,
      verification:verify?{model:'binary64',limits}:null,results};
  }
  return {plan,atlas:patches.atlas,targets:packTargets(targets.flat()),decode};
}

export async function invert(file,args){
  const {plan,atlas,targets,decode}=prepareInversion(file,args);
  const {info,words}=await dispatchMap(plan,atlas,targets);
  return {backend:'webgpu',device:info,...decode(words)};
}
