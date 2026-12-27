// 01-A2. Inspect the actual V01 draw records and the LOD0 triangles embedded
// in its Wasm, so a text label or a flat preview cannot pass as solid type.
import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {ROOT,build} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';

const code=compile(join(ROOT,'examples/launch/main.wl'));
const {meta}=code,mod=new WebAssembly.Module(code.wasm);
const section=name=>WebAssembly.Module.customSections(mod,'world.'+name)[0];
const vertices=new Float32Array(section('vertices'));
const Index=meta.indexFormat==='uint16'?Uint16Array:Uint32Array;
const indices=new Index(section('indices'));
const near=(a,b,eps=1e-5)=>assert.ok(Math.abs(a-b)<eps,a+' vs '+b);

function scene(){
  const p=instantiate(code);
  p.init();
  const {api}=ports(p);
  return progress=>{
    // The T control makes 星环 the solid word, including both counters of 星.
    api.write({chapter:1,progress,reverseTitle:true});
    p.tick();p.view(0,1280,720);
    const out=[];
    const n=p.i32[meta.layout.n_dyn.addr>>2];
    for(let i=0;i<n;i++){
      const a=(meta.layout.insts.addr>>2)+16*(meta.nStatic+i);
      const batch=meta.batches[p.i32[a+3]];
      if(meta.materials[batch.mat].name!=='Metal')continue;
      const row=p.f32.slice(a,a+16);
      out.push({batch,at:row.slice(0,3),q:row.slice(4,8),scale:row.slice(8,11),tint:row.slice(12)});
    }
    return out;
  };
}
function triangles(stroke){
  const {base,lods}=meta.meshes[stroke.batch.mesh], [first,count]=lods[0];
  const pts=Array.from(indices.subarray(first,first+count),i=>{
    const v=(base+i)*8;
    return [vertices[v],vertices[v+1],vertices[v+2]];
  });
  const faces=[];
  for(let i=0;i<pts.length;i+=3)faces.push(pts.slice(i,i+3));
  return faces;
}
const cross=([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x];
function rotate(q,v){
  const a=cross(q,v),b=cross(q,a);
  return Array.from(v,(x,i)=>x+2*(q[3]*a[i]+b[i]));
}
function projected(strokes){
  // Undo only the slow yaw of the whole word. The first stroke is horizontal.
  const [x,y,z,w]=strokes[0].q,inv=[-x,-y,-z,w];
  return strokes.flatMap(stroke=>triangles(stroke).map(face=>face.map(p=>{
    const d=rotate(stroke.q,p.map((v,i)=>v*stroke.scale[i]));
    return rotate(inv,d.map((v,i)=>v+stroke.at[i]));
  })));
}

// Rasterize every triangle into a perpendicular occupancy mask. Even a rear
// cap that incorrectly closes a counter leaves a mark in this projection.
function counters(faces){
  const width=258,height=152,step=.005;
  const mask=new Uint8Array(width*height);
  for(const face of faces){
    const [a,b,c]=face.map(([x,y])=>[(x+1.46)/step,(y+.06)/step]);
    const area=(u,v,x,y)=>(v[0]-u[0])*(y-u[1])-(v[1]-u[1])*(x-u[0]);
    const det=area(a,b,...c);
    if(Math.abs(det)<1e-6)continue;
    const left=Math.max(0,Math.floor(Math.min(a[0],b[0],c[0])));
    const right=Math.min(width-1,Math.ceil(Math.max(a[0],b[0],c[0])));
    const bottom=Math.max(0,Math.floor(Math.min(a[1],b[1],c[1])));
    const top=Math.min(height-1,Math.ceil(Math.max(a[1],b[1],c[1])));
    for(let j=bottom;j<=top;j++)for(let i=left;i<=right;i++){
      const x=i+.5,y=j+.5;
      if(area(a,b,x,y)*det>=0&&area(b,c,x,y)*det>=0&&area(c,a,x,y)*det>=0)mask[j*width+i]=1;
    }
  }
  const areas=[];
  for(let i=0;i<mask.length;i++){
    if(mask[i])continue;
    const queue=[i];mask[i]=1;
    let open=false;
    for(let k=0;k<queue.length;k++){
      const j=queue[k],x=j%width;
      if(x===0||x===width-1||j<width||j>=mask.length-width)open=true;
      for(const n of [j-1,j+1,j-width,j+width]){
        if(mask[n]!==0||Math.abs(n%width-x)>1)continue;
        mask[n]=1;queue.push(n);
      }
    }
    if(!open)areas.push(queue.length*step*step);
  }
  return areas.sort((a,b)=>a-b);
}

test('01-A2 metal strokes grow from the particle text and retain two through counters in 星',t=>{
  const at=scene();
  assert.equal(at(0).length,0);
  const growing=at(.33),full=at(.48);
  assert.equal(growing.length,19);assert.equal(full.length,19);
  for(let i=0;i<full.length;i++){
    assert.ok(growing[i].scale[2]>0&&growing[i].scale[2]<full[i].scale[2]);
    near(full[i].scale[2],1);
  }
  // Validate the compiled Surface(albedo,normal,rough,metal,...) coefficients
  // as well as the label attached to the material.
  const shader=new TextDecoder().decode(section('wgsl'));
  const entry=meta.materials[full[0].batch.mat].surface;
  const body=shader.slice(shader.indexOf('fn '+entry+'(')).split('}')[0];
  const args=body.match(/return S_core_Surface\(([^)]+)\)/)?.[1].split(',');
  assert.ok(args);
  near(parseFloat(args[2]),.23);
  near(parseFloat(args[3]),.87);
  const holes=counters(projected(full));
  assert.equal(holes.length,2);
  // Original stroke grid is 0.129 units per step. The central uprights
  // are 7 steps apart and horizontal strokes are 1.75 and 1.8 steps apart.
  [1.75,1.8].forEach((gap,i)=>near(holes[i],(7*.129-.094)*(gap*.129-.094),.006));
  t.diagnostic('01-A2 counter areas in scene units squared '+JSON.stringify(holes));
});

