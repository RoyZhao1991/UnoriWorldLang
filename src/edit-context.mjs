// Read-only projection of one front-end traversal. No second parse, baking,
// host I/O or symbol objects in replies. Optional indexes stay private to a
// checked snapshot. All public locations point into d.files.
import {dirname,relative,resolve} from 'node:path';
import {dependencies} from './dependency-graph.mjs';
import {bindingSites} from './binding-sites.mjs';
import {page,sourceQuery,sourceSites} from './source-query.mjs';
import {outlineSpans} from './source-outline.mjs';

const positive=n=>Number.isSafeInteger(n)&&n>=1;
const string=s=>typeof s==='string'&&!!s.trim();
export function contextQuery(value,entry){
  const q=typeof value==='string'||Array.isArray(value)?{symbol:value}:value;
  if(q&&typeof q==='object'&&('find'in q||'lines'in q))return {source:sourceQuery(q,undefined,true),dir:dirname(entry)};
  const bad=()=>{throw Error('context expects a symbol, list of symbols, or {symbol | at:[file,line,column] | diagnostic, limit?, offset?}');};
  if(!q||typeof q!=='object'||Object.keys(q).some(k=>!['symbol','at','limit','offset','diagnostic'].includes(k)))bad();
  const {symbol,at,limit=2600,offset=0,diagnostic}=q;
  if(!positive(limit)||!Number.isSafeInteger(offset)||offset<0||
      [symbol,at,diagnostic].filter(x=>x!==undefined).length!==1)bad();
  if(at!==undefined&&(!Array.isArray(at)||at.length!==3||!string(at[0])||!positive(at[1])||!positive(at[2])))bad();
  if(diagnostic!==undefined&&(!Number.isSafeInteger(diagnostic)||diagnostic<0))bad();
  const names=symbol===undefined?[]:Array.isArray(symbol)?symbol:[symbol];
  if(symbol!==undefined&&(!names.length||!names.every(string)))bad();
  return {names:[...new Set(names)],at,limit,offset,diagnostic,dir:dirname(entry)};
}

function locations(q,d){
  const file=i=>relative(q.dir,resolve(d.files[i].path));
  const position=sp=>{const {line,col}=d.pos(sp);return [file(sp[0]),line,col];};
  const text=sp=>d.files[sp[0]].text.slice(sp[1],sp[2]);
  function snippet(sp,role,owner){
    const src=d.files[sp[0]].text;
    // The neighboring text can contain unrelated statements and comments.
    const code=text(sp),at=position(sp);
    const repeated=!code||src.indexOf(code)!==src.lastIndexOf(code);
    return {role,at,...(owner&&{in:owner}),text:code,...(repeated&&{repeated:true})};
  }
  function offset(){
    if(!q.at)return;
    const [name,line,col]=q.at,path=resolve(q.dir,name);
    const which=i=>resolve(d.files[i].path)===path;
    const src=d.files.find((_,i)=>which(i))?.text;
    if(src===undefined)return;
    let start=0;
    for(let i=1;i<line;i++){
      const end=src.indexOf('\n',start);
      if(end<0)return;
      start=end+1;
    }
    const end=src.indexOf('\n',start),index=start+col-1;
    if(index>=(end<0?src.length:end))return;
    return {which,index};
  }
  return {position,text,snippet,offset};
}

function diagnostics(q,d,loc){
  const all=d.list;
  const point=loc.offset();
  const selected=q.diagnostic!==undefined?q.diagnostic:point?
    all.findIndex(x=>point.which(x.sp[0])&&x.sp[1]<=point.index&&point.index<x.sp[2]):-1;
  const index=selected>=0?selected:Math.max(0,all.findIndex(x=>x.sev==='error'));
  const error=all[index];
  if(!error)return {ok:false,reason:'unknown diagnostic',diagnostics:all.length};
  const summary={ok:!d.errors.length,diagnostic:index,diagnostics:all.length,errors:d.errors.length,
    ...(q.at&&selected<0&&{match:'first error'}),severity:error.sev,code:error.code,
    message:error.msg,...(error.help&&{help:error.help}),
    ...(error.suggestion&&{suggestion:structuredClone(error.suggestion)})};
  return page(q,summary,[error,...(error.notes??[])],x=>({
    ...loc.snippet(x.sp,x===error?'diagnostic':'note'),...(x!==error&&{message:x.msg})
  }));
}

