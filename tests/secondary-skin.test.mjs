import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {poseBank} from '../runtime/rig.js';
import {instanceRays} from '../runtime/ray-geometry.js';
import {mem,src,ROOT} from './util.mjs';

const asset=name=>readFileSync(join(ROOT,'examples',name),'utf8');
const small=asset('imported/mesh2.wlrig');
const material='material Paint{surface(f){return Surface{albedo:f.tint.xyz,normal:f.normal}}}';
const inputs='input bend:f32=0.0\ninput twist:f32=0.0\ninput amount:f32=0.0\ninput unused:f32=0.0';
const camera='camera{eye:vec3(0.0,0.0,5.0),look:vec3(0.0)}';
const close=(a,b,tol=1e-5)=>assert.ok(a.length===b.length&&a.every((x,i)=>Math.abs(x-b[i])<tol),a+' differs from '+b);
const xyz=(v,i)=>v.subarray(i*3,i*3+3);
const unit=v=>v.map(x=>x/(Math.hypot(...v)||1));
const rz=([x,y,z],a)=>[x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a),z];
const rx=([x,y,z],a)=>[x,y*Math.cos(a)-z*Math.sin(a),y*Math.sin(a)+z*Math.cos(a)];

// Record the exact bytes sent to the vertex shader without a device. The
// ordinary compiler, WL tick/view and pose solver all run without stubs.
function scene(t,code,weights,opts={}){
  const c=compile(mem,{...src(code,{'figure.wlrig':weights}),...opts});
  const p=instantiate(c),module=new WebAssembly.Module(c.wasm);
  const section=key=>WebAssembly.Module.customSections(module,'world.'+key)[0];
  const meta=JSON.parse(new TextDecoder().decode(section('meta'))),L=meta.layout;
  const sections=Object.fromEntries(['vertices','indices','skin'].map(key=>[key,section(key)]));
  const old=globalThis.GPUBufferUsage;
  globalThis.GPUBufferUsage={STORAGE:1,COPY_DST:2};
  t.after(()=>{if(old)globalThis.GPUBufferUsage=old;else delete globalThis.GPUBufferUsage;});
  const dev={createBuffer:({size})=>new Uint8Array(size),queue:{
    writeBuffer(dst,at,source,first=0,n){
      const bytes=source instanceof ArrayBuffer?new Uint8Array(source):
        new Uint8Array(source.buffer,source.byteOffset+first*source.BYTES_PER_ELEMENT,n*source.BYTES_PER_ELEMENT);
      dst.set(bytes,at);
    }
  }};
  p.init();
  const api=ports(p).api;
  const skin=poseBank(dev,meta,p.X.memory,sections.skin);
  const render=()=>{
    p.view(0,320,180);
    assert.equal(p.i32[L.stats.addr>>2],0,'all tested figures must be off camera');
  };
  render();
  const collect=(bank=skin,raw=sections)=>instanceRays(meta,raw,p.f32,p.i32,
    meta.nStatic+p.i32[L.n_dyn.addr>>2],bank);
  function advance(patch,changed,dirty){
    api.write(patch);p.tick();render();
    assert.equal(skin.update(),changed);
    assert.equal(skin.rayChanged,dirty);
    assert.deepEqual(skin.palette,new Float32Array(skin.motion.buffer));
    return collect();
  }
  return {meta,sections,skin,collect,advance};
}

const lever=`
cinema {rayMaterials:true,reflection:1.0,rayTriangles:40}
${inputs}
${material}
state other:[vec3;2]=[vec3(0.0);2]
state spare:[f32;1]=[0.0;1]
mesh Idle from "figure.wlrig" pose other morph spare
state joints:[vec3;2]=[vec3(0.0);2]
state blend:[f32;1]=[0.0;1]
mesh Lever from "figure.wlrig" pose joints morph blend
world{place Lever with Paint at translate(vec3(40.0,0.0,0.0)) radiance vec3(2.0)}
on tick(_dt){
  joints[0]=vec3(0.0,0.0,twist)
  joints[1]=vec3(bend,0.0,0.0)
  blend[0]=amount
  other[0]=vec3(unused,0.0,0.0)
}
on view(_alpha){
  ${camera}
  draw Lever with Paint at translate(vec3(80.0,0.0,0.0)) tint vec4(0.5)
}`;

