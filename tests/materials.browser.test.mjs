import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch} from './browser.mjs';
import {mem,src} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';

test('surface response under analytic lighting, thin contact shadow and signed bump slopes',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-surface-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:320,height:240,developer:false});
  t.after(()=>b.close());
  const code=`use stock from "std/stock"
    uniform mode:i32=0
    material Test {surface(f){
      if mode<2{return Surface{normal:f.normal,albedo:vec3(1.0),ior:1.0}}
      if mode<4{return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:if mode==2{0.08}else{0.99}}}
      if mode>=10{return Surface{normal:f.normal,albedo:vec3(0.0),clearcoat:1.0,coat_rough:0.24,
        coat_normal:if mode==10{normalize(vec3(0.618034,0.0,1.0))}else{f.normal}}}
      if mode>=8{return Surface{normal:f.normal,albedo:vec3(0.35),metal:1.0,rough:0.39,
        tangent:vec3(1.0,0.0,0.0),anisotropy:if mode==8{0.86}else{-0.86}}}
      let slope=if mode==4{-0.32}else{if mode==5{0.32}else{0.0}}
      return Surface{normal:f.normal,albedo:vec3(0.5),ior:1.0,height:f.world.x*slope}
    }}
    world{place stock.Panel with Test at transform(vec3(0.0),NO_ROTATION,vec3(4.0))}
    sky(d){return vec3(if mode==0 {0.3+0.3*d.z}else{0.5})}
    on view(a){
      mode=i32(round(a*16.0))
      camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}
      let direct=mode>=4
      sun{dir:vec3(2.0,0.0,1.0),color:vec3(if direct{1.0}else{0.0}),ambient:if direct{0.0}else{1.0},shadow_range:9.0}
      grade{bloom:0.0,vignette:0.0}
      if mode==7 {draw stock.Block with Test at transform(vec3(0.065,0.0,0.0325),NO_ROTATION,vec3(0.025,0.24,0.002))}
    }`;
  const file=join(dir,'surface.html');
  writeFileSync(file,webPage(compile(mem,{...src(code),portable:true})));
  const p=await b.page(pathToFileURL(file).href+'?manual=1&size=320x240');
  await p.ready();
  const center=[];
  for(let i=0;i<12;i++){
    const px=await p.pixels(i/16);
    let sum=0;
    for(let y=116;y<124;y++)for(let x=159;x<=160;x++)sum+=px[(320*y+x)*4];
    center.push(sum/16);
  }
  t.diagnostic(JSON.stringify(center));
  // The normalized cosine integral of 0.3+0.3*z on a +Z plane is 0.5.
  assert.ok(Math.abs(center[0]-center[1])<5);
  // Uniform radiance and unit reflectance must retain energy at both extremes.
  assert.ok(Math.abs(center[2]-center[3])<3);
  assert.ok(center[4]>center[6]+15 && center[5]<center[6]-15);
  assert.ok(center[7]<center[6]*0.25);
  // The half vector lies in XZ. Only the film normal points directly at it.
  assert.ok(center[8]>center[9]+25);
  assert.ok(center[10]>center[11]+100);
  assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
  assert.deepEqual(p.errors(),[]);
});