export function describeContext(q,prog,d,indexes={}){
  if(q.source){
    const files=new Map();
    let file;
    for(const i of indexes.authored){
      const {path,text}=d.files[i],name=relative(q.dir,resolve(path));
      if(files.has(name)&&files.get(name)!==text)return {ok:false,reason:'inconsistent module inputs',file:name};
      if(q.source.file===name)file=i;
      files.set(name,text);
    }
    const errors=d.errors.length;
    // An error anywhere in this dependency snapshot can make declarations
    // ambiguous. Leave all original lines visible until the program checks.
    let spans;
    if(q.source.outline&&prog&&!errors&&indexes.declarations?.has(file)){
      const cache=indexes.outlines??=new Map();
      if(!cache.has(file))cache.set(file,outlineSpans(d.files[file].text,indexes.declarations.get(file)));
      spans=cache.get(file);
    }
    return sourceSites(q.source,files,{ok:!errors,...(errors&&{errors}),
      ...(q.source.outline&&!spans&&{outline:false})},q.compact,spans);
  }
  const loc=locations(q,d);
  if(!prog||q.diagnostic!==undefined)return diagnostics(q,d,loc);
  const idx=indexes.bindings??=bindingSites(prog,d.files);
  const {symbols,uses,owners,views,sameFile}=idx;
  const describe=r=>({name:r.name,kind:r.kind,...(r.s.ty?.name&&{type:r.s.ty.name}),
    ...(r.s.k==='uniform'&&r.s.binding&&{binding:'@view',readOnly:true}),
    ...(r.s.pub&&{public:true}),at:loc.position(r.token)});
  const selected=[],point=loc.offset();
  let match;
  if(q.at){
    const matches=point?idx.bound(point.which,point.index):new Map();
    const hits=[...matches.keys()];
    if(hits.length!==1)return page(q,{ok:false,reason:hits.length?'ambiguous':'unbound position'},hits,describe);
    match=matches.get(hits[0]);
    selected.push(hits[0]);
  }
  for(const key of q.names){
    const hits=idx.named(key);
    if(hits.length!==1)return page(q,{ok:false,reason:hits.length?'ambiguous':'unknown binding',name:key},hits,describe);
    if(!selected.includes(hits[0]))selected.push(hits[0]);
  }

  const risks=new Set(),sites=new Map();
  let keyboard=false;
  function offer(sp,role,priority,owner){
    if(!sp||sp[2]<=sp[1]||!d.files[sp[0]])return;
    if(point?.which(sp[0])&&sp[1]<=point.index&&point.index<sp[2])priority=Math.min(priority,0.5);
    const key=sp.join('/');
    if(sites.has(key)&&sites.get(key).priority<=priority)return;
    sites.set(key,{sp,role,priority,owner});
  }
  function shell(owner){
    const b=owner.f.body,sp=owner.d?.sp??owner.f.sp;
    if(!b||!sp||sp[0]!==b.sp[0]||sp[1]>=b.sp[1])return;
    offer([sp[0],sp[1],b.sp[1]],'scope',2,owner.name);
  }
  function related(s,role,priority){
    const r=symbols.get(s);
    if(!r){
      if(s?.mod?.lib&&s.pub&&s.decl?.sp&&s.body?.sp)
        offer([s.decl.sp[0],s.decl.sp[1],s.body.sp[1]],'library signature',priority);
      return;
    }
    if(r.kind==='fn'&&s.body?.sp)offer([r.sp[0],r.sp[1],s.body.sp[1]],role,priority);
    else offer(r.sp,role,priority,r.owner?.name);
  }
  function boundary(s,owner){
    const model=s.decl?.opticalModel;
    if(model){
      if(model.assumptions?.length)risks.add(model.name+' assumes '+model.assumptions.join(', '));
      related(s,'model',1);
      // Model helpers may share a generated source span. Only quote real
      // call sites in this caller and assignments to their direct inputs.
      if(owner)for(const name of model.functions??[]){
        const fn=s.mod.syms.get(name);
        for(const {record}of uses.get(fn)??[])if(record.owner===owner){
          offer(record.sp,'model call',2,owner.name);
          for(const arg of record.refs)if(arg.k==='state')
            for(const u of uses.get(arg)??[])if(producer(u.role)&&u.record.owner===owner)
              offer(u.record.sp,'value',3,owner.name);
        }
      }
    }
    if(symbols.get(s)?.kind==='network'){
      risks.add('Network equations are generated. Edit the authored relations and call arguments.');
      const space=idx.networks.get(s)?.network.spatial;
      if(space?.bodyInference){
        const {type}=space.bodyInference;
        risks.add('Bodies inferred from '+type+' in parameter order: '+space.bodies.join(', ')+
          '. An explicit body list replaces this selection.');
      }
      related(s,'relations',1);
    }
  }
  const producer=role=>role==='write'||role==='update'||role==='restore';
  const inspected=new Set();
  const traced=new Set();
  const measurementRisk='layout_fit reads measured presentation space in view and needs a positive constant aspect ratio.';
  function measurements(owner){
    if(!prog.layoutFits?.length||!owner)return;
    const pending=new Set([owner]);
    for(const o of pending){
      if(traced.has(o))continue;
      traced.add(o);
      for(const measurement of o.measurements??[]){
        risks.add(measurementRisk);
        offer(measurement.sp,'measurement',3,o.name);
      }
      for(const c of o.f.calls)if(!c.internal&&owners.has(c.fn))pending.add(owners.get(c.fn));
    }
  }
  function phase(owner){
    if(!owner||inspected.has(owner))return;
    inspected.add(owner);
    const domains=idx.phases(owner);
    for(const stage of ['GPU','compute'])if(domains.has(stage))
      risks.add(stage+' scope. Simulation state cannot be read directly.');
    if(domains.has('view'))risks.add('View reads simulation state but cannot mutate it.');
    if(owner.d?.attrs?.on_change)risks.add('The containing @on_change function caches its input state.');
    for(const c of owner.f.calls)if(!c.internal&&c.fn)boundary(c.fn,owner);
  }
  function inspect(record){
    if(!record)return;
    const {owner,guards,refs}=record;
    for(const guard of guards)offer(guard.sp,guard.role,2,owner?.name);
    if(record.keyboard||guards.some(g=>g.keyboard))keyboard=true;
    if(record.layout)risks.add(measurementRisk);
    if(record.labels)risks.add('A formatted row label is compile-time metadata.');
    for(const s of refs){
      if(selected.some(x=>x.s===s))continue;
      related(s,'binding',4);
      if(s.k==='fn')measurements(owners.get(s));
      if(s.k==='uniform')for(const {role,record:r}of uses.get(s)??[])
        if(producer(role))offer(r.sp,'uniform write',3,r.owner?.name);
    }
    if(!owner)return;
    if(owner.key){
      keyboard=true;
      offer(owner.d?.sp,'key',1,owner.name);
    }
    phase(owner);
  }

  for(const r of selected){
    const {s,owner}=r;
    offer(r.sp,'definition',0,owner?.name);
    if(owner){
      shell(owner);
      phase(owner);
    }
    for(const sp of idx.imports.get(r.mod)??[])offer(sp,'import',2);
    if(r.mod&&sameFile.get(r.mod.path)?.length>1)
      risks.add('This source is shared by instances '+sameFile.get(r.mod.path).join(', ')+'.');
    if(r.kind==='input')risks.add('Control bounds do not constrain raw host writes.');
    if(s.decl?.rowLabels)risks.add('Row positions define indices. Reordering affects label consumers.');
    if(s.decl?.rowKeys)risks.add('Named row references follow reordering. Numeric indices keep their position.');
    const domain=s.decl?.domain;
    if(domain?.keys?.length||domain?.reset)keyboard=true;
    if(domain?.reset)for(const other of prog.states)
      if(other!==s&&other.decl?.domain?.reset===domain.reset)related(other,'shared reset',2);
    phase(owners.get(s));
    measurements(owners.get(s));
    boundary(s);
    inspect(r.site);
    for(const {role,record}of uses.get(s)??[]){
      offer(record.sp,role,role==='read'?3:1,record.owner?.name);
      inspect(record);
    }
    if(r.kind==='parameter'&&owner){
      related(owner.f,'signature',1);
      for(const {record}of uses.get(owner.f)??[]){
        offer(record.sp,'caller',1,record.owner?.name);
        inspect(record);
      }
    }
  }
  if(keyboard){
    risks.add('Check other bindings and free-text hints. Occupied key codes: '+[...prog.keys.keys()].join(', '));
  }

  // Reuse the compiler graph for the nearest inbound sources and visible
  // sinks. A text declaration may have no live edge yet. Its independent
  // binding can still be selected together with a value to connect them.
  if(selected.some(r=>['state','input','output','uniform','storage','imprint','presentation'].includes(r.kind))){
    const graph=indexes.graph??=dependencies(prog,d);
    const item=s=>symbols.get(s)??symbols.get(s.state)??views.get(graph.nodes.get(s)?.name);
    for(const [s,edges]of graph.adjacent)for(const t of edges.keys()){
      const from=item(s),to=item(t);
      if(from===to&&s!==t)continue;
      if(from&&selected.includes(from)&&to){
        if(to.kind==='presentation')offer(to.sp,'display',2);
        else related(to.s,'consumer',5);
      }
      if(to&&selected.includes(to)&&from){
        related(from.s,'source',3);
        for(const {role,record}of uses.get(from.s)??[])if(producer(role))
          offer(record.sp,'producer',4,record.owner?.name);
      }
    }
  }
  const records=[...sites.values()].sort((a,b)=>a.priority-b.priority);
  const signatures=new Map(selected.filter(r=>r.kind==='fn'&&r.s.body?.sp)
    .map(r=>[r.sp,[r.sp[0],r.sp[1],r.s.body.sp[1]]]));
  return page(q,{ok:true,focus:selected.map(describe),...(match&&{match}),diagnostics:d.list.length,
    risks:[...risks],scope:'Static WL sites only. External callers, host behavior and unbound prose need separate review.'},
    records,r=>loc.snippet(r.sp,r.role,r.owner),r=>signatures.has(r.sp)?loc.text(signatures.get(r.sp)):undefined);
}