test('01-A2 solid thickness, recessed front and rear bevels and watertight edges',t=>{
  const faces=triangles(scene()(.48)[0]);
  const pts=faces.flat();
  const levels=[...new Set(pts.map(p=>p[2]))].sort((a,b)=>a-b);
  assert.equal(levels.length,4);
  near(levels[3]-levels[0],.078);
  const extent=(layer,axis)=>Math.max(...pts.filter(p=>p[2]===levels[layer]).map(p=>Math.abs(p[axis])));
  for(const [cap,shoulder] of [[0,1],[3,2]]){
    near(Math.abs(levels[cap]-levels[shoulder]),.009);
    for(const axis of [0,1])near(extent(shoulder,axis)-extent(cap,axis),.009);
    assert.ok(faces.some(face=>face.some(p=>p[2]===levels[cap])&&face.some(p=>p[2]===levels[shoulder])));
  }
  // Creases duplicate vertices, so compare positions instead of vertex IDs.
  const edges=new Map();
  for(const tri of faces)for(let i=0;i<3;i++){
    const from=tri[i].join(','),to=tri[(i+1)%3].join(',');
    assert.notEqual(from,to);
    const key=[from,to].sort().join('/');
    const hits=edges.get(key)??[];
    hits.push(from<to?1:-1);
    edges.set(key,hits);
  }
  for(const hits of edges.values())assert.deepEqual(hits.sort(),[-1,1]);
  assert.throws(()=>build(`use form from "std/form"
    mesh Broken{form.bezel(translate(vec3(0.0)),vec3(0.5,0.047,0.039),0.028,0.03,4)}`),/bevel must be smaller/);
  t.diagnostic('01-A2 local stroke z layers '+JSON.stringify(levels)+' faces '+faces.length+' welded edges '+edges.size);
});

test('01-A2 all pieces separate and restore the same geometry, counters and material',()=>{
  const at=scene(),assembled=at(.48),open=at(.72),restored=at(.98);
  assert.equal(open.length,assembled.length);
  assert.equal(restored.length,assembled.length);
  for(let i=0;i<assembled.length;i++){
    assert.ok(Math.hypot(...Array.from(open[i].at,(x,k)=>x-assembled[i].at[k]))>.1);
    assert.deepEqual(restored[i].batch,assembled[i].batch);
    assert.deepEqual(restored[i].tint,assembled[i].tint);
  }
  const before=projected(assembled),after=projected(restored);
  assert.equal(after.length,before.length);
  for(let i=0;i<before.length;i++)for(let j=0;j<3;j++)for(let k=0;k<3;k++)near(after[i][j][k],before[i][j][k]);
  assert.deepEqual(counters(after),counters(before));
  assert.deepEqual(at(.48),assembled);
});
test('01.04.04 + 05.02.04 letter drag snaps in range, detaches, falls, bounces and returns',t=>{
 const p=instantiate(code);p.init();
 const {api}=ports(p),step=n=>{for(let i=0;i<n;i++)p.tick();return api.read()};
 api.write({chapter:1,progress:.43,snapRadius:.04});
 p.pointer(1,0,0,0,0,0);
 p.pointer(0,.23/1.69,.27/1.69,.23/1.69,.27/1.69,0);
 const a=step(80);near(a.lettering[0],.25);near(a.lettering[1],.25);
 p.pointer(0,.32/1.69,.27/1.69,.09/1.69,0,0);
 const b=step(80);near(b.lettering[0],.32);near(b.lettering[1],.25);
 p.pointer(2,0,0,0,0,0);api.write({gravity:9.81,mass:5,damping:1});
 let old=b,bounce;
 for(let i=0;i<90;i++){
   const s=step(1);assert.ok(s.lettering[1]>=-.580001);
   if(old.speed[1]<0&&s.speed[1]>0&&s.lettering[1]<-.5799){bounce=[old.speed[1],s.speed[1]];break;}
   old=s;
 }
 assert.ok(bounce);api.write({gravity:0,mass:1,damping:8});
 const end=step(300);near(end.lettering[0],0);near(end.lettering[1],0);
 t.diagnostic(JSON.stringify({aligned:a.lettering,released:b.lettering,bounce,returned:end.lettering}));
});
