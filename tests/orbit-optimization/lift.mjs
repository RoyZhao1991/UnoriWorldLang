// Standalone experiment on the checked WL tree. The default compiler is
// untouched. Find a finite table of pure values with per-draw dependencies.
// Cross-stage arithmetic still has to pass the exact image gate on hardware.
import assert from 'node:assert/strict';
import {customSectionHeader} from '../../src/wasm.mjs';

const children=['a','b','c','e','body','args','target','lo','hi','i','fields','value'];
function visit(node,fn){
  if(!node||typeof node!=='object')return;
  if(Array.isArray(node)){node.forEach(v=>visit(v,fn));return;}
  fn(node);
  for(const key of children)visit(node[key],fn);
}
function pure(fn){
  let ok=true,ops=0;
  visit(fn.body,e=>{
    if(!['if','return','let','name','call','block','bin','un','member','int','float','bool'].includes(e.k))ok=false;
    if(e.k==='let'&&e.mut)ok=false;
    if(e.k==='name'&&e.ref?.k!=='local')ok=false;
    if(e.k==='member'&&!e.swz)ok=false;
    if(e.k==='call'){
      if(e.call?.k==='intr'&&['sin','cos'].includes(e.f.name))ops++;
      else if(!['ctor','conv'].includes(e.call?.k))ok=false;
    }
  });
  return ok&&ops>0;
}

export function analyze({prog,meta},maxVariables=16){
  const sky=prog.sky;
  if(!sky||!meta.emptyDepth||!meta.cinema||meta.cloud||meta.batches.length||meta.materials.length)return;
  const sites=new Map(),seen=new Set();
  function search(f){
    if(seen.has(f))return;
    seen.add(f);
    visit(f.body,e=>{
      if(e.k!=='call'||e.call?.k!=='fn')return;
      const callee=e.call.fn;
      if(!sites.has(callee))sites.set(callee,[]);
      sites.get(callee).push({f,args:e.args});
      search(callee);
    });
  }
  search(sky);
  // All uses of a formal argument must resolve to the very same uniform.
  // A fragment input or a mixture of uniforms invalidates the lift.
  function origin(f,e){
    if(e?.k!=='name')return;
    if(e.ref?.k==='uniform')return e.ref;
    const j=f.params.findIndex(p=>p.v===e.ref);
    if(j<0||!sites.has(f))return;
    const values=sites.get(f).map(s=>origin(s.f,s.args[j]));
    if(values.every(v=>v===values[0]))return values[0];
  }
  const symbol=f=>'f_'+prog.fns.indexOf(f)+'_'+f.name;
  for(const f of seen){
    for(const loop of f.body.body){
      if(loop.k!=='for'||loop.lo.k!=='int'||loop.lo.v!==0||loop.hi.k!=='int')continue;
      const size=loop.hi.v;
      if(size<2||size+1>maxVariables)continue;
      const first=loop.body.body[0],expr=first?.e;
      if(first?.k!=='let'||first.mut||expr?.call?.k!=='fn'||expr.args.length!==2)continue;
      const [idx,control]=expr.args;
      if(idx.k!=='name'||idx.ref!==loop.v||control.ty.name!=='vec4')continue;
      const fn=expr.call.fn;
      if(fn.ret.name!=='vec4'||!pure(fn))continue;
      const uniform=origin(f,control);
      if(!uniform||!Number.isInteger(uniform.slot))continue;
      return {size,slot:uniform.slot,symbol:symbol(fn),caller:symbol(f),
        index:'v_'+idx.name,argument:'v_'+control.name,local:'v_'+first.name};
    }
  }
}

// The backend adapter below describes only the compiler's fullscreen ABI.
// Refuse to lower an unrecognized layout or an ambiguous lowered call.
// No formula is copied, parsed or reimplemented.
function once(code,needle,repl){
  const at=code.indexOf(needle);
  assert.ok(at>=0&&code.lastIndexOf(needle)===at,'Unknown WGSL ABI: '+needle);
  return code.slice(0,at)+repl+code.slice(at+needle.length);
}
function shader(code,plan){
  const {size,slot,symbol,index,argument,local}=plan;
  const channels=Array.from({length:size},(_,i)=>i);
  const full='struct Full { @builtin(position) pos: vec4f, @location(0) uv: vec2f';
  const call='let '+local+': vec4f = '+symbol+'('+index+', '+argument+');';
  const output='return Full(';
  const inputs='@fragment fn sky_fs(i: Full) -> @location(0) vec4f {';
  const loc=i=>'wl_flat_'+i;
  const arr='array<vec4f,'+size+'>';
  const vals=channels.map(i=>'wl_tmp['+i+']');
  code=once(code,call,'let '+local+': vec4f = wl_table['+index+'];');
  code=once(code,full+' }','var<private> wl_table:'+arr+';\n'+full+
    channels.map(i=>', @location('+(i+1)+') @interpolate(flat) '+loc(i)+':vec4f').join('')+' }');
  const start=code.indexOf(output),end=code.indexOf(');',start);
  assert.ok(start>0&&end>start);
  const vertex='var wl_tmp:'+arr+'; for(var j=0i;j<'+size+'i;j++){wl_tmp[j]='+symbol+'(j,U['+slot+']);} ';
  code=once(code,code.slice(start,end+2),vertex+code.slice(start,end)+', '+vals.join(', ')+');');
  code=once(code,inputs,inputs+channels.map(i=>'wl_table['+i+']=i.'+loc(i)+';').join(''));
  // Every other entry consuming this struct must see the lifted values,
  // including environment evaluation if the backend compiles that entry.
  const env='@fragment fn env_fs(i: Full) -> @location(0) vec4f {';
  if(code.includes(env))code=once(code,env,env+channels.map(i=>'wl_table['+i+']=i.'+loc(i)+';').join(''));
  return code;
}

export function withShader(c,wgsl){
  const name='world.wgsl';
  const section=text=>{
    const data=Buffer.from(text);
    return Buffer.concat([Buffer.from(customSectionHeader(name,data.length)),data]);
  };
  const original=Buffer.from(c.wasm),part=section(c.wgsl);
  const start=original.indexOf(part);
  assert.ok(start>0&&start===original.lastIndexOf(part));
  const wasm=new Uint8Array(Buffer.concat([original.subarray(0,start),section(wgsl),original.subarray(start+part.length)]));
  assert.ok(WebAssembly.validate(wasm));
  const sections=WebAssembly.Module.customSections(new WebAssembly.Module(wasm),name);
  assert.equal(sections.length,1);
  assert.equal(Buffer.from(sections[0]).toString(),wgsl);
  return {...c,wasm,wgsl};
}

export function lift(c,maxVariables){
  const plan=analyze(c,maxVariables);
  if(!plan)return {compiled:c};
  return {compiled:withShader(c,shader(c.wgsl,plan)),plan};
}
