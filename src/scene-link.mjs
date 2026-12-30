// Independent program entries. The compiler owns the table of allowed
// modules. No runtime file lookup or generated application code.
import {dirname,resolve,isAbsolute,basename} from 'node:path';
import {Buffer} from 'node:buffer';
import {customSectionHeader} from './wasm.mjs';
import {CompileError} from './diag.mjs';
import {buildIdentity} from './build-identity.mjs';
import {scenePlan,unsupportedScene} from '../runtime/scene-plan.js';

export function validateSceneSpec(value,fail){
  if(!value||typeof value!=='object'||Array.isArray(value))return fail('scenes','expects {select, files}');
  for(const key of Object.keys(value))if(!['select','preload','files','budgetMB','carry'].includes(key))fail('scenes.'+key,'is unknown');
  if(Object.hasOwn(value,'budgetMB')&&(!Number.isFinite(value.budgetMB)||value.budgetMB<1||value.budgetMB>16384))
    fail('scenes.budgetMB','expects a combined budget between 1 and 16384 MiB');
  if(typeof value.select!=='string'||!value.select)fail('scenes.select','expects an output port name');
  if('preload' in value&&(typeof value.preload!=='string'||!value.preload||value.preload===value.select))
    fail('scenes.preload','expects an output name distinct from scenes.select');
  if('carry' in value){
    if(!Array.isArray(value.carry)||!value.carry.length)
      return fail('scenes.carry','expects a nonempty array of output names');
    const seen=new Set();
    for(const [i,name] of value.carry.entries()){
      if(typeof name!=='string'||!name)return fail('scenes.carry.'+i,'expects an output name');
      if(name===value.select||name===value.preload)return fail('scenes.carry.'+i,'cannot carry a selector or preload hint');
      if(seen.has(name))return fail('scenes.carry.'+i,'duplicate output '+name);
      seen.add(name);
    }
  }
  if(!Array.isArray(value.files)||!value.files.length)return fail('scenes.files','expects a nonempty array of .wl entry paths');
  value.files.forEach((path,i)=>{
    if(typeof path!=='string'||!path.endsWith('.wl')||isAbsolute(path)||path.startsWith('std/')||
      /[\0\\?#]|^[a-z][\w+.-]*:/i.test(path))fail('scenes.files.'+i,'expects a relative local .wl program path');
  });
}
export function sceneBoundary(main,options,selector,ports,diags,constant,handlers){
  const spec=options.universe?.scenes,decl=main.decls.find(d=>d.k==='universe');
  const point=decl?.sp??[main.file,0,1];
  const error=(where,msg,advice)=>diags.error('E0493',where??point,msg,advice);
  if(selector!==undefined&&spec){
    error(decl.spans.get('scenes'),'nested scene tables are not supported','list each program once in the root universe');
    return;
  }
  if(!options.universe||options.universe.adaptive!==false)
    error(decl?.spans.get('adaptive'),'shared scene entries currently require universe {adaptive:false}');
  const {select,preload,carry}=selector??spec??{};
  if(!select)return;
  if(carry){
    const byName=new Map(ports.map(p=>[p.name,p]));
    options.sceneCarry=[];
    for(const [i,name] of carry.entries()){
      const p=byName.get(name),expected=selector?.types?.[i];
      const where=p?.sp??decl?.spans.get('scenes.carry.'+i)??decl?.sp;
      if(p?.mode!=='output'||p.decl.control||p.decl.domainAttrs||p.decl.derived||
          p.decl.attrs.baked||p.decl.attrs.trace||p.decl.observe||p.state.residentStatus){
        error(where,'scenes.carry requires an ordinary output named '+name,
          'declare the same public scalar or vector output in each entry');
      }else if(expected&&p.type!==expected){
        error(where,'scenes.carry output '+name+' has type '+p.type+', expected '+expected);
      }else options.sceneCarry.push(p);
    }
  }
  if(preload){
    const port=ports.find(x=>x.name===preload);
    // Only the root must expose the hint. Leaf programs can opt in by
    // exposing the same port. Absence means no speculative preparation.
    if((spec||port)&&(port?.type!=='i32'||port.mode!=='output'||port.index!==undefined))
      error(port?.sp??decl?.spans.get('scenes.preload'),'scene preload requires a scalar output named '+preload,
        'declare output '+preload+':i32=-1');
  }
  const output=ports.find(p=>p.name===select);
  if(output?.type!=='i32'||output.mode!=='output'||output.index!==undefined){
    error(output?.sp??decl?.spans.get('scenes.select'),'scene selector requires a scalar output named '+select,'declare output '+select+':i32=-1');
    return;
  }
  if(!output.decl.e||constant(output.decl.e)!==-1)
    error(output.decl.e?.sp??output.sp,'scene selector must initially be -1','return to -1 before repeating a request');
  // The declaration is not the whole initializer. Walk the checked call
  // graph, and recheck the actual initialized value before staging a frame.
  const seen=new Set();
  function writes(fn){
    if(!fn||seen.has(fn))return;
    seen.add(fn);
    for(const access of fn.direct)
      if(access.eff==='state.write'&&access.state===output.state)return access.sp;
    for(const call of fn.calls)if(!call.internal){
      const found=writes(call.fn);
      if(found)return found;
    }
  }
  for(const {on,fn} of handlers)if(on==='start'){
    const at=writes(fn);
    if(at)error(at,'on start may overwrite the scene selector '+select,'move the request to an input or tick handler');
  }
}

// Check capabilities known before baking. The final linked image is
// checked independently against the runtime resource-owner boundary.
export function checkSceneEntry(prog,shader,diags){
  const reasons=unsupportedScene({
    ...prog,batches:prog.batches,residency:prog.residency.length,
    textures:prog.textures.length&&prog.textures.map(t=>({kind:t.file?'image':'dynamic'})),
    compute:prog.storage.length,transparent:prog.program.transparent,patches:shader.patches?.length,
    cells:shader.cells,texturePages:shader.texturePages
  });
  if(reasons.length){
    const u=prog.main.decls.find(d=>d.k==='universe');
    diags.error('E0495',u?.sp??[prog.main.file,0,1],'unsupported shared scene '+prog.program.title+' ('+reasons.join(', ')+')');
    throw new CompileError(diags);
  }
}

// Match ordinary local use resolution and preserve the caller's virtual
// readFile. Do not silently skip child checks when the root has no meshes.
export function visitScenes(prog,diags,readFile,visit){
  const {select,preload,files,carry}=prog.universe.scenes;
  const types=prog.sceneCarry?.map(p=>p.type);
  const decl=prog.main.decls.find(d=>d.k==='universe');
  const entry=prog.main.path,seen=new Set([entry]),children=[];
  for(const [i,file] of files.entries()){
    const sp=decl.spans.get('scenes.files.'+i)??decl.sp;
    const path=resolve(dirname(entry),file);
    const bad=message=>{diags.error('E0494',sp,message);throw new CompileError(diags);};
    if(seen.has(path))bad(path===entry?'scene table references its own root':'duplicate scene path '+file);
    seen.add(path);
    let source;
    try{source=readFile(path);}catch{bad('cannot read scene program '+file);}
    if(typeof source!=='string')bad('cannot read scene program '+file);
    const child=visit(path,p=>p===path?source:readFile(p),{select,preload,carry,types,parentFont:prog.vectorFont},i+1);
    if(child.prog.program.aspect!==prog.program.aspect)
      bad('all scene entries currently require the same aspect ratio');
    children.push(child);
  }
  return children;
}

// Compare decoded data, including packed normal/roughness bytes. A sampler
// is owned by its renderer. Only dimensions, interpretation and mip rules
// affect the immutable texels. Source names and texture slots are local.
export function imageClasses(entries,images){
  const list=[];
  const groups=entries.map(({meta,wasm,sceneRanges},entry)=>meta.textures?.map(t=>{
    const key='world.image'+t.id;
    let data;
    if(!entry)data=images[key];
    else{
      const {begin,body,length}=sceneRanges?.get(key)??{};
      if(![begin,body,length].every(Number.isSafeInteger)||begin<8||length<1||body+length>wasm.length||
         Buffer.compare(wasm.subarray(begin,body),customSectionHeader(key,length)))return null;
      data=wasm.subarray(body,body+length);
    }
    if(t.kind!=='image'||!ArrayBuffer.isView(data)||data.byteLength!==4*t.width*t.height)return null;
    const layout=JSON.stringify([t.width,t.height,t.space,t.filter==='mipmap',!!t.moments]);
    list.push({entry,slot:t.id,layout,data});
    return null;
  }));
  const compare=(a,b)=>a.layout===b.layout?Buffer.compare(a.data,b.data):a.layout<b.layout?-1:1;
  list.sort(compare);
  // No entry is ever reused merely because the source bytes were absent.
  let group=0;
  for(let i=0;i<list.length;){
    let j=i+1;
    while(j<list.length&&!compare(list[i],list[j]))j++;
    if(j-i>1)for(let k=i;k<j;k++)groups[list[k].entry][list[k].slot]=group;
    group++;i=j;
  }
  return groups;
}

export function linkScenes(prog,meta,children,images,diags){
  const decl=prog.main.decls.find(d=>d.k==='universe');
  const rows=[],all=[{meta},...children];
  for(const [i,item] of all.entries()){
    const m=item.meta;
    const sp=decl.spans.get(i?'scenes.files.'+(i-1):'scenes')??decl.sp;
    const unsupported=unsupportedScene(m);
    if(m.aspect!==meta.aspect)unsupported.push('mismatched aspect');
    if(unsupported.length){
      diags.error('E0495',sp,'unsupported shared scene '+i+' ('+m.title+'): '+unsupported.join(', '));
      throw new CompileError(diags);
    }
    const row={id:i,file:i?prog.universe.scenes.files[i-1]:basename(prog.main.path),title:m.title};
    if(i){
      row.build=buildIdentity(item.wasm,item.inversePrograms);
      row.bytes=item.wasm.length;
      images['world.scene.'+i]=item.wasm;
    }
    rows.push(row);
  }
  const {budgetMB,preload}=prog.universe.scenes;
  const plan=scenePlan(all,{concurrent:2,bytes:budgetMB==null?undefined:Math.floor(budgetMB*1048576)});
  if(all.some(({meta})=>meta.touch))plan.touch=true;
  if(all.some(({meta})=>meta.vectorFont))plan.vectorFont=true;
  if(plan.post.images){
    const groups=imageClasses(all,images);
    for(const row of rows)if(groups[row.id]?.some(id=>id!==null))row.images=groups[row.id];
  }
  return {select:prog.universe.scenes.select,...(preload?{preload}:{}),rows,plan};
}

// Retain precise child diagnostics without invalidating the root's spans.
// A shared source can occur in more than one entry. Do not print the same
// warning each time, or join different virtual snapshots by filename alone.
export function collectSceneDiagnostics(root){
  const known=new Map(root.files.map(({path},i)=>[path,i]));
  return input=>{
    const map=input.files.map(({path,text})=>{
      const index=known.get(path);
      if(root.files[index]?.text===text)return index;
      const id=root.addFile(path,text);
      known.set(path,id);
      return id;
    });
    const remap=([file,a,b])=>[map[file],a,b];
    for(const d of input.list)
      root.add(d.sev,d.code,remap(d.sp),d.msg,d.help,
        d.notes?.map(n=>({...n,sp:remap(n.sp)})),d.suggestion);
  };
}

// Preserve complete legal notices, including intentional blank lines.
// Each entry remains independently distributable. The enclosing HTML or
// stand-alone module also receives every notice from the linked entries.
export function sceneNotices(own,extra,terms,parent){
  const complete=new Set([...own,...extra,terms]);
  if(parent)for(const notice of complete)parent.add(notice);
  return [...complete].join('\n\n');
}

// Check sites and witnesses are local to one Wasm program. A child refusal
// must never replace the root's map or be indexed against the root's sites.
export function sceneProof(root,ms,rows,children){
  const errors=[...(root.errors??[])],stats={...root.stats},entries=[];
  let ok=root.ok,keptCount=root.kept.length;
  for(const [i,entry] of children.entries()){
    const {id,file}=rows[i+1],part=entry.proof;
    if(!part)throw Error('No verification result for '+file);
    ok&&=part.ok;
    keptCount+=part.kept.length;
    ms.verify+=entry.verifyMs;
    for(const [key,n] of Object.entries(part.stats??{}))stats[key]=(stats[key]??0)+n;
    for(const {site,message,...error} of part.errors??[]){
      const s=site&&entry.meta.sites[site-1];
      const label=s?s.path+':'+s.line+':'+s.col+' '+s.msg:'';
      errors.push({...error,message:file+' '+message+(label?' ('+label+')':''),
        scene:id,localSite:site});
    }
    entries.push({id,file,proof:part,obligations:entry.obligations,meta:{sites:entry.meta.sites}});
  }
  return {...root,ok,errors,stats,entries,keptCount};
}

export function requireVerification(proof,output){
  if(proof?.ok)return;
  const why=proof?.entries?proof.errors.map(e=>e.message+(e.witness?'\n  witness: '+e.witness:'')):[];
  throw Error(['Verification failed. No '+output+' written.',...why].join('\n'));
}
