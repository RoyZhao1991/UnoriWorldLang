import {NodeIO} from '@gltf-transform/core';
import {vec3,mat3,mat4,quat} from 'gl-matrix';
import {dirname,resolve,sep} from 'node:path';
import {realpath} from 'node:fs/promises';
import {audit} from './solid.mjs';

const elem=(accessor,index)=>accessor.getElement(index,[]);
const identity=()=>Array.from(mat4.create());
const equal=(a,b)=>a.every((x,i)=>Math.abs(x-b[i])<1e-5*Math.max(1,Math.abs(x),Math.abs(b[i])));
const uniform=v=>equal(v,[v[0],v[0],v[0]]);
const transform=(p,m)=>vec3.transformMat4([],p,m);
const rotation=node=>Array.from(node?.getWorldRotation()??[0,0,0,1]);
const pathOf=node=>node?[...pathOf(node.getParentNode()),node]:[];

class LocalIO extends NodeIO {
  async readURI(uri,type) {
    const file=await realpath(resolve(uri));
    if(!file.startsWith(this.base+sep)) throw Error('resource outside input directory: '+uri);
    return super.readURI(file,type);
  }
}

function motion(anim,clip,id) {
  const tracks=[];
  let duration=0;
  for(const channel of anim.listChannels()) {
    const node=channel.getTargetNode(), path=channel.getTargetPath(), s=channel.getSampler();
    if(!node||!s||!['translation','scale','rotation','weights'].includes(path)) throw Error('invalid animation channel');
    const times=Array.from(s.getInput().getArray()), mode=s.getInterpolation(), output=s.getOutput();
    if(!['STEP','LINEAR','CUBICSPLINE'].includes(mode)) throw Error('unsupported interpolation '+mode);
    if(!times.length||times.some((v,i)=>!Number.isFinite(v)||v<0||(i&&times[i-1]>=v))) throw Error('invalid animation times');
    const width=path==='weights'?node.getMesh()?.listPrimitives()[0]?.listTargets().length:1;
    const count=times.length*(mode==='CUBICSPLINE'?3:1);
    if(!width||output.getCount()!==count*width||output.getElementSize()!==({translation:3,scale:3,rotation:4,weights:1})[path])
      throw Error('bad animation sampler size');
    for(let lane=0;lane<width;lane++) {
      const values=Array.from({length:count},(_,i)=>path==='weights'?output.getScalar(i*width+lane):elem(output,i));
      tracks.push({clip,node:id(node),path,mode,lane,times,values});
    }
    duration=Math.max(duration,times.at(-1));
  }
  return {clip,duration,name:anim.getName(),tracks};
}

function material(src,ctx) {
  const maps={};
  for (const [slot,space] of [['BaseColor','srgb'],['MetallicRoughness','linear'],['Emissive','srgb'],['Normal','linear'],['Occlusion','linear']]) {
    const texture=src['get'+slot+'Texture']();
    if(!texture) continue;
    const info=src['get'+slot+'TextureInfo']();
    if(info.getTexCoord()!==0) throw Error('material requires a UV set other than TEXCOORD_0');
    const wrap=info.getWrapS();
    if(wrap!==info.getWrapT()||![10497,33071].includes(wrap)) throw Error('mixed or mirrored wrapping requires baking');
    const address=wrap===10497?'repeat':'clamp';
    const filter=info.getMagFilter()===9728?'nearest':info.getMinFilter()===9729?'smooth':'mipmap';
    let i=ctx.images.findIndex(x=>x.texture===texture&&x.space===space&&x.filter===filter&&x.address===address);
    if(i===-1) i=ctx.images.push({texture,data:texture.getImage(),space,address,filter,name:texture.getName()})-1;
    maps[slot]=i;
  }
  return {name:src.getName(),base:src.getBaseColorFactor(),rough:src.getRoughnessFactor(),metal:src.getMetallicFactor(),
    glow:src.getEmissiveFactor(),alpha:src.getAlphaMode(),cutoff:src.getAlphaCutoff(),two:src.getDoubleSided(),
    normal:src.getNormalScale(),ao:src.getOcclusionStrength(),maps};
}

