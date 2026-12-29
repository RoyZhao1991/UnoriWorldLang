// Independent off-axis geometry, continuous subpixel coverage, full-frame vs
// public gradeRect calls on a fresh and an already-drawn swapchain image.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {get,dir} from './gate.mjs';
const [action='build',tag='boundary']=process.argv.slice(2);
assert.ok(['build','record','audit'].includes(action)&&/^[a-z0-9-]+$/.test(tag));
const {openPages,digest}=await get('ref','scatter-beam');
const {observe}=await get('ref','orbit-peer/observe');
const source=`use s from "std/stock"
program "Layers" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {curve:"reinhard"}
state x:f32=0.0
uniform coverage:f32=0.0
on tick(_dt){x+=0.125}
material Front two_sided {surface(f){
  return Surface{normal:f.normal,albedo:vec3(0.4,0.14,0.04),rough:0.5,
    glow:vec3(3.5,0.28,0.07),opacity:coverage}
}}
sky(d){return vec3(0.02,0.04,0.09)*(1.0+0.5*d.y)}
on view(_alpha){
  coverage=x
  camera{eye:vec3(0.0,0.0,2.5),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(0.3,0.4,1.0),color:vec3(0.38,0.45,0.76),ambient:0.12}
  grade{bloom:0.0,vignette:0.0}
  draw s.Block with Front at transform(vec3(0.1,0.0,0.10),NO_ROTATION,vec3(1.12,0.9,0.2))
}`;
const pages={},header={source:digest(source)};
for(const key of ['ref','test']){
  const {compile}=await get(key,'../src/compile');
  const {webPage}=await get(key,'../src/web');
  const {validate}=await get(key,'../verify/index');
  const {ROOT,overlay}=await get(key,'util');
  const entry=join(ROOT,'tests/relief-pass/boundary.wl');
  const c=compile(entry,{readFile:overlay({[entry]:source}),portable:true,verify:validate});
  assert.deepEqual(c.diags.json(),[]);
  assert.ok(c.proof.ok&&!c.meta.transparent);
  assert.match(c.wgsl,/@builtin\(sample_mask\)/);
  const page=webPage(c);
  assert.equal(page.includes('const opaqueGrade='),key==='test');
  pages[key]=page.replace('<head>','<head><script>('+observe+')()</script>');
  header[key]={page:digest(pages[key]),wasm:digest(c.wasm)};
}
assert.equal(header.ref.wasm,header.test.wasm);
async function frame(kind){
  const r=wl.renderer;
  const canvas=document.querySelector('canvas');
  const ctx=canvas.getContext('webgpu');
  const old=r.frame;
  const x0=32,y0=24,w=120,h=100;
  let called=0;
  if(kind==='paired'){
    wl.step(1);
    if(!wl.frame(0))throw Error('Expected complete draw');
  }
  if(kind!=='full')r.frame=function(...args){
    called++;
    args[3]=[x0,y0,w,h];
    return old.apply(this,args);
  };
  try{
    wl.step(1);
    if(!wl.frame(0))throw Error('Expected visible change');
    if(kind!=='full'&&!called)throw Error('Partial draw did not reach renderer');
    const shot=await readOrbit(r.device,canvas.width,canvas.height);
    let notSolid=0,inside=0;
    for(let i=3;i<orbitPixels.rgba.length;i+=4){
      if(orbitPixels.rgba[i]===255)continue;
      notSolid++;
      const p=i>>2,x=p%canvas.width,y=Math.floor(p/canvas.width);
      if(x>=x0&&x<x0+w&&y>=y0&&y<y0+h)inside++;
    }
    return {kind,alpha:ctx.getConfiguration().alphaMode,notSolid,inside,hash:wl.hash(),
      hdr:shot.hdr,rgba:shot.rgba,errors:r.errors};
  }finally{r.frame=old;}
}
header.draw=digest(frame.toString());
const path=join(dir,tag+'.json');
if(action==='record'){
  assert.ok(!existsSync(path));
  const data={header};
  await openPages(320,pages,async open=>{
    for(const key of ['ref','test']){
      data[key]=await open(key,async p=>{
        const rows=[];
        for(const k of ['full','full','full','full','fresh','paired','full']){
          rows.push(await p.ev('('+frame+')('+JSON.stringify(k)+')'));
        }
        return rows;
      });
    }
  });
  writeFileSync(path,JSON.stringify(data)+'\n',{flag:'wx'});
}
if(action!=='build'){
  const data=JSON.parse(readFileSync(path));
  assert.deepEqual(data.header,header);
  let blocked=false;
  for(const [i,a] of data.ref.entries()){
    const b=data.test[i];
    assert.equal(a.kind,b.kind);
    assert.deepEqual(a.errors,[]);assert.deepEqual(b.errors,[]);
    assert.equal(a.hash,b.hash);
    assert.equal(a.hdr,b.hdr);
    assert.equal(a.alpha,'opaque');assert.equal(b.alpha,'premultiplied');
    const equal=a.rgba===b.rgba;
    console.log(i,a.kind,'same',equal,'alpha <255',a.notSolid,b.notSolid,'inside',a.inside,b.inside);
    if(a.kind==='full'){assert.ok(equal);assert.equal(b.notSolid,0);}
    if(!equal||b.notSolid)blocked=true;
  }
  console.log('partial support',blocked?'blocked':'observed equal');
}else console.log('boundary compiled',header.ref.wasm);
