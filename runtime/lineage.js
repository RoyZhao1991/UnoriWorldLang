// A record is immutable. Scene bindings and focus live separately from the DAG.
// Large point sets can bind by a rule or register individual overrides lazily.
export function createLineage(initial=[]) {
  const text=(x,what)=>{if(typeof x!=='string'||!x.trim())throw TypeError('Invalid '+what);return x;};
  const kinds=new Set(['model','particle','instance','text','chart','node','table','tag']);
  const binding=v=>{
    if(!v||!kinds.has(v.kind)||!(Number.isSafeInteger(v.key)||typeof v.key==='string'&&v.key.length))throw TypeError('Expected a typed view key');
    if(v.generation!==undefined&&(!Number.isSafeInteger(v.generation)||v.generation<0))throw TypeError('Invalid generation');
    return JSON.stringify([text(v.scene??'main','scene'),v.kind,v.key,v.generation??null]);
  };
  function build(snapshot){
    const records=new Map(),children=new Map(),links=new Map(),slots=new Map(),interaction=new Map();
    function bind(id,view){
      if(!records.has(id))throw Error('Unknown record '+id);
      const key=binding(view),prev=slots.get(key);
      if(prev&&prev!==id)throw Error('View is already bound to '+prev);
      links.get(id).set(key,structuredClone(view));slots.set(key,id);
    }
    function add(input){
      const {id,parents=[],operation,source,views=[],...data}=structuredClone(input);
      text(id,'record id');
      if(records.has(id))throw Error('Duplicate stable id '+id);
      if(!Array.isArray(parents)||new Set(parents).size!==parents.length)throw Error('Invalid parent list');
      if(!parents.length)text(source,'source');
      else text(operation,'operation');
      for(const p of parents)if(!records.has(p))throw Error('Unknown ancestor '+p);
      if(!Array.isArray(views))throw Error('Invalid view list');
      for(const view of views)if(slots.has(binding(view)))throw Error('Duplicate binding');
      records.set(id,{...data,id,parents,operation,source});
      children.set(id,new Set());links.set(id,new Map());
      for(const p of parents)children.get(p).add(id);
      for(const v of views)bind(id,v);
      return id;
    }
    if(!Array.isArray(snapshot.records))throw Error('Expected records');
    for(const row of snapshot.records)add(row);
    const focus=snapshot.focus??null;
    if(focus!==null&&!records.has(focus))throw Error('Unknown focus record');
    for(const [id,s] of snapshot.interaction??[]){
      if(!records.has(id)||!s||typeof s!=='object')throw Error('Invalid interaction record');
      interaction.set(id,structuredClone(s));
    }
    return {records,children,links,slots,interaction,focus,add,bind};
  }
  let g=build({records:initial});
  function get(id){
    const row=g.records.get(id);if(!row)throw Error('Unknown record '+id);
    return structuredClone({...row,views:[...g.links.get(id).values()]});
  }
  function trace(id,reverse=false){
    const seen=new Set([id]),todo=[id],result=[];
    for(let i=0;i<todo.length;i++){
      const row=get(todo[i]);result.push(row);
      for(const p of reverse?g.children.get(row.id):row.parents)if(!seen.has(p)){seen.add(p);todo.push(p);}
    }
    return result;
  }
  function resolve(view){
    const id=g.slots.get(binding(view));
    return id??(view.generation===undefined?null:g.slots.get(binding({...view,generation:undefined}))??null);
  }
  function snapshot(){
    return {records:[...g.records.keys()].map(get),focus:g.focus,interaction:structuredClone([...g.interaction])};
  }
  function update(id,patch){
    get(id);
    const state={...g.interaction.get(id),...structuredClone(patch)};
    g.interaction.set(id,state);return structuredClone(state);
  }
  return Object.freeze({
    get,trace,resolve,snapshot,add:r=>g.add(r),bind:(id,v)=>g.bind(id,v),
    unbind(view){const k=binding(view),id=g.slots.get(k);if(!id)return false;g.links.get(id).delete(k);return g.slots.delete(k);},
    locate:(id,scene)=>get(id).views.filter(v=>scene===undefined||(v.scene??'main')===scene),
    origins:id=>trace(id).filter(r=>!r.parents.length),
    descendants:id=>trace(id,true).slice(1),
    split(parent,parts,operation='split'){
      if(!Array.isArray(parts)||!parts.length)throw Error('Expected parts');
      const copy=build(snapshot());
      const ids=parts.map(row=>copy.add({...row,operation,parents:[parent]}));
      g=copy;return ids;
    },
    merge:(parents,row,operation='merge')=>g.add({...row,operation,parents}),
    select:(id,selected=true)=>update(id,{selected:!!selected}),
    focus(id){if(id!==null)get(id);g.focus=id;},
    update, state(id){get(id);return structuredClone({...g.interaction.get(id),focused:id===g.focus});},
    get focused(){return g.focus;},
    get size(){return g.records.size;},
    restore(s){g=build(s);}
  });
}