test('local reflections follow a changing emitter, layer attenuation is spectral and the sky remains available',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-reflect-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:320,height:240,developer:false});
  t.after(()=>b.close());
  const code=`use stock from "std/stock"
    use finish from "std/finish"
    uniform mode:i32=0
    material SurfaceTest {surface(f){
      if mode==3 || mode==4{
        let m=Surface{normal:f.normal,albedo:vec3(0.88),rough:0.7}
        return finish.glaze(m,1.0,0.21,vec3(0.05,1.0,1.0),if mode==3{0.0}else{1.0})
      }
      var metal=Surface{normal:normalize(vec3(0.414214,0.0,1.0)),albedo:vec3(0.91),rough:0.11,metal:1.0}
      metal.scene_reflection=if mode==2{0.0}else{1.0}
      return metal
    }}
    material Foil blend {surface(f){
      return Surface{normal:normalize(vec3(0.414214,0.0,1.0)),albedo:vec3(0.91),metal:1.0,rough:0.11,opacity:0.7,scene_reflection:1.0}
    }}
    material Tag display {surface(f){return Surface{normal:f.normal,albedo:#219cff}}}
    material Pane blend {surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,opacity:0.6}}}

    sky(_d){return vec3(0.19)}
    on view(a){
      mode=i32(round(a*10.0))
      camera{eye:vec3(if mode==6{0.1}else{0.0},0.0,2.0),look:vec3(0.0)}
      sun{dir:vec3(0.0,1.0,1.0),color:vec3(0.0),ambient:1.0}
      grade{bloom:0.0,vignette:0.0}
      if mode==9 {draw stock.Panel with Foil at transform(vec3(0.0),NO_ROTATION,vec3(4.0))}
      else {draw stock.Panel with SurfaceTest at transform(vec3(0.0),NO_ROTATION,vec3(4.0))}
      if mode==7 {draw stock.Panel with Pane at transform(vec3(0.0,0.0,0.18),NO_ROTATION,vec3(0.32,0.34,1.0))}
      if mode==8 {draw stock.Panel with Tag at transform(vec3(0.0,0.0,0.2),NO_ROTATION,vec3(0.32,0.34,1.0))}
      draw stock.Panel with stock.Lamp at transform(vec3(if mode==5{-0.65}else{0.59},0.0,0.54),NO_ROTATION,vec3(0.67,0.92,1.0)) tint vec4(if mode==0{#ff1100}else{#0011ff},1.0)
    }`;
  const file=join(dir,'lobe.html');
  const c=compile(mem,{...src(code),portable:true});
  assert.ok(c.wgsl.includes('const SCREEN_RAYS=true'));
  assert.equal(c.meta.output,'mixed');
  writeFileSync(file,webPage(c));
  const p=await b.page(pathToFileURL(file).href+'?manual=1&size=320x240');
  await p.ready();
  const center=[];
  for(const mode of [0,1,2,3,4,0,5,6,7,8,0,9]){
    // Check the first submission, including disocclusion and a camera change.
    const px=await p.pixels(mode/10);
    center.push(Array.from(px.subarray(4*(120*320+160),4*(120*320+160)+3)));
  }
  t.diagnostic(JSON.stringify(center));
  const [red,blue,sky,clear,ink]=center;
  assert.ok(red[0]>red[2]+70 && blue[2]>blue[0]+70);
  assert.ok(sky[0]>10 && Math.abs(sky[0]-sky[2])<5);
  const [, , , , ,redAgain,absent,shift,glass,tag,uncovered,foil]=center;
  assert.ok(foil[2]>foil[0]+65);
  assert.ok(redAgain[0]>redAgain[2]+70 && uncovered[0]>uncovered[2]+70);
  assert.ok(Math.abs(absent[0]-absent[2])<5 && absent[0]>10);
  assert.ok(shift[2]>shift[0]+70);
  assert.ok(glass[2]>glass[0]+40 && glass[2]<blue[2]-8);
  assert.ok(tag.every((x,i)=>Math.abs(x-[33,156,255][i])<=2));
  assert.ok(clear[0]>ink[0]+30 && ink[1]>ink[0]+30);
  assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
  assert.deepEqual(p.errors(),[]);
});

test('one sheet casts from either side and stays visible in front and reflected views',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-sheet-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:320,height:240,developer:false});
  t.after(()=>b.close());
  const file=join(dir,'sheet.html');
  const c=compile(mem,{...src(`use stock from "std/stock"
    material Sheet two_sided {surface(f){
      return Surface{albedo:vec3(0.0),normal:f.normal,unlit:true,glow:#ee1404}
    }}
    material Floor {surface(f){
      return Surface{albedo:vec3(0.13),normal:f.normal,mirror:1.0,rough:0.06}
    }}
    world{place stock.Block with Floor at transform(vec3(0.0,-0.02,0.0),NO_ROTATION,vec3(8.0,0.02,8.0))}
    on view(a){
      camera{eye:vec3(0.0,1.6,3.0),look:vec3(0.0,0.0,0.0)}
      reflection{height:0.0}
      grade{bloom:0.0,vignette:0.0}
      sun{dir:vec3(0.9,1.0,0.42),color:vec3(0.86),ambient:0.15,shadow_range:6.0}
      draw stock.Panel with Sheet at transform(vec3(0.0,0.64,0.0),yaw(if a<0.5{0.0}else{PI}),vec3(0.68,0.64,1.0))
    }`),portable:true});
  writeFileSync(file,webPage(c));
  const p=await b.page(pathToFileURL(file).href+'?manual=1&size=320x240');
  await p.ready();
  const a=await p.pixels(0),z=await p.pixels(0.75);
  for(const px of [a,z]){
    const red=y=>{const i=(320*y+160)*4;return px[i]-px[i+1]};
    assert.ok(red(75)>80 && red(155)>35,[red(75),red(155)]);
  }
  let delta=0;
  for(let j=0;j<a.length;j++)delta+=Math.abs(a[j]-z[j]);
  assert.ok(delta/a.length<0.5);
  assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
  assert.deepEqual(p.errors(),[]);
});