// Use model-space, parent-relative rotation deltas, as required by wlrig-1.
// Include non-weighted intermediate nodes so a rotating spacer keeps its pivot.
function skinInfo(skin,ctx) {
  const bones=skin.listJoints(), bind=skin.getInverseBindMatrices();
  const paths=bones.map(pathOf);
  if(!paths.length||bind&&bind.getCount()!==paths.length) throw Error('skin has missing inverse binds or joints');
  const common=paths[0].filter((p,i)=>paths.every(a=>a[i]===p)).at(-1);
  const sorted=[...new Set(paths.flatMap(p=>p.slice(common?p.indexOf(common):0)))];
  const joints=sorted.map((node,i)=>{
    if(!uniform(node.getWorldScale())) throw Error('nonuniform bind scale on joint '+ctx.id(node));
    const parent=sorted.indexOf(node.getParentNode());
    if(node!==common) {
      const unsupported=ctx.clips.flatMap(c=>c.tracks).filter(t=>t.node===ctx.id(node)&&['translation','scale'].includes(t.path));
      if(unsupported.length) throw Error('wlrig-1 requires rigid joint offsets, bake non-root '+unsupported[0].path+' on node '+ctx.id(node));
    }
    return {name:'J'+i+'_'+node.getName(),parent,pivot:Array.from(node.getWorldTranslation())};
  });
  // A single rigid rest map must bring the mesh into every joint's rest frame.
  const maps=bones.map((b,i)=>mat4.multiply([],b.getWorldMatrix(),bind?elem(bind,i):identity()));
  if(!maps.every(k=>equal(k,maps[0]))) throw Error('bind pose differs from default joint transforms; re-export in bind pose');
  if(!(mat4.determinant(maps[0])>0)) throw Error('singular or reflected bind map');
  return {joints,order:bones.map(b=>sorted.indexOf(b)),matrix:maps[0],
    drivers:sorted.map(node=>node===common?null:{node:ctx.id(node),parentRot:rotation(node.getParentNode())}),
    anchor:common?{node:ctx.id(common),rotation:rotation(common),scale:Array.from(common.getWorldScale()),position:Array.from(common.getWorldTranslation())}:null};
}

function influences(p,i,skin) {
  const out=new Map();
  for(const name of p.listSemantics().filter(s=>s.startsWith('JOINTS_'))) {
    const weights=p.getAttribute(name.replace('JOINTS_','WEIGHTS_'));
    if (!weights) throw Error('missing skin weights');
    const joint=elem(p.getAttribute(name),i);
    for(const [k,w] of elem(weights,i).entries()) {
      const j=skin.order[joint[k]];
      if(j===undefined||!Number.isFinite(w)||w<0) throw Error('invalid joint index or weight');
      if(w>0) out.set(j,(out.get(j)??0)+w);
    }
  }
  const sum=[...out.values()].reduce((a,b)=>a+b,0);
  if(!sum||Math.abs(1-sum)>.02) throw Error('skin weights do not sum to one');
  return Array.from(out,([j,w])=>[j,w/sum]);
}

