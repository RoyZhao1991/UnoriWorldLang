// Native inverse compute operator. Only the map and its domain are
// static for literals. Host state can supply any varying parameters.
import {modelFromEquation} from './equation-model.mjs';
import {patchMap,planMap} from './equation-patches.mjs';
import {mapCapacity} from './equation-atlas.mjs';

const number=e=>e?.k==='un'&&e.op==='-'?-number(e.a):
  e?.k==='float'||e?.k==='int'?e.v:NaN;
const tuple=e=>e?.k==='array'?e.items.map(number):[];
const finite=n=>Number.isFinite(Math.fround(n));
export function checkInverse(d,main,storage,err,stateType){
  const [f,source,limits,partition,...args]=d.inverse;
  const fail=(e,msg)=>{err('E0463',e?.sp??d.sp,msg);return null;};
  const mod=f?.k==='member'&&f.a.k==='name'?main.syms.get(f.a.name):null;
  const fn=f?.k==='name'?main.syms.get(f.name):mod?.k==='module'?mod.target?.syms.get(f.name):null;
  if(!fn?.decl?.equation||fn.decl.equation.n!==2||(mod&&!fn.pub))
    return fail(f,'inverse needs a visible two-dimensional @equation');
  const src=source?.k==='name'&&storage.find(b=>b.name===source.name);
  if(!src||!['vec2','vec4'].includes(src.type))return fail(source,'inverse targets need vec2 or split vec4 storage');
  const dst=storage.find(b=>b.name===d.target);
  const capacity=dst?.count/src.count-1;
  if(!dst||dst===src||dst.type!=='vec4'||!Number.isInteger(capacity)||capacity<1||capacity>16)
    return fail(d,'inverse needs separate vec4 storage with one header and 1..16 candidates per target');
  const domain=tuple(limits);
  if(domain.length!==4||!domain.every(finite)||domain[0]>=domain[1]||domain[2]>=domain[3])
    return fail(limits,'inverse needs [xmin,xmax,ymin,ymax] with increasing finite literal bounds');
  if(Math.fround(domain[0])===Math.fround(domain[1])||Math.fround(domain[2])===Math.fround(domain[3]))
    return fail(limits,'inverse domain collapses in f32 result storage');
  const grid=partition?tuple(partition):[16,16];
  if(grid.length!==2||!grid.every(n=>Number.isInteger(n)&&n>=1&&n<=1024)||grid[0]*grid[1]>65536)
    return fail(partition,'inverse grid needs [nx,ny] with 1..1024 per axis and at most 65536 cells');
  const params=fn.params.slice(1);
  if(params.some(p=>p.ty.name==='bool'))return fail(f,'bounded inverse maps require floating-point parameters');
  if(params.length!==args.length)return fail(f,'inverse expects '+params.length+' fixed parameters after the grid');
  const parameters=[];
  for(const [i,p] of params.entries()){
    const a=args[i],symbol=a?.k==='name'?main.syms.get(a.name):null;
    if(symbol?.k==='uniform'){
      if(d.rate!=='frame')return fail(a,'inverse uniform parameters require frame scheduling');
      if(symbol.ty!==p.ty)return fail(a,'inverse needs '+p.ty.name+' uniform for parameter '+(i+1));
      parameters.push({state:symbol.name,words:p.ty.words});
      continue;
    }
    if(symbol?.k==='state'){
      if(stateType(symbol)!==p.ty)return fail(a,'inverse needs '+p.ty.name+' state for parameter '+(i+1));
      parameters.push({state:symbol.name,words:p.ty.words});
      continue;
    }
    const v=p.ty.words===1?[number(a)]:tuple(a);
    if(v.length!==p.ty.words||!v.every(finite))
      return fail(a,'expected a constant '+p.ty.name+' parameter, matching state or frame uniform (use brackets for vector components)');
    parameters.push(v.length===1?v[0]:v);
  }
  return {fn,domain,grid,parameters,capacity,src};
}

// Share a table across all consumers of the same map, even at different rates.
export function inverseJob(k,pool,bad){
  const {tables}=pool;
  const {fn,domain,grid,parameters,capacity,src}=k.inverse;
  const [nx,ny]=grid;
  try{
    const initial=parameters.map(v=>v.state?(v.words===1?0:Array(v.words).fill(0)):v);
    const model=modelFromEquation(fn,initial),{execution}=model;
    const inputs=[];
    const args=parameters.map((p,i)=>{
      const used=execution.dependencies[i];
      if(!used.some(Boolean))return null;
      if(!p.state)return Array.isArray(p)?p.map((x,j)=>used[j]?x:null):p;
      const indices=execution.parametersAt[i].map((slot,j)=>used[j]?slot:null);
      inputs.push({state:p.state,indices});
      return p;
    });
    const key=JSON.stringify([fn.mod.id,fn.name,args,domain,grid]);
    let table=tables.get(key);
    if(!table){
      const config={nx,ny,bins:Math.min(256,Math.ceil(Math.sqrt(nx*ny)*2))};
      const name='$inverse'+tables.size;
      if(inputs.length){
        const length=mapCapacity(nx,ny,config.bins);
        if(length*16>pool.remaining)throw RangeError('dynamic inverse tables exceed the GPU storage budget');
        const live={domain,config,length,inputs,values:execution.values};
        pool.remaining-=length*16;
        table={name,live,source:execution.source,plan:planMap(domain,config,length)};
      }else{
        const {atlas,plan}=patchMap(model,domain,{...config,budget:pool.remaining});
        pool.remaining-=atlas.byteLength;
        table={name,atlas,plan};
      }
      tables.set(key,table);
    }
    const {groups,code}=table.plan(src.count,capacity,src.width).jobs[0];
    return {name:k.name,target:k.target,rate:k.rate,groups,reads:[table.name,src.name],code,
      inverse:{equation:fn.mod.name+'.'+fn.name,domain,grid,parameters,capacity,table:table.name}};
  }catch(e){
    if(!(e instanceof RangeError||e instanceof TypeError))throw e;
    bad(k.sp,'cannot bound inverse map: '+e.message,'check the domain, parameters and supported equation operations');
    return {name:k.name,target:k.target,rate:k.rate,reads:[src.name]};
  }
}
