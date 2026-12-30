// Diagnostic-only copy of the unoptimized scalar IR. Only already computed
// locals are copied. A failing call cannot publish a result from an older step.
import {resolveFocus} from './equation-trace.mjs';
import {networkNotation} from './network.mjs';
import {ports} from '../runtime/ports.js';
import {encode} from './wasm.mjs';

function binding(program,selector){
  if(!program.report.networks?.length)throw Error('No network declarations in this program');
  const {net,entry,full}=resolveFocus(program.report.networks,selector);
  const all=(net.spatial?.candidates??[]).filter(c=>entry.roots.includes(c.name));
  if(all.length!==1||entry.roots.length!==1||entry.unresolved?.length)throw Error('Choose a single spatial pair or probe in '+full);
  const pair=all[0];
  const matching=program.ir.funcs.filter(f=>f.src?.decl?.network?.spatial===net.spatial);
  if(matching.length!==1)throw Error('No unique executed kernel for '+full+' in unoptimized IR');
  const f=matching[0],body=f.src.body.body;
  const index=body.findIndex(s=>{
    const c=s.e?.relation;
    return s.k==='let'&&c&&c.network===net.name&&c.a===pair.a&&c.b===pair.b;
  });
  if(index<0)throw Error('Spatial relationship absent from this solve plan');
  const auto=body[index];
  const altered=pair.priority.some(p=>p==='rule'||p==='override');
  const final=altered?body[index+1]:auto;
  if(altered&&(final?.k!=='let'||final.e.args?.[0]?.ref!==auto.v||
      final.e.call?.fn!==auto.e.call.fn.mod.syms.get('resolve')))
    throw Error('Cannot identify the policy result of '+full);
  const fields=f.src.ret.fields;
  if(fields[0].name!=='status'||fields[0].ty.name!=='i32'||
     fields[1].name!=='residual'||fields[1].ty.name!=='f32')
    throw Error('Unsupported network result');
  const relation=net.relations.find(r=>r.name===pair.name);
  if(!relation)throw Error('Spatial equation unavailable for '+full);
  const metadata={
    network:full,selector,canonical:[pair.a,pair.b],reported:[pair.from,pair.to],
    formula:networkNotation(net).relation(relation),policy:pair.priority,
    law:auto.e.call.fn.mod.name+'.'+auto.e.call.fn.name
  };
  metadata.definition=program.diags.pos(auto.e.call.fn.decl.nsp);
  if(pair.priority.includes('rule'))metadata.rule=program.diags.pos(final.e.args[1].sp);
  if(pair.priority.includes('override'))metadata.override=program.diags.pos(final.e.args[2].sp);
  return {net,f,auto,final,metadata};
}

function lanes(target,symbol){
  const ids=symbol.v.ids,types=ids.map(i=>target.locals[i]);
  if(!ids.length||!types.every(t=>t==='i32'||t==='f32'))throw Error('Unsupported observation type');
  const idsSet=new Set(ids),writes=[];
  target.body.forEach((s,i)=>{if(s.o==='set'&&idsSet.has(s.id))writes.push(i);});
  if(writes.length!==ids.length||writes.some((pc,i)=>target.body[pc].id!==ids[i]))
    throw Error('Expected unoptimized scalar local assignments');
  let n=0;
  const fields=[];
  function flatten(ty,path){
    if(ty.fields){for(const f of ty.fields)flatten(f.ty,[...path,f.name]);return;}
    fields.push({name:path.join('.'),start:n,words:ty.words});
    n+=ty.words;
  }
  flatten(symbol.v.ty,[]);
  if(n!==ids.length||!fields.length)throw Error('Observation layout mismatch');
  return {ids,types,at:writes.at(-1),fields};
}

const I=v=>({o:'c',t:'i32',v});
const L=(id,t='i32')=>({o:'l',id,t});
const bin=(op,a,b)=>({o:'b',op:'i32.'+op,a,b,t:'i32'});
const load=off=>({o:'ld',t:'i32',a:I(0),off});
const put=(off,e,a=I(0))=>({o:'st',t:e.t,a,off,e});
const set=(id,e)=>({o:'set',id,e});
const slot=f=>f.locals.push('i32')-1;
const when=(c,th)=>({o:'if',c,th,el:[]});

