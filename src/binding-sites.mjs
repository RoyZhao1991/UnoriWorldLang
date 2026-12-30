// An index of editable source locations in one checked program. Keys are
// resolved symbols, never identifier strings. Keep this out of the ordinary
// check path. A call's default argument can belong to another declaration.
const within=(sp,outer)=>sp&&outer&&sp[0]===outer[0]&&sp[1]>=outer[1]&&sp[2]<=outer[2];
const qualified=s=>s.mod.name+'.'+s.name;
const field=(obj,key)=>obj&&Object.hasOwn(obj,key)?obj[key]:undefined;
function statementSpan(s){
  // Checked expressions can be narrower than the source. Keep grouping
  // parentheses. A restored initializer belongs to a different statement.
  let [file,start,end]=s.sp;
  for(const e of [s.target,s.c,s.lo,s.hi,...(s.restore?[]:[s.e])]){
    const sp=e?.sourceSp;
    if(sp&&sp[0]===file&&within(e.sp,s.sp)){
      start=Math.min(start,sp[1]);end=Math.max(end,sp[2]);
    }
  }
  return [file,start,end];
}

export function bindingSites(prog,files){
  const source=sp=>files[sp[0]].text.slice(sp[1],sp[2]);
  const symbols=new Map(),uses=new Map(),places=[],owners=new Map(),bodies=new Map(),stages=new Map();
  const sameFile=new Map(),views=new Map(),aliases=new Map(),imports=new Map(),networks=new Map();
  function define(s,name,kind,token,sp,owner){
    if(!token||!sp||!within(token,sp))return;
    const sym={s,name,kind,token,sp,owner,mod:owner?.mod??s.mod};
    symbols.set(s,sym);
    places.push({s,sp:token,match:'definition'});
    if(['input','output','state','const','uniform','local','presentation'].includes(kind))
      places.push({s,sp,match:'enclosing'});
    return sym;
  }
  function link(s,role,record,token,match='reference'){
    if(!s)return;
    if(!uses.has(s))uses.set(s,[]);
    uses.get(s).push({role,record});
    record.refs.add(s);
    if(within(token,record.sp))places.push({s,sp:token,match});
  }
  const site=(sp,owner,guards=[])=>({sp,owner,guards,refs:new Set()});
  for(const [name,s] of prog.main.syms)if(s.k==='module'&&s.target){
    if(!aliases.has(s.target))aliases.set(s.target,[]);
    aliases.get(s.target).push(name);
  }
  for(const m of prog.modules){
    if(m.lib)continue;
    if(!sameFile.has(m.path))sameFile.set(m.path,[]);
    sameFile.get(m.path).push(m.name);
    for(const d of m.decls){
      if(d.body)bodies.set(d.body,d);
      // A retained network has a generated stepping function. Its checked
      // network still identifies the public entry and the full source span.
      if(d.network)networks.set(m.syms.get(d.network.name),d);
      if(d.k==='use'){
        const target=m.syms.get(d.name)?.target;
        if(!imports.has(target))imports.set(target,[]);
        imports.get(target).push(d.sp);
        const at=site(d.sp);
        for(const a of d.options??[])if(a.forwarded)
          link(m.syms.get(a.forwarded),'forward',at,a.value.sp);
      }
    }
    for(const s of m.syms.values()){
      const d=s.decl;
      // Generated helpers may all point to the same DSL declaration.
      if(!d?.nsp||source(d.nsp)!==s.name)continue;
      const kind=networks.has(s)?'network':d.opticalModel?'optics':d.port??s.k;
      const span=networks.get(s)?.sp??(kind==='fn'&&s.body?.sp&&d.sp[0]===s.body.sp[0]?
        [d.sp[0],d.sp[1],Math.max(d.sp[2],s.body.sp[2])]:d.sp);
      define(s,qualified(s),kind,d.nsp,span);
    }
  }
  for(const mat of prog.materials)for(const [stage,f]of Object.entries(mat.fns??{}))
    stages.set(f,{name:qualified(mat)+'.'+stage,kind:'GPU'});
  if(prog.sky)stages.set(prog.sky,{name:prog.main.name+'.sky',kind:'GPU'});
  for(const f of prog.world)stages.set(f,{name:f.mod.name+'.world',kind:'world'});
  for(const k of prog.kernels)if(k.fn)stages.set(k.fn,{name:prog.main.name+'.'+k.name,kind:'compute'});
  for(const t of prog.textures)if(t.paint)stages.set(t.paint,{name:qualified(t),kind:'paint'});
  const keys=new Map([...prog.keys].map(([key,slot])=>[slot,key]));
  for(const h of prog.handlers){
    const key=h.on==='key'?keys.get(h.slot):undefined;
    const suffix=key?' '+key+' '+(h.down?'down':'up'):'';
    stages.set(h.fn,{name:h.fn.mod.name+'.on '+h.on+suffix,kind:h.on,key});
  }
  for(const ev of prog.events)for(const h of ev.handlers)
    stages.set(h.fn,{name:h.fn.mod.name+'.on '+qualified(ev),kind:'event',ev});

  // The checked expression already knows the overload, instance and local
  // symbol. Walk only written operands, never symbol/type back-references.
  function expression(e,at,write){
    if(!e||!within(e.sp,at.sp))return;
    if(e.ref)link(e.ref,e===write?at.assignment:'read',at,e.sp);
    if(e.k==='struct'&&e.ty?.k==='struct'&&e.name?.sp)
      link(e.ty.mod.syms.get(e.ty.name),'constructor',at,e.name.sp);
    if(e.rowIndex)link(e.rowIndex.ref,'row index',at,e.sp);
    if(e.call?.fn)link(e.call.fn,'call',at,e.f?.sp);
    if(e.call?.k==='intr'&&e.call.name==='key')at.keyboard=true;
    if(e.call?.k==='intr'&&e.call.name==='layout_fit'){
      at.layout=true;
      if(at.owner)(at.owner.measurements??=[]).push(at);
    }
    if(e.k==='str'){
      for(const p of e.parts){
        if(p.row){
          at.labels=true;
          if(p.row.ref)link(p.row.ref,'label',at,p.row.sp);
        }
        expression(p.e,at);
      }
      return;
    }
    if(!e.ref)expression(e.a,at,write);
    for(const part of [e.b,e.c,e.i,e.n])expression(part,at);
    for(const x of e.args??e.items??[])expression(x,at);
    for(const x of e.fields??[])expression(x.value,at);
  }
  // Value types erase aliases. Keep the written annotation in the checked
  // module scope instead of matching unrelated types by representation.
  function annotation(t,m,at){
    if(!t||t.inferred||!within(t.sp,at.sp))return;
    if(t.k==='tarray'){
      annotation(t.el,m,at);
      expression(t.n,at);
    }else if(t.k==='tname'){
      const target=t.mod?m.syms.get(t.mod)?.target:m;
      const type=target?.syms.get(t.name);
      if(type?.k==='type'||type?.k==='struct')link(type,'annotation',at,t.sp);
    }
  }
  function walk(block,owner,guards){
    for(const s of block?.body??[]){
      const at=site(statementSpan(s),owner,guards);
      if(s.v?.k==='local'){
        const item=define(s.v,owner.name+'.'+s.v.name,'local',s.nsp,at.sp,owner);
        if(item)item.site=at;
        annotation(s.tyx,owner.mod,at);
      }
      if(s.target){
        at.assignment=s.restore?'restore':s.op==='='?'write':'update';
        let root=s.target;
        while(root.k==='index'||root.k==='member'&&!root.ref)root=root.a;
        expression(s.target,at,root);
      }
      if(s.ev)link(s.ev,'emit',at,s.f?.sp);
      if(s.batch){
        link(s.batch.mesh,'placement',at,(s.mesh?.k==='index'?s.mesh.a:s.mesh)?.sp);
        link(s.batch.mat,'placement',at,s.mat?.sp);
      }
      if(!s.restore)expression(s.e,at);
      for(const x of [s.c,s.lo,s.hi,s.idx,s.at,s.tint,s.radiance])expression(x,at);
      for(const x of s.args??[])expression(x,at);
      for(const x of s.fields??[])expression(x.value,at);
      const under=role=>[...guards,{sp:at.sp,role,keyboard:at.keyboard}];
      if(s.k==='if'){
        walk(s.a,owner,under('if'));
        walk(s.b,owner,under('else'));
      }else if(s.k==='for'||s.k==='while')walk(s.body,owner,under('loop'));
    }
  }
  for(const f of prog.fns){
    if(!f.body||f.mod.lib)continue;
    const d=bodies.get(f.body),stage=stages.get(f);
    if(!stage&&!symbols.has(f)&&!d)continue;
    // Synthetic declarations share the original span with their expansion.
    if(!stage&&d?.nsp&&source(d.nsp)!==f.name)continue;
    const owner={f,mod:f.mod,d,kind:stage?.kind??'fn',name:stage?.name??qualified(f),key:stage?.key};
    owners.set(f,owner);
    if(stage?.ev&&d)link(stage.ev,'handler',site(d.sp,owner),d.nsp);
    if(d?.derived){
      link(f.mod.syms.get(d.derived.state),'derived key',site(d.sp,owner),d.sp,'enclosing');
      continue;
    }
    if(stage&&!symbols.has(f)&&stage.kind==='GPU'&&f.sp)
      define(f,stage.name,'stage',f.sp,[f.sp[0],f.sp[1],f.body.sp[2]],owner);
    for(const p of f.params)if(p.v&&p.sp&&source(p.sp)===p.name)
      define(p.v,owner.name+'.'+p.name,'parameter',p.sp,p.sp,owner);
    if(networks.has(f)||f.decl?.network||f.decl?.opticalModel)continue;
    walk(f.body,owner,[]);
    for(const hint of f.hints??[])link(hint.state,hint.field?'domain '+hint.field:'hint',site(hint.sp,owner),hint.sp);
  }
  const deck=prog.main.decls.find(d=>d.k==='presentation');
  if(deck&&!deck.file){
    for(const {ref,sp} of deck.listRefs??[])link(ref,'static list',site(sp),sp);
    for(const [path,token]of deck.spans){
      if(!path.endsWith('.id'))continue;
      const name=path.split('.').reduce(field,deck.value),sp=deck.spans.get(path.slice(0,-3));
      if(typeof name!=='string'||!sp)continue;
      const item={name,mod:prog.main};
      const v=define(item,'presentation.'+name,'presentation',token,sp);
      if(v)views.set(v.name,v);
    }
  }
  for(const [s,r]of symbols){
    const d=s.decl;
    if(!d)continue;
    const owner=s.k==='uniform'&&s.binding?
      {f:s.binding,mod:s.mod,d,kind:'view',name:s.mod.name+'.@view '+s.name}:undefined;
    if(owner){
      owners.set(s.binding,owner);
      for(const p of s.binding.params)
        define(p.v,owner.name+'.'+p.name,'parameter',p.sp,p.sp,owner);
    }
    const at=r.site=site(d.sp,owner);
    expression(d.e,at);
    for(const e of d.control?.projections?.values()??[])expression(e,at);
    for(const a of Object.values(d.domainAttrs??{}))for(const e of a.args)expression(e,at);
    annotation(d.tyx,s.mod,at);
    annotation(d.retx,s.mod,at);
    for(const p of d.params??[]){
      annotation(p.tyx,s.mod,at);
      if(p.defaultValue)expression(p.defaultValue,at);
    }
    if(d.k==='struct')for(const p of d.fields){
      annotation(p.tyx,s.mod,at);
      expression(p.def,at);
    }
    if(s.k!=='state')continue;
    if(d.port==='output')for(const {sp} of d.rowKeys??[])link(s,'output row',site(sp),sp);
    const control=s.mod===prog.main&&deck?.spans.get('controls.'+s.name);
    if(control)link(s,'control',site(control),control,'enclosing');
    for(const {sp}of d.presentationUses??[])link(s,'hint',site(sp),sp);
    for(const refs of Object.values(d.inputSources??{}))for(const {sp}of refs)
      if(!within(sp,d.sp)&&!within(sp,control))link(s,'control',site(sp),sp);
  }
  function named(name){
    const hits=[];
    for(const r of symbols.values()){
      if(r.name===name||r.name===prog.main.name+'.'+name||
          r.s.decl?.port==='output'&&r.s.decl.rowKeys?.some(k=>k.name===name||r.mod.name+'.'+k.name===name)||
          r.s.name===name||r.s.pub&&aliases.get(r.mod)?.some(a=>a+'.'+r.s.name===name))hits.push(r);
    }
    return hits;
  }
  function bound(path,offset){
    const matches=new Map();
    let length=Infinity;
    for(const {s,sp,match}of places){
      if(!symbols.has(s)||!path(sp[0])||sp[1]>offset||offset>=sp[2])continue;
      const size=sp[2]-sp[1];
      if(size<length){matches.clear();length=size;}
      if(size===length&&!matches.has(symbols.get(s)))matches.set(symbols.get(s),match);
    }
    return matches;
  }
  // A helper may be reached by several active roots, including both CPU
  // and GPU. Resolve only contexts that actually reach the requested site.
  function phases(owner){
    const pending=new Set([owner]),seen=new Set();
    for(const o of pending){
      if(o.kind!=='fn'){seen.add(o.kind);continue;}
      for(const {role,record}of uses.get(o.f)??[])if(role==='call'&&record.owner)pending.add(record.owner);
    }
    return seen;
  }
  return {symbols,uses,owners,views,sameFile,named,bound,imports,phases,networks};
}