test('camera, off-screen ray volumes, nested films and the subpixel slope limit',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-probes-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:320,height:240,developer:false});
  t.after(()=>b.close());
  const code=`use stock from "std/stock"
    use finish from "std/finish"
    uniform mode:i32=0
    material Plate {surface(f){
      let base=Surface{normal:f.normal,albedo:vec3(0.92),metal:1.0,rough:0.10,scene_reflection:1.0}
      if mode>=12 {
        let profile=finish.ridges(base,f.local,vec3(1.0,0.0,0.0),0.02,0.001,if mode==12{0.0}else{0.05})
        return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:vec3(profile.rough,abs(profile.normal.x),0.0)}
      }
      if mode>=9 {
        let coated=finish.glaze(base,1.0,0.15,vec3(0.06,1.0,1.0),if mode==9 {0.0}else{1.0})
        return finish.film(coated,1.0,0.08,vec3(1.0,0.05,1.0),if mode==11 {1.0}else{0.0})
      }
      return base
    }}
    world {place stock.Panel with Plate at transform(vec3(0.0),NO_ROTATION,vec3(4.0))}
    sky(d){return vec3(0.25+0.23*d.x,0.25,0.25-0.23*d.x)}
    on view(a){
      mode=i32(round(a*16.0))
      let x=if mode==5 || mode==7 {-1.0}else{if mode==6 || mode==8{1.0}else{0.0}}
      camera{eye:vec3(x,0.0,2.0),look:vec3(0.0)}
      let sunOn=mode==7 || mode==8
      sun{dir:vec3(1.0,0.0,2.0),color:vec3(if sunOn{0.25}else{0.0}),ambient:if sunOn{0.0}else{1.0}}
      grade{bloom:0.0,vignette:0.0}
      if mode<=3{
        reflection_box(vec3(0.0,0.0,5.0),vec3(1.0),vec3(1.0,0.0,0.0))
        if mode>0 {
          reflection_sphere(vec3(if mode==2{2.0}else{0.0},0.0,3.0),0.4,vec3(0.0,0.0,if mode==3{0.0}else{1.0}))
        }
      }
    }`;
  const c=compile(mem,{...src(code),portable:true});
  assert.ok(c.wasm,c.diags.render());
  assert.ok(c.meta.layout.proxy_rays);
  const file=join(dir,'volumes.html');
  writeFileSync(file,webPage(c));
  const p=await b.page(pathToFileURL(file).href+'?manual=1&size=320x240');
  await p.ready();
  const samples=[];
  for(let i=0;i<14;i++){
    const a=await p.pixels(i/16), k=(320*120+160)*4;
    samples.push([...a.slice(k,k+3)]);
  }
  t.diagnostic(JSON.stringify(samples));
  const [red,blue,moved,black,clear,left,right,lit,dark,clearFilm,first,both,near,far]=samples;
  assert.ok(red[0]>180 && blue[2]>180 && blue[0]<8 && moved[0]>180);
  assert.ok(Math.max(...black)<10 && Math.min(...clear)>70);
  assert.ok(left[0]>right[0]+25 && right[2]>left[2]+25 && lit[0]>dark[0]+90);
  assert.ok(clearFilm[0]>first[0]+60 && first[1]>both[1]+60 && both[2]>100 && both[0]<60);
  assert.ok(near[1]>far[1]+70 && far[0]>near[0]+30);
  assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
});

test('a vertical mirror shows geometry behind the camera, respects depth and clears on a plane change',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-glass-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:320,height:240,developer:false});
  t.after(()=>b.close());
  const c=compile(mem,{...src(`use stock from "std/stock"
    material Silver {surface(f){
      return Surface{normal:f.normal,albedo:vec3(0.0),metal:1.0,mirror:1.0,rough:0.0}
    }}
    material Marker two_sided {surface(f){
      return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:f.tint.xyz}
    }}
    world{
      place stock.Panel with Silver at transform(vec3(0.0),NO_ROTATION,vec3(2.0))
      place stock.Panel with Marker at transform(vec3(0.0,0.0,1.7),NO_ROTATION,vec3(0.65)) tint vec4(1.0,0.0,0.0,1.0)
      place stock.Panel with Marker at transform(vec3(0.0,0.0,-0.1),NO_ROTATION,vec3(1.0)) tint vec4(0.0,1.0,0.0,1.0)
    }
    on view(a){
      camera{eye:vec3(0.0,0.0,1.0),look:vec3(0.0)}
      reflection{normal:vec3(0.0,0.0,if a<0.7{3.0}else{-3.0}),height:0.0}
      grade{bloom:0.0,vignette:0.0}
      sun{dir:vec3(0.0,1.0,1.0),color:vec3(0.0),ambient:0.0}
      draw stock.Panel with Marker at transform(vec3(if a<0.2{0.0}else{0.85},0.0,2.2),NO_ROTATION,vec3(0.46)) tint vec4(0.0,0.0,1.0,1.0)
    }`),portable:true});
  assert.equal(c.meta.layout.proxy_rays,undefined);
  assert.ok(c.meta.materials.some(m=>m.sharpMirror));
  const file=join(dir,'wall.html');writeFileSync(file,webPage(c));
  const p=await b.page(pathToFileURL(file).href+'?manual=1&size=320x240');
  await p.ready();
  const results=[];
  for(const a of [0,0.5,0.8,0.5]){
    const rgba=await p.pixels(a);let red=0,green=0,blue=0;
    for(let i=0;i<rgba.length;i+=4){
      if(rgba[i]>150&&rgba[i+2]<60)red++;
      if(rgba[i+1]>150)green++;
      if(rgba[i+2]>150&&rgba[i]<60)blue++;
    }
    results.push([red,green,blue]);
  }
  t.diagnostic(JSON.stringify(results));
  assert.ok(results[0][0]>1500&&results[0][2]===0);
  assert.ok(results[1][0]>1500&&results[1][2]>500);
  assert.ok(results.every(row=>row[1]===0));
  assert.deepEqual(results[2],[0,0,0]);
  assert.deepEqual(results[3],results[1]);
  assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
});
