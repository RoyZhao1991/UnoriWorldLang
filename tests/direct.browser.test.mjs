import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {launch,stats,diff} from './browser.mjs';
import {mem,src} from './util.mjs';

const scene=`use form from "std/form"
program "Direct" {transparent:true}
uniform shift:f32=0.0
uniform colour:vec3=vec3(0.0)
mesh Tile {form.box(vec3(0.0),vec3(1.0),NO_ROTATION);displaced(0.4,0.02)}
mesh Overlay {form.box(vec3(0.0),vec3(1.0),NO_ROTATION)}
mesh Side {form.box(vec3(0.0),vec3(1.0),NO_ROTATION);displaced(0.2,0.01)}
fn wave(v:Vertex)->vec3 {return vec3(0.0,v.local.x*v.tint.x*shift,0.0)}
fn offset(v:Vertex)->vec3 {return v.normal*0.06}
material Dye display {
  displace(v){return wave(v)}
  surface(f){return Surface{normal:f.normal,albedo:colour}}
}
material Film display blend {
  surface(f){return Surface{normal:f.normal,albedo:#df8e35,opacity:0.35+shift}}
}
material Detail display {
  displace(v){return offset(v)}
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.2,0.9,0.5)}}
}
world {
  place Side with Detail at Transform{pos:vec3(-1.42,0.0,0.0),scale:vec3(0.36)}
  place Overlay with Film at Transform{pos:vec3(0.7,0.1,1.0),scale:vec3(0.82,0.37,0.05)}
}
on view(a){
  camera {eye:vec3(a-0.4,0.9,4.8),look:vec3(0.0)}
  colour=vec3(0.03+a*0.2,0.7-a*0.4,0.95)
  shift=0.3*a
  draw Tile with Dye at transform(vec3(0.0),yaw(a),vec3(0.68,0.75,0.41)) tint vec4(0.9,0.2,0.1,1.0)
}`;

const bars=`use s from "std/stock"
material Band display {surface(f){return Surface{albedo:#598ec4,normal:f.normal}}}
on view(a){
  camera{eye:vec3(0.0,0.0,5.0),look:vec3(0.0)}
  let n=if a>0.5 {18} else {14}
  for i in 0..n {
    let x=f32(i)*0.33-2.8
    let size=0.5+a*0.6+0.25*sin(f32(i))
    if i%3==2 {
      draw s.Block with Band at Transform{pos:vec3(100.0,0.0,0.0),scale:vec3(0.12,size,0.2)}
    } else {
      draw s.Block with Band at Transform{pos:vec3(x,0.0,0.0),scale:vec3(0.12,size,0.2)}
    }
  }
}`;

const cards=`use s from "std/form"
mesh Plate {s.box(vec3(0.0),vec3(1.0),NO_ROTATION);displaced(2.0,0.01)}
uniform shift:f32=0.0
material Card display {
  displace(v){return vec3(0.0,shift*(v.tint.x+v.tint.y)*0.28,0.0)}
  surface(f){return Surface{albedo:vec3(0.4,0.6,0.9),normal:f.normal}}
}
world {
  for i in 0..160 {
    let x=f32(i%20)*0.52-5.0
    let y=f32(i/20)*0.34-1.25
    place Plate with Card at Transform{pos:vec3(x,y,0.0),scale:vec3(0.18,0.12,0.05)} tint vec4(x,y,0.0,1.0)
  }
}
on view(a){
  shift=a
  camera{eye:vec3(a,0.0,5.0),look:vec3(a,0.0,0.0)}
}`;
const gradients=cards.replace('mesh Plate','program "Tint" {transparent:true}\nmesh Plate').replace('material Card display','material Card display blend')
  .replace('surface(f){return Surface{albedo:vec3(0.4,0.6,0.9),normal:f.normal}}',`
    varying(v){
      let red=v.world.y*0.13+0.5
      let alpha=v.local.y*0.28+0.65
      return vec4(red,v.tint.x*0.05+0.33,shift*0.7+0.2,alpha)
    }
    surface(f){return Surface{albedo:f.attr.xyz,opacity:f.attr.w,normal:f.normal}}`);
