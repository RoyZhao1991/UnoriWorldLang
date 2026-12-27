import {quat} from 'gl-matrix';

export function obj({pos,nrm,uv,idx}) {
  const rows=[];
  function attr(name,values,n) {
    for(let j=0;j<values.length;j+=n) rows.push(name+' '+values.slice(j,j+n).join(' '));
  }
  attr('v',pos,3);
  if(uv) attr('vt',uv,2);
  if(nrm) attr('vn',nrm,3);
  const corner=i=>nrm?`${i}/${uv?i:''}/${i}`:uv?`${i}/${i}`:i;
  for(let j=0;j<idx.length;j+=3)
    rows.push('f '+idx.slice(j,j+3).map(i=>corner(i+1)).join(' '));
  return rows.join('\n')+'\n';
}

function f(x) {
  if(!Number.isFinite(Math.fround(x))) throw Error('non-finite value');
  const s=Number(x.toPrecision(9)).toString();
  return /[.e]/.test(s)?s:s+'.0';
}
const v=a=>Array.isArray(a)?`vec${a.length}(${a.map(f)})`:f(a);
const q=a=>`quat(${a.map(f)})`;
const inv=q=>quat.conjugate([],q);

function track({path,times,values,mode},i) {
  const rotation=path==='rotation', type=rotation?'vec4':path==='weights'?'f32':'vec3';
  const key='times'+i, data='data'+i, n=times.length;
  const cast=x=>rotation?`quat(${x}.xyz,${x}.w)`:x;
  const code=[`const ${key}:[f32;${n}]=[${times.map(f)}]`,
    `const ${data}:[${type};${values.length}]=[${values.map(v)}]`,
    `fn sample${i}(t:f32)->${rotation?'quat':type}{`,
    `  var lo=0
  var hi=${n}
  for _k in 0..${Math.ceil(Math.log2(n))+1}{
    let mid=(lo+hi)/2
    if t>=${key}[mid]{lo=mid}else{hi=mid}
  }`];
  if(mode==='STEP'||n===1) code.push(`  return ${cast(data+(mode==='CUBICSPLINE'?'[1]':'[lo]'))}`);
  else {
    code.push(`  let next=min(lo+1,${n-1})
  let dt=max(0.0000001,${key}[next]-${key}[lo])
  let u=clamp((t-${key}[lo])/dt,0.0,1.0)`);
    if(mode==='CUBICSPLINE') {
      code.push(`  let a=u*u
  let b=a*u
  let value=${data}[lo*3+1]*(2.0*b-3.0*a+1.0)+${data}[lo*3+2]*(dt*(b-2.0*a+u))+${data}[next*3+1]*(3.0*a-2.0*b)+${data}[next*3]*(dt*(b-a))
  return ${rotation?'quat_normalize('+cast('value')+')':'value'}`);
    } else code.push(`  return ${rotation?'slerp':'mix'}(${cast(data+'[lo]')},${cast(data+'[next]')},u)`);
  }
  return code.join('\n')+'\n}';
}

function material(m,i) {
  const maps=m.maps??{}, tex=k=>`sample2d(Image${maps[k]},f.uv)`;
  const blend=['BLEND','MASK'].includes(m.alpha);
  return `input color${i}:vec4=${v(m.base??[.25,.5,.86,1])}
input finish${i}:vec2=${v([m.rough??.36,m.metal??.48])}
uniform rm${i}:vec2=vec2(0.0)
material Material${i}${m.display?' display':''}${blend?' blend':''}${m.two?' two_sided':''}{
  surface(f){
    let base=f.tint${maps.BaseColor!==undefined?'*'+tex('BaseColor'):''}
    let channels=rm${i}${maps.MetallicRoughness!==undefined?'*'+tex('MetallicRoughness')+'.yz':''}
    let n=${maps.Normal!==undefined?`tangent_normal(f,f.uv,${tex('Normal')}.xy,${f(m.normal)})`:'f.normal'}
    let glow=${v(m.glow??[0,0,0])}${maps.Emissive!==undefined?'*'+tex('Emissive')+'.xyz':''}
    let ao=${maps.Occlusion!==undefined?`mix(1.0,${tex('Occlusion')}.x,${f(m.ao)})`:'1.0'}
    return Surface{normal:n,albedo:base.xyz,rough:channels.x,metal:channels.y,glow:glow,ao:ao,opacity:${m.alpha==='MASK'?`if base.w>=${f(m.cutoff)}{1.0}else{0.0}`:blend?'base.w':'1.0'}}
  }
}`;
}