for(const release of [false,true])test('off-camera imported hinge follows WL pose and shape in both ray modes, release='+release,t=>{
  const model=JSON.parse(small);
  const {meta,skin,advance,collect}=scene(t,lever,small,{release,opt:release});
  assert.ok(meta.meshes[1].rig>0&&meta.rigs[1].base>0);
  assert.throws(()=>collect(),/updated pose palette/);
  const [,initial]=advance({},true,true);
  assert.throws(()=>collect(null),/skin weights/);
  assert.throws(()=>collect(skin,{}),/skin weights/);
  advance({},false,false);
  advance({unused:.35},true,false);
  const [,extension]=advance({amount:.75},true,true);
  assert.notDeepEqual(extension.positions,initial.positions);
  const [fixed,moving]=advance({bend:1.1,twist:-.32},true,true);
  assert.deepEqual(fixed.radiance,[2,2,2]);
  assert.equal(fixed.attributes,undefined);
  assert.ok(moving.attributes instanceof Float32Array);
  assert.notDeepEqual(extension.positions,moving.positions);
  const pivot=model.joints[1].pivot[1];
  for(let j=0;j<model.positions.length/3;j++){
    const rest=model.positions.slice(3*j,3*j+3);
    const delta=model.targets[0].deltas.find(([id])=>id===j);
    let [x,y,z]=rest.map((v,i)=>v+(delta?.[1+i]??0)*.75);
    if(model.weights[j][0][0]===1){
      [x,y,z]=rx([x,y-pivot,z],1.1);
      y+=pivot;
    }
    const q=rz([x,y,z],-.32);
    close(xyz(fixed.positions,j),[q[0]+40,q[1],q[2]]);
    close(xyz(moving.positions,j),[q[0]+80,q[1],q[2]]);
    close(moving.attributes.subarray(j*8,j*8+3),rest);
    const uv=model.uv.slice(j*2,j*2+2);
    close([moving.attributes[j*8+3],moving.attributes[j*8+7]],uv);
  }
  advance({},false,false);
  const [,reset]=advance({amount:0,bend:0,twist:0},true,true);
  assert.deepEqual(reset.positions,initial.positions);
  assert.deepEqual(reset.attributes,initial.attributes);
});