const opaqueGradients=gradients.replace('Card display blend','Card display');
const varyingBars=bars.replace('surface(f){return Surface{albedo:#598ec4,normal:f.normal}}',`
  varying(v){return vec4(v.tint.x,0.5+v.local.y*0.45,0.75,1.0)}
  surface(f){return Surface{albedo:f.attr.xyz,normal:f.normal}}`)
  .replace('scale:vec3(0.12,size,0.2)}\n    }\n','scale:vec3(0.12,size,0.2)} tint vec4(size,1.0,1.0,1.0)\n    }\n');
for(const [label,code] of [['baked aliases and displacement',cards],['post-displacement colour and partial opacity',gradients],['opaque post-displacement colour',opaqueGradients],['dynamic varying with live tint',varyingBars],['blending, uniforms, movement and rotation',scene],['changing instance counts, culling and columns',bars]])
test('optimized display matches unoptimized RGBA with '+label,async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-direct-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:320,height:192});
  t.after(()=>b.close());
  const reference=[];
  for(const opt of [false,true]){
    const c=compile(mem,{...src(code),opt,portable:true});
    assert.equal(c.meta.output,'direct');
    assert.deepEqual(c.meta.materials.filter(m=>m.positionOnly).map(m=>m.name),opt&&code!==gradients?([cards,opaqueGradients].includes(code)?['Card']:[bars,varyingBars].includes(code)?['Band']:['Dye','Film']):[]);
    if([cards,opaqueGradients].includes(code)&&opt)assert.deepEqual(c.meta.layout.staticFields,[0,1]);
    assert.equal(!!c.meta.layout.columns,opt&&[bars,varyingBars].includes(code));
    if(opt&&code===varyingBars)assert.deepEqual(c.report.direct.transformColumns,['pos.x','scale.y','tint.x']);
    const path=join(dir,opt?'optimized.html':'reference.html');
    writeFileSync(path,webPage(c));
    const page=await b.page(pathToFileURL(path).href+'?manual=1&size=320x192');
    try{
      await page.ready();
      await page.settle();
      assert.equal(await page.ev('wl.renderer.gpuSampleInterval'),64);
      assert.equal(await page.ev("document.querySelector('canvas').getContext('webgpu').getConfiguration().alphaMode"),'premultiplied');
      for(let i=0;i<12;i++){
        const pixels=await page.pixels((i*7%12)/12);
        if(!opt){
          assert.ok(stats(pixels).std>10);
          if(code===scene)assert.ok(pixels.some((x,k)=>k%4===3 && x>0 && x<255),'visible partial alpha');
          reference.push(pixels);
        }else{
          assert.ok(pixels.equals(reference[i]),'RGBA mismatch at sample '+i);
        }
      }
      assert.deepEqual(await page.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
      assert.deepEqual(page.errors(),[]);
    }finally{await page.close();}
  }
  assert.ok(diff(reference[0],reference.at(-1)).pctOver16>1,'visible animation');
});

// The fourth lane previously exposed a one-code interpolation difference in
// blended cards. Check it as colour too, at clipping boundaries and oblique
// angles. Change only the varying specialization in this comparison.
test('opaque swizzles preserve every colour code including the fourth lane at near clipping',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-varying-clip-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:320,height:192});
  t.after(()=>b.close());
  for(const swizzle of ['www','wzy']){
    const code=opaqueGradients.replace('f.attr.xyz','f.attr.'+swizzle)
      .replace('eye:vec3(a,0.0,5.0),look:vec3(a,0.0,0.0)','eye:vec3(1.3+a,0.6,5.0),look:vec3(a,0.0,0.0),near:5.12');
    const images=[];
    for(const varyingDirect of [false,true]){
      const c=compile(mem,{...src(code),opt:true,portable:true,varyingDirect});
      assert.equal(!!c.meta.materials[0].positionOnly,varyingDirect);
      const path=join(dir,swizzle+varyingDirect+'.html');
      writeFileSync(path,webPage(c));
      const p=await b.page(pathToFileURL(path).href+'?manual=1&size=320x192');
      try{
        await p.ready();
        await p.settle();
        for(let i=0;i<12;i++){
          const rgba=await p.pixels((i*7%12)/12);
          assert.ok(stats(rgba).std>10);
          if(varyingDirect)assert.ok(images[i].equals(rgba),swizzle+' frame '+i+' '+JSON.stringify(diff(images[i],rgba)));
          else images.push(rgba);
        }
        assert.deepEqual(p.errors(),[]);
      }finally{await p.close();}
    }
    assert.ok(diff(images[0],images.at(-1)).pctOver16>1);
  }
});