export function emit(ctx) {
  const {nodes,meshes,draws,clips,materials,images,low,high}=ctx;
  const center=low.map((x,i)=>(x+high[i])/2), radius=Math.max(.001,Math.hypot(...low.map((x,i)=>center[i]-x)));
  const source=['// Generated WorldLang. See manifest.json for source names and parent IDs.',
    'program "WorldLang / Imported asset" {tick_rate:60hz,frame_ms:16.6}'];
  const update=[],view=[],tracks=clips.flatMap(c=>c.tracks);
  function sample(node,path,fallback,lane=0) {
    return tracks.reduceRight((expr,t,i)=>node===t.node&&t.path===path&&t.lane===lane?
      `if clipId==${t.clip}{sample${i}(time)}else{${expr}}`:expr,fallback);
  }
  source.push(...tracks.map(track));
  source.push(`input animation:i32=0
input speed:f32=1.0
input seek:f32=-1.0
input motion:bool=true
state elapsed:f32=0.0
state paused:bool=false
state cycle:i32=0
state dragging:bool=false
state heading:f32=${f(ctx.flat?0:.26)}
state pitch:f32=${f(ctx.flat?0:.16)}
state zoom:f32=1.0
on key "Space" down{paused=!paused}
on key "ArrowRight" down{cycle=(cycle+1)%${Math.max(1,clips.length)};elapsed=0.0}
on pointer down(_p,_b){dragging=true}
on pointer up(_p,_b){dragging=false}
on pointer move(_p,d){if dragging{heading-=d.x*3.5;pitch=clamp(pitch+d.y*2.9,-1.5,1.5)}}
on pointer wheel(d){zoom=clamp(zoom*exp(d*0.1),0.1,3.0)}
fn axisVector(r:quat)->vec3{
  let s=if r.w<0.0{-1.0}else{1.0}
  let n=length(r.xyz)
  return r.xyz*(2.0*s*m_atan2(n,abs(r.w))/max(n,0.0000001))
}
fn adjustment(a:vec3)->quat{
  if length(a)<0.0000001{return NO_ROTATION}
  return axis_angle(a,length(a))
}`);
  if(tracks.length) {
    update.push(`let clipId=clamp((animation+cycle)%${clips.length},0,${clips.length-1})`,'var duration=1.0');
    for(const c of clips) update.push(`if clipId==${c.clip}{duration=${f(c.duration||1)}}`);
    update.push('let time=if seek>=0.0{seek}else{elapsed-duration*floor(elapsed/duration)}');
  }
  for(const [i,image] of images.entries()) source.push(`texture Image${i} from "image${i}.png" ${image.space} ${image.filter} ${image.address}`);
  source.push(...materials.map(material));
  for(const [i] of materials.entries()) view.push(`rm${i}=finish${i}`);
  for(const [i,mesh] of meshes.entries()) {
    const {rig}=mesh;
    if(!rig) {source.push(`mesh Asset${i} from "mesh${i}.obj"`);continue}
    source.push(`state pose${i}:[vec3;${rig.joints.length}]=[vec3(0.0);${rig.joints.length}]`);
    const n=rig.targets.length;
    if(n) source.push(`state shape${i}:[f32;${n}]=[0.0;${n}]`);
    source.push(`mesh Asset${i} from "mesh${i}.wlrig" pose pose${i}${n?' morph shape'+i:''}`);
  }
  const bones=new Set(meshes.flatMap(m=>(m.drivers??[]).filter(Boolean).map(d=>d.node)));
  for(const n of nodes) {
    const i=n.id;
    source.push(`input rotate${i}:vec3=vec3(0.0)`);
    if(!bones.has(i)) source.push(`input offset${i}:vec3=vec3(0.0)
input size${i}:f32=1.0`);
    source.push(`input visible${i}:bool=true
input tint${i}:vec4=vec4(1.0)
state frame${i}:Transform=Transform{}`);
    update.push(`let localRot${i}=adjustment(rotate${i})*(${sample(i,'rotation',q(n.rotation))})`,
      `frame${i}=${n.parent===null?'':'frame'+n.parent+'*'}transform((${sample(i,'translation',v(n.translation))})${bones.has(i)?'':'+offset'+i},localRot${i},(${sample(i,'scale',v(n.scale))})${bones.has(i)?'':'*max(0.0001,size'+i+')'})`);
    view.push(`let _show${i}=visible${i}${n.parent===null?'':'&&_show'+n.parent}`);
  }
  for(const {node,mesh:i,mat} of draws) {
    const mesh=meshes[i];
    let at='frame'+node;
    if(mesh.rig) {
      for(const [k,d] of mesh.drivers.entries()) if(d) {
        const n=nodes.find(n=>n.id===d.node);
        update.push(`pose${i}[${k}]=axisVector(${q(d.parentRot)}*localRot${d.node}*${q(inv(n.rotation))}*${q(inv(d.parentRot))})`);
      }
      for(const [k] of mesh.rig.targets.entries()) {
        source.push(`input morph${i}_${k}:f32=0.0`);
        update.push(`shape${i}[${k}]=morph${i}_${k}+(${sample(node,'weights',f(mesh.weights[k]??0),k)})`);
      }
      if('anchor' in mesh) {
        const a=mesh.anchor;
        if(a) {
          const r=inv(a.rotation), s=a.scale.map(x=>1/x);
          at=`frame${a.node}*transform(${q(r)}*${v(a.position.map(x=>-x))}*${v(s)},${q(r)},${v(s)})`;
        } else at='Transform{}';
        // glTF ignores the skinned mesh node's local frame. Reserve an
        // explicit post-skin transform so users can still move the part.
        source.push(`input partOffset${i}:vec3=vec3(0.0)
input partRotate${i}:vec3=vec3(0.0)`);
        at=`transform(partOffset${i},adjustment(partRotate${i}),vec3(1.0))*${at}`;
      }
    }
    view.push(`if _show${node}{draw Asset${i} with Material${mat} at ${at} tint color${mat}*tint${node}}`);
  }
  source.push(`fn updateScene(){
  ${update.join('\n  ')}
}
on start{updateScene()}
on tick(dt){
  if motion&&!paused{elapsed+=dt*speed}
  updateScene()
}
sky(d){return mix(vec3(0.022,0.036,0.062),vec3(0.11,0.16,0.23),clamp(0.4+0.6*d.y,0.0,1.0))}
on view(_a){
  let aim=${v(center)}
  let dir=vec3(sin(heading)*cos(pitch),sin(pitch),cos(heading)*cos(pitch))
  camera{eye:aim+dir*(${f(radius*3.15)}*zoom),look:aim,near:${f(radius*.002)},range:${f(radius*30)},fov:42deg}
  sun{dir:normalize(vec3(-0.4,0.76,0.63)),color:vec3(1.38,1.22,1.12),ambient:0.54,shadow_range:${f(radius*3)}}
  grade{exposure:1.1,bloom:0.03,vignette:0.16}
  ${view.join('\n  ')}
}`);
  return source.join('\n\n')+'\n';
}