function primitive(node,p,ctx) {
  const attr=k=>p.getAttribute(k), position=attr('POSITION'), normal=attr('NORMAL'), tex=attr('TEXCOORD_0');
  if(!position||position.getElementSize()!==3) throw Error('missing vec3 POSITION');
  if(p.listAttributes().some(a=>a.getCount()!==position.getCount())) throw Error('attribute length mismatch');
  if(normal&&normal.getElementSize()!==3||tex&&tex.getElementSize()!==2) throw Error('invalid NORMAL or TEXCOORD_0');
  for(const name of p.listSemantics()) if(!/^(POSITION|NORMAL|TEXCOORD_0|JOINTS_\d+|WEIGHTS_\d+)$/.test(name)) ctx.warn('unused vertex channel '+name);
  if(!tex&&['BaseColor','MetallicRoughness','Normal','Occlusion','Emissive'].some(k=>p.getMaterial()?.['get'+k+'Texture']()))
    throw Error('textured primitive has no TEXCOORD_0');
  const indices=p.getIndices(), source=indices?Array.from(indices.getArray()):Array.from({length:position.getCount()},(_,i)=>i);
  const idx=[];
  if(p.getMode()===4) { for(const i of source) idx.push(i); }
  else if([5,6].includes(p.getMode())) for(let i=2;i<source.length;i++) {
    if(p.getMode()===6) idx.push(source[0],source[i-1],source[i]);
    else idx.push(source[i-2+i%2],source[i-1-i%2],source[i]);
  }
  else throw Error('expected TRIANGLES, TRIANGLE_STRIP or TRIANGLE_FAN');
  const skin=node.getSkin()?skinInfo(node.getSkin(),ctx):null;
  const matrix=skin?.matrix??identity(), normalMatrix=mat3.normalFromMat4([],matrix), linear=mat3.fromMat4([],matrix);
  const targets=p.listTargets().map((t,k)=>{
    if(t.getAttribute('TANGENT')) ctx.warn('tangent morph requires derivative reconstruction');
    if(t.listAttributes().some(a=>a.getCount()!==position.getCount()||a.getElementSize()!==3)) throw Error('bad morph accessor');
    return {name:'T'+k+'_'+(node.getMesh().getExtras().targetNames?.[k]??t.getName()),deltas:[]};
  });
  const pos=[],nrm=[],uv=[],weights=[],views=p.listTargets();
  let span=0;
  for(let i=0;i<position.getCount();i++) {
    const xyz=transform(elem(position,i),matrix);
    pos.push(...xyz);
    const n=normal?vec3.transformMat3([],elem(normal,i),normalMatrix):[0,0,0];
    nrm.push(...vec3.normalize([],n));
    uv.push(...(tex?elem(tex,i):[0,0]));
    if(skin||targets.length) weights.push(skin?influences(p,i,skin):[[0,1]]);
    let extent=vec3.length(xyz);
    for(const [k,t] of views.entries()) {
      const delta=(name,m)=>t.getAttribute(name)?vec3.transformMat3([],elem(t.getAttribute(name),i),m):[0,0,0];
      const d=delta('POSITION',linear), dn=delta('NORMAL',normalMatrix);
      if(d.some(Boolean)||dn.some(Boolean)) targets[k].deltas.push([i,...d,...dn]);
      extent+=vec3.length(d);
    }
    span=Math.max(span,extent);
  }
  if(!nrm.every(Number.isFinite)||!uv.every(Number.isFinite)) throw Error('non-finite vertex attribute');
  const topology=audit({pos,idx});
  if (topology.degenerate===topology.triangles) throw Error('all triangles degenerate');
  if (topology.degenerate) ctx.warn('degenerate triangles: '+topology.degenerate);
  const mesh={pos,nrm,uv,idx,topology};
  if(skin||targets.length) {
    if(!normal) {
      for(let i=0;i<idx.length;i+=3) {
        const ids=idx.slice(i,i+3), [a,b,c]=ids.map(j=>pos.slice(3*j,3*j+3));
        const tri=vec3.cross([],vec3.sub([],b,a),vec3.sub([],c,a));
        for(const j of ids) for(let k=0;k<3;k++) nrm[3*j+k]+=tri[k];
      }
      for(let i=0;i<nrm.length;i+=3) {
        const n=vec3.normalize([],nrm.slice(i,i+3));
        for(let k=0;k<3;k++) nrm[i+k]=n[k];
      }
      ctx.warn('generated smooth rig normals');
    }
    const joints=skin?.joints??[{name:'Identity',parent:-1,pivot:[0,0,0]}];
    const pad=2*(span+joints.reduce((s,j)=>s+vec3.length(j.pivot),0))+.001;
    mesh.rig={format:'wlrig-1',joints,weights,positions:pos,normals:nrm,uv,indices:idx,targets,pad};
    mesh.drivers=skin?.drivers??[];
    if(skin) mesh.anchor=skin.anchor;
    mesh.weights=node.getWeights().length?node.getWeights():node.getMesh().getWeights();
    if(mesh.weights.length&&mesh.weights.length!==targets.length) throw Error('target weight count mismatch');
  }
  return mesh;
}