function watched(program,definition,capacity,base){
  const {f,net,auto,final,metadata}=definition;
  const first=lanes(f,auto),last=final===auto?null:lanes(f,final);
  // A row is phase, caller, status, residual, then the automatic and
  // optional resolved fields. The phase controls which words are valid.
  const count=base,tag=base+4,rows=base+8;
  const width=16+4*(first.ids.length+(last?.ids.length??0));
  const memBytes=rows+capacity*width;
  if(!Number.isSafeInteger(memBytes)||memBytes>=0x80000000)throw Error('Observation buffer too large');
  const programFns=program.ir.funcs,clones=new Map();
  for(const g of programFns)clones.set(g,{...g,locals:g.locals.slice()});
  const owners=new Set([f]),wrappers=new Set();
  if(net.retained){
    const declarations=[net.name,net.retained.from].map(k=>f.src.mod.syms.get(k));
    for(const g of programFns)if(g.src&&declarations.includes(g.src)){
      owners.add(g);
      wrappers.add(g);
    }
    if(!wrappers.size)throw Error('Missing retained-network wrapper');
  }
  const calls=metadata.calls=[];
  function caller(g,t){
    // IR traversal order is not necessarily lexical order. Do not guess
    // which source span was reached when one function calls a target twice.
    const matches=g.src?.calls?.filter(c=>c.fn===t.src&&!c.internal)??[];
    const location=matches.length===1?program.diags.pos(matches[0].sp):null;
    calls.push({id:calls.length+1,function:g.name,callee:t.name,location});
    return calls.length;
  }
  function writeRow(id,entries){
    const offset=bin('mul',L(id),I(width));
    return when(bin('lt_u',L(id),I(capacity)),entries.map(([i,e])=>put(rows+4*i,e,offset)));
  }
  // Saturate at capacity + 1. A loop may execute arbitrarily many
  // times after the buffer fills. Never change its control flow.
  function append(id,phase,fields=[]){
    return [
      when(bin('le_s',L(id),I(capacity)),[put(count,bin('add',L(id),I(1)))]),
      writeRow(id,[[0,I(phase)],[1,load(tag)],...fields])
    ];
  }
  const networkSlot=slot(clones.get(f));
  const begin=[set(networkSlot,load(count)),...append(networkSlot,1)];
  function sample(layout,phase,start){
    return writeRow(networkSlot,[[0,I(phase)],...layout.ids.map((id,i)=>[start+i,L(id,layout.types[i])])]);
  }
  for(const g of programFns){
    const copy=clones.get(g);
    let token;
    function instrument(code,top=false){
      const result=[];
      for(let i=0;i<code.length;i++){
        const original=code[i],s={...original};
        for(const key of ['th','el','body'])if(s[key])s[key]=instrument(s[key]);
        if(s.o==='call'){
          const t=original.fn;
          s.fn=clones.get(t);
          if(!s.fn)throw Error('Unknown call target');
          if(owners.has(t)){
            if(!wrappers.has(g))result.push(put(tag,I(caller(g,t))));
            // Retained wrappers can return a cached solution without
            // entering the kernel. Its internal locals do not exist then.
            token??=slot(copy);
            const fields=[[2,L(s.outs[0])],[3,L(s.outs[1],'f32')]];
            result.push(set(token,load(count)),s,t===f?
              writeRow(token,[[0,I(4)],...fields]):
              when(bin('eq',L(token),load(count)),append(token,5,fields)));
          }else result.push(s);
        }else result.push(s);
        if(top&&g===f){
          if(i===first.at)result.push(sample(first,last?2:3,4));
          if(i===last?.at)result.push(sample(last,3,4+first.ids.length));
        }
      }
      return result;
    }
    const tail=instrument(g.body,true);
    copy.body=g===f?[...begin,...tail]:tail;
  }
  const exports=Object.fromEntries(Object.entries(program.ir.exports).map(([name,g])=>[name,clones.get(g)]));
  const wasm=encode({funcs:[...clones.values()],exports},{memBytes,names:false});
  function reader(w){
    const u=new Uint32Array(w.i32.buffer);
    function word(p,t){
      if(t==='i32')return w.i32[p];
      const x=w.f32[p];
      return Number.isFinite(x)&&!Object.is(x,-0)?x:{value:Object.is(x,-0)?'-0':String(x),bits:u[p]};
    }
    function values(start,layout){
      return Object.fromEntries(layout.fields.map(({name,start:i,words:n})=>{
        const take=j=>word(start+i+j,layout.types[i+j]);
        return [name,n===1?take(0):Array.from({length:n},(_,j)=>take(j))];
      }));
    }
    return ()=>{
      const n=u[count>>2],events=[];
      for(let i=0;i<Math.min(n,capacity);i++){
        const p=(rows+i*width)>>2,phase=u[p];
        const e={caller:u[p+1],phase:['none','entered','automatic','effective','returned','reused'][phase]};
        if(phase>=2&&phase<=4)e.automatic=values(p+4,first);
        if(phase>=3&&phase<=4)e.effective=last?values(p+4+first.ids.length,last):e.automatic;
        if(phase===4||phase===5){
          e.status=w.i32[p+2];e.residual=word(p+3,'f32');
          if(e.status)e.diagnostic=net.status[e.status]??'Unknown status '+e.status;
        }
        events.push(e);
      }
      return {events,truncated:n>capacity};
    };
  }
  return {metadata,wasm,reader};
}

