// Offline explanation of the production raster jobs. No WebGPU device,
// pipeline creation, network requests or hosted content are required.
import {rasterPlan} from '../runtime/render.js';
import {cinemaMaterialPass} from '../runtime/cinema.js';

export function parseViewport(value){
  const match=/^([1-9]\d{0,3})x([1-9]\d{0,3})$/.exec(value);
  const width=Number(match?.[1]),height=Number(match?.[2]);
  if(!match||width<4||height<4||width>4096||height>4096||width*height>8294400)
    throw Error('Expected an exact --viewport WIDTHxHEIGHT in the native player range');
  return {width,height};
}

export function rasterDependencies(meta){
  const plan=rasterPlan(meta);
  const batches=meta.batches.map(({mat,mesh},id)=>({id,material:mat,mesh}));
  const materials=meta.materials.map((m,id)=>({
    id,name:m.name??null,batches:[],textures:m.textures??[],pipelines:[]
  }));
  const textures=(meta.textures??[]).map(({id,name,kind,width,height,filter,space})=>
    ({id,name,kind,width,height,filter,space,materials:[]}));
  const byId=new Map(textures.map(t=>[t.id,t]));
  for(const b of batches)materials[b.material].batches.push(b.id);
  for(const m of materials)for(const id of m.textures){
    const t=byId.get(id);
    if(!t)throw Error('Unknown texture '+id+' for material '+m.id);
    t.materials.push(m.id);
  }

  const pipelines=[],shadow=new Map(),counts={shadow:0,mirror:0,main:0,identity:0,cinema:0};
  function add(i,pass,vertex,fragment=null){
    const id=pipelines.length;
    counts[pass]++;
    pipelines.push({id,pass,vertex,fragment,materials:[i]});
    materials[i].pipelines.push(id);
    return id;
  }
  // Equal vertex programs suffice for depth. Colour also requires the
  // compiler's proof that surface functions and render state agree.
  for(const [i,m] of meta.materials.entries()){
    if(!plan.shadow(m,i))continue;
    const v=m.entry.sh;
    if(!shadow.has(v))shadow.set(v,add(i,'shadow',v));
    else {
      const id=shadow.get(v);
      pipelines[id].materials.push(i);
      materials[i].pipelines.push(id);
    }
  }
  for(const [i,m] of meta.materials.entries()){
    if(!plan.main(m,i))continue;
    if(m.surfaceOf!=null){
      for(const id of materials[m.surfaceOf].pipelines)if(pipelines[id].pass!=='shadow'){
        pipelines[id].materials.push(i);
        materials[i].pipelines.push(id);
      }
      continue;
    }
    const {mv,mf,vs,fs,identity}=m.entry;
    if(plan.mirror(m))add(i,'mirror',mv,mf);
    add(i,'main',vs,fs);
    if(identity)add(i,'identity',identity,fs);
  }
  if(meta.cinema&&meta.output!=='direct')for(const i of plan.needed){
    const pass=cinemaMaterialPass(meta.materials[i],i,meta.cinema.oit);
    if(pass)add(i,'cinema',pass.vertex,pass.fragment);
  }
  return {schema:1,scope:'material-raster',counts,materials,batches,textures,pipelines};
}

// Read only the counts emitted by the actual Wasm visibility pass. A
// nonzero slot is a candidate, not proof of fragment coverage, a texture
// upload or completion of a depth, reflection or postprocessing pass.
export function rasterView(meta,i32,{width,height}){
  const {addr,words}=meta.layout.count;
  const levels=meta.lodLevels,stride=meta.batches.length*levels;
  const views=meta.output==='direct'?['main']:['main','shadow0','shadow1','shadow2'];
  if(meta.reflection)views.push('mirror');
  if(!Number.isSafeInteger(levels)||levels<1||!Number.isSafeInteger(addr)||addr<0||addr%4||
    !Number.isSafeInteger(words)||words<views.length*stride||addr/4+words>i32.length)
    throw Error('Invalid material visibility layout');
  const candidates={};
  for(const [view,key] of views.entries()){
    const rows=[],materials=new Set(),textures=new Set();
    for(const [batch,{mat}] of meta.batches.entries()){
      const first=addr/4+view*stride+batch*levels;
      for(let level=0;level<levels;level++){
        const instances=i32[first+level];
        if(!instances)continue;
        if(instances<0)throw Error('Invalid instance count');
        rows.push({batch,level,instances});
        materials.add(mat);
        if(key==='main'||key==='mirror')for(const id of meta.materials[mat].textures??[])textures.add(id);
      }
    }
    candidates[key]={rows,materials:[...materials],textures:[...textures]};
  }
  return {width,height,source:'initial-wasm-counts',candidates};
}

export function inspectRender(c,viewport,instantiate){
  const meta=c.meta;
  const result=rasterDependencies(meta);
  if(!viewport)return result;
  const size=parseViewport(viewport);
  if(meta.presentation||meta.universe||meta.imprints||meta.layoutFits){
    result.view={...size,source:'requires-host',reason:'Host layout or world initialization can affect visibility'};
    return result;
  }
  const program=instantiate(c);
  program.init();
  program.view(0,size.width,size.height);
  result.view=rasterView(meta,program.i32,size);
  return result;
}

// Return bounded context for an edit. IDs stay in the original namespace,
// including users of shared shadow entries outside the focused subset.
export function selectRender(result,{focus,compact=false}={}){
  if(focus===undefined&&!compact)return result;
  const {schema,scope,counts,materials,batches,textures,pipelines,view}=result;
  const totals={materials:materials.length,batches:batches.length,textures:textures.length,pipelines:pipelines.length};
  const selected={schema,scope,counts,totals};
  let material;
  if(focus!==undefined){
    const numeric=/^(0|[1-9]\d*)$/.test(focus);
    const matches=materials.filter(m=>numeric?m.id===Number(focus):m.name===focus);
    if(!matches.length)throw Error('Unknown material '+focus);
    if(matches.length!==1)throw Error('Ambiguous material '+focus+'. Use an id from '+matches.map(m=>m.id).join(', '));
    material=selected.material=matches[0];
    selected.batches=material.batches.map(i=>batches[i]);
    selected.pipelines=material.pipelines.map(i=>pipelines[i]);
    selected.textures=textures.filter(t=>material.textures.includes(t.id));
  }
  if(view?.candidates){
    const candidates={};
    for(const [name,v] of Object.entries(view.candidates)){
      if(material)candidates[name]=v.rows.filter(row=>batches[row.batch].material===material.id);
      else candidates[name]={slots:v.rows.length,materials:v.materials.length,textures:v.textures.length};
    }
    selected.view={...view,candidates};
  }else if(view)selected.view=view;
  return selected;
}