export async function readGltf(file,ctx) {
  const io=new LocalIO();
  io.base=await realpath(dirname(file));
  const json=await io.readAsJSON(file);
  if(json.json.extensionsRequired?.length) throw Error('unsupported required extensions '+json.json.extensionsRequired.join(', '));
  for(const x of json.json.extensionsUsed??[]) ctx.warn('optional extension ignored '+x);
  const root=(await io.readJSON(json)).getRoot(), scene=root.getDefaultScene()??root.listScenes()[0];
  if(!scene) throw Error('no scene');
  if(root.listScenes().length>1) ctx.warn('only the default scene was imported');
  if(root.listCameras().length) ctx.warn('source cameras replaced by framing controls');
  const ids=new Map(root.listNodes().map((n,i)=>[n,i]));
  ctx.id=n=>ids.get(n);
  const active=new Set(), cache=new Map(), materials=new Map();
  ctx.clips=root.listAnimations().map((clip,i)=>motion(clip,i,ctx.id));
  ctx.copyright=json.json.asset.copyright??'';
  function visit(node,parent=null) {
    const id=ctx.id(node);
    if(active.has(id)) throw Error('repeated node in scene tree');
    active.add(id);
    const scale=node.getScale();
    if(scale.some(x=>!(x>0))) throw Error('reflected or singular node scale '+id);
    if(node.listChildren().length&&!uniform(scale)) throw Error('nonuniform parent scale would allow shear at node '+id);
    ctx.nodes.push({id,name:node.getName(),parent,translation:node.getTranslation(),rotation:node.getRotation(),scale});
    const world=node.getWorldMatrix();
    for(const p of node.getMesh()?.listPrimitives()??[]) {
      const source=p.getMaterial();
      if (!materials.has(source)) materials.set(source,ctx.materials.push(source?material(source,ctx):{base:[1,1,1,1],rough:1,metal:1})-1);
      const mat=materials.get(source);
      let mesh=cache.get(p);
      if(mesh===undefined) {
        const model=primitive(node,p,ctx);
        mesh=ctx.meshes.push(model)-1;
        if(!model.rig&&!p.getAttribute('JOINTS_0')) cache.set(p,mesh);
      }
      ctx.draws.push({node:id,mesh,mat});
      for(let i=0;i<ctx.meshes[mesh].pos.length;i+=3) {
        const model=ctx.meshes[mesh], pos=model.pos.slice(i,i+3);
        ctx.bounds(node.getSkin()?pos:transform(pos,world));
      }
    }
    for(const child of node.listChildren()) visit(child,id);
  }
  for(const node of scene.listChildren()) visit(node);
  for(const mesh of ctx.meshes) if(mesh.anchor&&!active.has(mesh.anchor.node)) throw Error('skin root outside default scene');
  for(const mesh of ctx.meshes) for(const driver of mesh.drivers??[]) {
    if(driver&&!active.has(driver.node)) throw Error('joint outside default scene');
  }
  for(const clip of ctx.clips) for(const track of clip.tracks) {
    if(!active.has(track.node)) ctx.warn('animation for node outside default scene '+track.node);
    if(track.path==='scale'&&(track.values.some(v=>!uniform(v))||track.mode==='CUBICSPLINE')) throw Error('animation may introduce nonuniform or singular parent scale');
    if(track.path==='scale'&&track.values.some(v=>v.some(x=>x<=0))) throw Error('animated scale must stay positive');
  }
}