export function observe(program,selector,instantiate,capacity=64){
  const {compute,checkpoint,residency}=program.meta;
  if(compute?.readbacks?.length||checkpoint||residency)
    throw Error('CPU observation cannot simulate GPU readback, checkpoint or residency');
  if(!Number.isSafeInteger(capacity)||capacity<1)throw Error('Expected positive capture capacity');
  if(program.ir.stats.irBefore!==undefined)throw Error('Use compile(...,{opt:false}) for relation observation');
  const definition=binding(program,selector);
  // The normal module supplies initial data only. Never invoke an export
  // of it, even for start events or functions with other side effects.
  const template=new WebAssembly.Instance(new WebAssembly.Module(program.wasm));
  const original=new Uint8Array(template.exports.memory.buffer);
  const base=original.length;
  const {metadata,wasm,reader}=watched(program,definition,capacity,base);
  const w=instantiate({...program,wasm});
  new Uint8Array(w.X.memory.buffer).set(original);
  const read=reader(w);
  function dispatch(method,...args){
    if(!['init','tick','view','key','pointer'].includes(method)&&!(method==='touch'&&w.touch))throw Error('Unknown dispatch');
    w.i32[base>>2]=0;w.i32[(base>>2)+1]=0;
    try{w[method](...args);}catch(err){
      return {...read(),interrupted:true,diagnostic:err.message};
    }
    return {...read(),interrupted:false};
  }
  return {metadata,w,dispatch,originalBytes:base};
}

// Deliberately small execution surface. A row is the delta to the input
// ports before one simulation tick. No view, renderer or GPU is involved.
export function observationOptions(args){
  const seen=new Set();
  let selector,changes;
  for(let i=0;i<args.length;i++){
    const name=args[i];
    if(seen.has(name))throw Error('Duplicate observation option '+name);
    seen.add(name);
    if(name==='--equations'||name==='-O0')continue;
    if(name!=='--focus'&&name!=='--observe')throw Error('Invalid observation option '+name);
    const raw=args[++i];
    if(!raw||raw.startsWith('-'))throw Error(name+' requires a value');
    if(name==='--focus')selector=raw;
    else{
      changes=JSON.parse(raw);
      if(!Array.isArray(changes)||!changes.length||changes.some(x=>!x||typeof x!=='object'||Array.isArray(x)))
        throw Error('--observe requires a nonempty JSON array of input objects');
    }
  }
  if(!seen.has('--equations')||!selector||!changes)
    throw Error('Expected --equations --focus <pair or probe> --observe <changes>');
  return {selector,changes};
}

export function observeTicks(program,{selector,changes},instantiate){
  const a=observe(program,selector,instantiate);
  const link=ports(a.w);
  // Validate every input before triggering any author action.
  const writes=changes.map((delta,i)=>{
    try{return link.prepare(delta,'user');}
    catch(e){throw Error('tick '+(i+1)+': '+e.message);}
  });
  const steps=[a.dispatch('init')];
  let completed=0;
  for(const write of writes){
    if(steps.at(-1).interrupted)break;
    write();
    const step=a.dispatch('tick');
    steps.push(step);
    if(!step.interrupted){a.w.drain();completed++;}
  }
  const complete=completed===writes.length&&!steps.some(s=>s.truncated);
  const captured=steps.reduce((n,s)=>n+s.events.length,0);
  const ok=complete&&captured>0&&steps.every(s=>s.events.every(e=>e.status===0));
  return {ok,complete,requested:writes.length,completed,captured,execution:'CPU -O0',metadata:a.metadata,steps};
}