test('sparse shape offsets precede skinning, including twist followers, blended cofactor normals and singular fallback',t=>{
  const rig={format:'wlrig-1',pad:3,
    positions:[0,0,0,1,0,0,0,1,0],indices:[0,1,2],
    uv:[0,0,1,0,0,1],normals:[1,0,0,0,0,1,0,1,0],
    joints:[{name:'root',parent:-1,pivot:[0,0,0]},{name:'joint',parent:0,pivot:[0,0,0]}],
    twists:[{driver:1,follow:1,gain:-.5,axis:[1,0,0]}],
    weights:[[[0,.5],[1,.5]],[[0,.2],[1,.5],[2,.3]],[[2,1]]],
    targets:[{name:'rise',deltas:[[1,.25,.4,.5,.3,.2,0],[2,0,.25,0,0,0,.25]]}]};
  const source=`cinema {rayMaterials:true,rayTriangles:1,reflection:1.0}
    ${inputs}
    ${material}
    state joints:[vec3;2]=[vec3(0.0);2]
    state blend:[f32;1]=[0.0;1]
    mesh Figure from "figure.wlrig" pose joints morph blend
    on tick(_dt){
      joints[0]=vec3(0.0,0.0,twist)
      joints[1]=vec3(bend,0.0,0.0)
      blend[0]=amount
    }
    on view(_alpha){
      ${camera}
      draw Figure with Paint at transform(vec3(40.0,0.0,0.0),NO_ROTATION,vec3(2.0,-1.5,0.4))
    }`;
  const {advance}=scene(t,source,JSON.stringify(rig));
  const tilt=.3,angle=1.5,weight=.7;
  const [o]=advance({twist:tilt,bend:angle,amount:weight},true,true);
  const scale=[2,-1.5,.4];
  for(let j=0;j<3;j++){
    const delta=rig.targets[0].deltas.find(([id])=>id===j);
    const local=rig.positions.slice(3*j,3*j+3).map((v,i)=>v+(delta?.[1+i]??0)*weight);
    const [nx,ny,nz]=rig.normals.slice(3*j,3*j+3).map((v,i)=>v+(delta?.[4+i]??0)*weight);
    // Analytic blend of rotations around X followed by one root rotation.
    let A=0,B=0;
    for(const [id,w] of rig.weights[j]){
      const phi=[0,angle,angle*.5][id];
      A+=w*Math.cos(phi);B+=w*Math.sin(phi);
    }
    const [x,y,z]=local;
    const world=rz([x,A*y-B*z,B*y+A*z],tilt).map((v,i)=>v*scale[i]+(i===0?40:0));
    const normal=rz([(A*A+B*B)*nx,A*ny-B*nz,B*ny+A*nz],tilt);
    close(xyz(o.positions,j),world);
    close(o.attributes.subarray(8*j+4,8*j+7),unit(normal.map((v,i)=>v/scale[i])));
  }
  const [singular]=advance({bend:Math.PI,twist:0,amount:0},true,true);
  close(singular.attributes.subarray(4,7),[1,0,0]);
});

test('production performer mesh changes with sparse face targets and blended skeletal motion outside the view',t=>{
  // The optional GNM export is deliberately excluded by .gitignore.
  // The included hinge and generated weighted rig above always run.
  if(!existsSync(join(ROOT,'examples/motion/performer.wlrig')))
    return t.skip('Optional local GNM performer export absent. See toolkits/gnm/README.md');
  const data=asset('motion/performer.wlrig'),rig=JSON.parse(data);
  const source=`cinema {rayMaterials:true,reflection:1.0,rayTriangles:131072}
    ${inputs}
    ${material}
    state joints:[vec3;64]=[vec3(0.0);64]
    state blend:[f32;2]=[0.0;2]
    mesh Figure from "figure.wlrig" pose joints morph blend
    on tick(_dt){
      joints[9]=vec3(0.0,0.0,bend)
      blend[0]=amount
    }
    on view(_alpha){
      ${camera}
      draw Figure with Paint at translate(vec3(40.0,0.0,0.0))
    }`;
  const {advance}=scene(t,source,data);
  const [rest]=advance({},true,true);
  assert.equal(rest.indices.length,rig.indices.length);
  const [blink]=advance({amount:.75},true,true);
  const delta=rig.targets[0].deltas.reduce((a,b)=>Math.hypot(...a.slice(1,4))>=Math.hypot(...b.slice(1,4))?a:b);
  const j=delta[0],expected=rig.positions.slice(3*j,3*j+3).map((v,i)=>v+.75*delta[i+1]+(i===0?40:0));
  close(xyz(blink.positions,j),expected);
  assert.ok(Math.hypot(...xyz(blink.positions,j).map((v,i)=>v-rest.positions[3*j+i]))>.001);
  const [moving]=advance({bend:.6},true,true);
  let changed=0;
  for(const [i,w] of rig.weights.entries()){
    if(w.length<2)continue;
    if(Math.hypot(...xyz(blink.positions,i).map((v,k)=>moving.positions[3*i+k]-v))>.001)changed++;
  }
  assert.ok(changed>0);
  assert.ok(moving.attributes.every(Number.isFinite));
  t.diagnostic(JSON.stringify({triangles:moving.indices.length/3,vertices:moving.positions.length/3,
    joints:rig.joints.length,twists:rig.twists.length,targets:rig.targets.length,changedBlendedVertices:changed}));
});
