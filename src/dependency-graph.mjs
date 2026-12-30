// May-influence graph of a checked program. Use symbol identities throughout
// (including formal parameters and configured module instances). The graph is
// for invalidation and explanations. It is not by itself permission to remove
// a computation, reorder an event, or skip a trap.
const qualify=s=>s.mod.name+'.'+s.name;
const empty=new Set();
function add(dest,values){
  const n=dest.size;
  for(const v of values)dest.add(v);
  return n!==dest.size;
}
function union(...values){
  const out=new Set();
  for(const v of values)add(out,v);
  return out;
}
function accumulate(map,key,values){
  if(map.has(key))return add(map.get(key),values);
  map.set(key,new Set(values));return true;
}
function summary(){
  return {returns:new Set(),effects:new Map()};
}

// Summaries are symbolic in each function's own parameters. A call binds
// them to the corresponding arguments, never to other calls of that function.
// Recursive calls, event cycles and loop-carried locals reach a finite fixed
// point over the same set of source symbols and syntactic effect sites.
export function dependencies(prog,diags){
  const nodes=new Map(),adjacent=new Map(),labels=new Map(),named=new Map();
  const placed=new WeakMap(),summaries=new Map(),callers=new Map(),pending=new Set();
  const position=sp=>sp?diags.pos(sp):undefined;
  function register(node,name,kind,sp){
    nodes.set(node,{name,kind,...position(sp)});
    named.set(name,node);
    return node;
  }
  const sources=[...prog.states.filter(s=>!s.rt),...prog.uniforms,
    ...prog.storage.map(b=>prog.main.syms.get(b.name))];
  for(const s of sources)register(s,qualify(s),s.decl.port??s.k,s.sp);
  for(const imp of prog.imprints??[]){
    const s=prog.main.syms.get(imp.name);
    if(s?.k==='imprint')register(s,qualify(s),s.k,s.sp);
  }
  const functions=prog.fns.filter(f=>f.mod!==prog.rt&&f.mod!==prog.core);
  const fnName=f=>labels.get(f)??qualify(f);
  const keys=new Map([...prog.keys].map(([key,slot])=>[slot,key]));
  for(const h of prog.handlers)labels.set(h.fn,h.fn.mod.name+'.on '+h.on+
    (h.on==='key'?' '+keys.get(h.slot)+' '+(h.down?'down':'up'):''));
  for(const ev of prog.events)for(const h of ev.handlers)labels.set(h.fn,h.fn.mod.name+'.on '+qualify(ev));
  for(const f of functions){
    summaries.set(f,summary());pending.add(f);
  }
  function site(s,f,to,kind){
    // A statement or intrinsic has a single write target or visible output.
    let site=placed.get(s);
    if(!site){
      const at=position(s.sp);
      if(!to)to=register({},fnName(f)+'/'+kind+'@'+at.line+':'+at.col,kind,s.sp);
      site={to,kind,fn:fnName(f),...at};
      placed.set(s,site);
    }
    return site;
  }
  function analyze(f){
    const result=summaries.get(f),locals=new Map();
    for(const p of f.params)locals.set(p.v,new Set([p.v]));
    let changed=false,again;
    const write=(at,deps)=>{
      if(accumulate(result.effects,at,deps))changed=true;
    };
    const local=(sym,deps)=>{
      if(accumulate(locals,sym,deps))again=true;
    };
    function apply(target,args,guard){
      const callee=summaries.get(target);
      if(!callee||!target.body)return union(...args);
      if(!callers.has(target))callers.set(target,new Set());
      callers.get(target).add(f);
      function bind(deps){
        const out=new Set();
        for(const sym of deps){
          if(sym.k!=='local')out.add(sym);
          else {
            const i=target.params.findIndex(p=>p.v===sym);
            if(i>=0)add(out,args[i]);
          }
        }
        return out;
      }
      for(const [at,deps] of callee.effects)write(at,union(guard,bind(deps)));
      return bind(callee.returns);
    }
    function expr(e,guard){
      if(!e)return empty;
      if(e.ref){
        if(e.ref.k==='local')return locals.get(e.ref)??empty;
        return nodes.has(e.ref)?new Set([e.ref]):empty;
      }
      const get=x=>expr(x,guard);
      switch(e.k){
        case 'str':return union(...e.parts.map(p=>get(p.e)));
        case 'member':case 'un':case 'repeat':return get(e.a);
        case 'array':return union(...e.items.map(get));
        case 'index':return union(get(e.a),get(e.i));
        case 'struct':return union(...e.vals.map(get));
        case 'bin':{
          const a=get(e.a),b=expr(e.b,e.op==='&&'||e.op==='||'?union(guard,a):guard);
          return union(a,b);
        }
        case 'ifx':{
          const c=get(e.c),test=union(c,guard);
          return union(c,expr(e.a,test),expr(e.b,test));
        }
        case 'call':{
          const args=e.args.map(get),call=e.call;
          if(call?.fn&&summaries.has(call.fn))return apply(call.fn,args,guard);
          const deps=union(...args);
          if(call?.k==='intr'&&['print','text','line','circle','rect','restart'].includes(call.name))
            write(site(e,f,null,call.name),union(deps,guard));
          return deps;
        }
        case 'int':case 'bool':case 'float':case 'color':case 'name':return empty;
        default:throw Error('unchecked expression kind in dependency analysis: '+e.k);
      }
    }
    // The result propagates guards of early exits to following statements.
    function block(b,condition){
      let guard=condition;
      const exits=new Set();
      for(const s of b?.body??[]){
        const get=e=>expr(e,guard);
        switch(s.k){
          case 'let':local(s.v,union(guard,get(s.e)));break;
          case 'assign':{
            const deps=union(guard,get(s.e));
            let root=s.target;
            while(root.k==='index'||root.k==='member'&&!root.ref){
              if(root.k==='index')add(deps,get(root.i));
              root=root.a;
            }
            if(s.op!=='=')add(deps,get(root));
            const dest=root.ref;
            if(dest?.k==='local')local(dest,deps);
            else if(nodes.has(dest))write(site(s,f,dest,'write'),deps);
            break;
          }
          case 'expr':get(s.e);break;
          case 'if':{
            const c=union(guard,get(s.c));
            const a=block(s.a,c),bb=block(s.b,c);
            add(exits,a);add(exits,bb);guard=union(guard,a,bb);
            break;
          }
          case 'while':case 'for':{
            const c=union(guard,get(s.c),get(s.lo),get(s.hi));
            if(s.v)local(s.v,c);
            // An exit taken late in one iteration can suppress writes
            // early in the next. Preserve that guard on the next pass.
            const stop=block(s.body,union(c,locals.get(s)??empty));
            local(s,stop);add(exits,stop);guard=union(guard,stop);
            break;
          }
          case 'break':case 'continue':add(exits,guard);break;
          case 'return':
            if(add(result.returns,union(guard,get(s.e))))changed=true;
            add(exits,guard);break;
          case 'emit':{
            const args=s.args.map(get);
            for(const h of s.ev.handlers)apply(h.fn,args,guard);
            break;
          }
          case 'scene':write(site(s,f,null,s.name),union(guard,...s.vals.map(get)));break;
          case 'draw':{
            const kind=s.bake?'place':'draw';
            write(site(s,f,null,kind),union(guard,get(s.idx),get(s.at),get(s.tint),get(s.radiance)));
            break;
          }
        }
      }
      return exits;
    }
    do{again=false;block(f.body,empty);}while(again);
    return changed;
  }
  for(const f of pending){
    pending.delete(f);
    if(analyze(f))for(const caller of callers.get(f)??[])pending.add(caller);
  }
  function link(a,b,why){
    if(!nodes.has(a)||!nodes.has(b))return;
    if(!adjacent.has(a))adjacent.set(a,new Map());
    const edges=adjacent.get(a);
    if(!edges.has(b))edges.set(b,why);
  }
  for(const [f,r] of summaries){
    for(const [at,refs] of r.effects)for(const sym of refs)link(sym,at.to,at);
  }
  for(const u of prog.viewBindings??[]){
    const why={kind:'view binding',fn:qualify(u),...position(u.decl.e.sp)};
    for(const s of summaries.get(u.binding).returns)link(s,u,why);
  }
  function shader(f,kind){
    if(!summaries.has(f))return;
    const out=register({},'shader.'+fnName(f),kind,f.sp);
    for(const s of summaries.get(f).returns)link(s,out,{kind,fn:fnName(f),...position(f.sp)});
  }
  shader(prog.sky,'sky');
  for(const mat of prog.materials)for(const f of Object.values(mat.fns??{}))shader(f,'material');
  // The public storage descriptor and the checked expression symbol are
  // different objects. Resolve the same symbols as the type checker.
  const main=name=>prog.main.syms.get(name);
  for(const b of prog.storage){
    const dest=main(b.name);
    if(b.source)link(named.get(b.source),dest,{kind:'upload',...position(dest.sp)});
  }
  for(const k of prog.kernels){
    const dest=main(k.target),why={kind:'compute',fn:k.name,rate:k.rate,...position(k.fn?.sp??k.sp)};
    if(k.rank)link(main(k.rank.source),dest,why);
    else if(k.inverse){
      link(main(k.inverse.src.name),dest,why);
      for(const p of k.inverse.parameters)link(main(p.state),dest,why);
    }else for(const s of summaries.get(k.fn).returns)link(s,dest,why);
  }
  for(const r of prog.readbacks){
    const at=prog.main.decls.find(d=>d.k==='readback'&&d.target?.v===r.dst.name&&d.rate===r.rate);
    for(const sym of [main(r.source),r.index,r.flag])
      if(sym)link(sym,r.dst,{kind:'readback',rate:r.rate,...position(at?.sp??r.dst.sp)});
  }
  if(prog.cloud){
    const where=prog.main.decls.find(d=>d.k==='cloud')?.sp;
    for(const ch of ['positions','colors','field','rotations','scales','data','flags','radii']){
      const s=main(prog.cloud[ch]);
      if(s?.k==='storage')link(s,register({},'cloud.'+ch,'cloud',where),{kind:'cloud',...position(where)});
    }
  }
  const outputs=new Map();
  for(const port of prog.ports)if(port.mode==='output'){
    const {state,name,sp,index}=port;
    if(index===undefined){outputs.set(name,state);continue;}
    const row=register(port,state.mod.name+'.'+name,'output row',sp);
    link(state,row,{kind:'projection',...position(sp)});
    outputs.set(name,row);
  }
  presentationEdges(prog,register,link,position,outputs);
  const lookup=name=>{
    if(named.has(name))return named.get(name);
    const matches=sources.filter(s=>s.name===name);
    if(outputs.get(name)?.index!==undefined)matches.push(outputs.get(name));
    if(matches.length===1)return matches[0];
    if(!matches.length)throw Error('unknown dependency '+name);
    throw Error('ambiguous dependency '+name+': '+matches.map(s=>nodes.get(s).name).join(', '));
  };
  function through(source,target){
    const root=lookup(source),goal=target?lookup(target):null;
    const parents=new Map([[root,null]]),queue=[root];
    for(const from of queue){
      if(from===goal)break;
      for(const [to,why] of adjacent.get(from)??[]){
        if(parents.has(to))continue;
        parents.set(to,{from,why});queue.push(to);
      }
    }
    const selected=goal?[]:queue.slice(1);
    if(goal&&parents.has(goal)){
      for(let t=goal;t!==root;t=parents.get(t).from)selected.push(t);
      selected.reverse();
    }
    const steps=selected.map(t=>{
      const {from,why}=parents.get(t),{fn,line,path,kind,rate}=why;
      return {from:nodes.get(from).name,to:nodes.get(t).name,kind,fn,path,line,...(rate&&{rate})};
    });
    return {source:nodes.get(root).name,...(goal&&{target:nodes.get(goal).name,found:parents.has(goal)}),
      steps,scope:'Static possible data and control influence. One witness per reachable target. Locals, aggregates and loop guards are conservative. Host code and arbitrary resource aliases are excluded.'};
  }
  return {through,adjacent,nodes,summaries};
}

function presentationEdges(prog,register,link,pos,outputs){
  const deck=prog.presentation;
  if(!deck)return;
  const decl=prog.main.decls.find(d=>d.k==='presentation');
  const objects=new Map();
  function location(path){
    while(path&&!decl.spans.has(path))path=path.split('.').slice(0,-1).join('.');
    return decl.spans.get(path)??decl.sp;
  }
  function attach(item,path,guards=[]){
    const id='presentation.'+item.id;
    const kind=item.kind??'chapter';
    const sp=location(path);
    if(!objects.has(id))objects.set(id,register({},id,kind,sp));
    const node=objects.get(id);
    const reason=field=>({kind,fn:id,...pos(location(field))});
    function read(ref,at,dest=node){
      const [namespace,key,field]=ref.split('.');
      // Static annotations use the declaration only. Choice label tables
      // still select a row using the live output.
      if(deck.outputHints&&Object.hasOwn(deck.outputHints,ref)&&!Array.isArray(deck.outputHints[ref]))return;
      if(field==='keys'||field==='reset')return;
      if(namespace==='outputs')return link(outputs.get(key),dest,reason(at));
      const sym=prog.main.syms.get(key);
      if(sym?.k!=='state')return;
      // Input labels and units are literal metadata, independent of live values.
      if(namespace==='values'&&(field==='label'||field==='unit'))return;
      if(namespace==='values'&&sym.decl.port==='input')
        link(sym,dest,reason(at));
    }
    function visit(value,at,field,dest=node){
      if(typeof value==='string'){
        if(['path','if','active','bounds'].includes(field))read(value,at,dest);
        else if(field==='control')read('values.'+value,at,dest);
        for(const m of value.matchAll(/\{((?:outputs|values)\.[\w.-]+)\}/g))read(m[1],at,dest);
      }else if(value&&typeof value==='object'){
        for(const [k,v] of Object.entries(value)){
          if(k==='nodes'||k==='src'||k==='url'||k==='rich')continue;
          visit(v,at+'.'+k,k,dest);
        }
      }
    }
    visit(item,path);
    for(const [condition,where] of guards)read(condition,where);
    const controls=item.if?[...guards,[item.if,path+'.if']]:guards;
    // Font shape depends on the actual named run. Other readings can move
    // its box through layout; that is distinct from changing its content.
    for(const [i,run] of (item.rich??[]).entries()){
      const at=path+'.rich.'+i;
      if(!run?.id){visit(run,at);continue;}
      const name=id+'.'+run.id;
      if(!objects.has(name))objects.set(name,register({},name,'run',location(at)));
      const segment=objects.get(name);
      visit(run,at,'rich',segment);
      link(segment,node,reason(at));
      for(const [condition,where] of controls)read(condition,where,segment);
      for(const imp of prog.imprints??[])if(imp.owner===item.id&&imp.run===run.id){
        const target=prog.main.syms.get(imp.name);
        if(target?.k==='imprint')link(segment,target,{kind:'imprint',fn:name,...pos(target.sp)});
      }
    }
    for(const [i,child] of (item.nodes??[]).entries())attach(child,path+'.nodes.'+i,controls);
  }
  for(const [i,c] of deck.chapters.entries())attach(c,'chapters.'+i);
}
