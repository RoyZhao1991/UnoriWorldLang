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

test('single-interface transmission respects distance, refraction, foreground and mixed layers',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-transmission-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:320,height:240,developer:false});
  t.after(()=>b.close());
  // Tilted normal over a split black/white card, plus an opaque red object
  // in front. Draw no medium, lossless, then two absorption distances.
  const code=`use stock from "std/stock"
    uniform mode:i32=0
    material Card {surface(f){
      let level=if f.world.x<0.0{0.055}else{0.8}
      return Surface{normal:f.normal,albedo:vec3(0.0),glow:vec3(level),unlit:true}
    }}
    material Filter medium {surface(f){
      let absorb=if mode==2 || mode==3{vec3(1.4,0.6,0.08)}else{vec3(0.0)}
      return Medium{normal:normalize(vec3(0.65,0.0,1.0)),ior:if mode==4{1.52}else{1.0},
        absorption:absorb,thickness:if mode==2{0.18}else{0.0}}
    }}
    material Infinite medium deep {surface(f){
      return Medium{normal:f.normal,absorption:vec3(0.8)}
    }}
    material Red {surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),glow:vec3(0.9,0.0,0.0),unlit:true}}}
    material Text display {surface(f){return Surface{normal:f.normal,albedo:vec3(0.25,0.35,0.49)}}}
    material Film blend {surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),opacity:0.2,scene_reflection:0.4}}}
    world{
      place stock.Panel with Card at transform(vec3(0.0,0.0,-1.0),NO_ROTATION,vec3(8.0))
      place stock.Panel with Red at transform(vec3(0.56,0.0,0.3),NO_ROTATION,vec3(0.2))
      place stock.Panel with Text at transform(vec3(-0.65,0.0,-0.58),NO_ROTATION,vec3(0.28))
      place stock.Panel with Text at transform(vec3(-0.56,0.0,0.3),NO_ROTATION,vec3(0.2))
      place stock.Panel with Film at transform(vec3(0.0,0.65,0.4),NO_ROTATION,vec3(0.16))
    }
    sky(d){return vec3(0.0)}
    on view(a){
      mode=i32(round(a*8.0))
      camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}
      sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0,shadow_range:9.0}
      reflection{height:-1.0}
      grade{bloom:0.0,vignette:0.0}
      if mode>0 && mode<5{draw stock.Panel with Filter at transform(vec3(0.0),NO_ROTATION,vec3(5.0))}
      if mode==5{draw stock.Panel with Infinite at transform(vec3(0.0),NO_ROTATION,vec3(5.0))}
    }`;
  const file=join(dir,'medium.html');
  writeFileSync(file,webPage(compile(mem,{...src(code),portable:true})));
  const p=await b.page(pathToFileURL(file).href+'?manual=1&size=320x240');
  await p.ready();
  const px=[];
  for(const mode of [0,1,2,3,4,5,0])px.push(await p.pixels(mode/8));
  const color=(i,x,y=120)=>Array.from(px[i].slice((320*y+x)*4,(320*y+x)*4+3));
  const white=px.map((_,i)=>color(i,200));
  t.diagnostic(JSON.stringify({white,card:color(4,166),display:color(1,105),front:color(0,232)}));
  assert.ok(white[0][0]>180);
  assert.deepEqual(white[0],white[6]); // previous resolves are not recycled as background
  for(const x of [80,105,145,180,200,232]){
    assert.ok(color(0,x).every((c,i)=>Math.abs(c-color(1,x)[i])<=2));
  }
  assert.ok(white[1][0]>white[2][0] && white[2][0]>white[3][0]);
  assert.ok(white[3][0]<white[3][1] && white[3][1]<white[3][2]);
  assert.ok(white[5].every(c=>c<4));
  assert.ok(color(4,166)[0]+40<color(1,166)[0]);
  const red=color(0,232);
  assert.ok(red[0]>180 && red[1]<5);
  // AO changes when the second surface appears. At identical depths
  // foreground radiance must be independent of the material behind it.
  for(let i=2;i<6;i++)assert.deepEqual(color(i,232),color(1,232));
  // The display path bypasses AO, so compare this foreground exactly
  // even with no medium at all.
  for(let i=1;i<7;i++)assert.deepEqual(color(i,88),color(0,88));
  assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
  assert.deepEqual(p.errors(),[]);
});

test('bounded noncaster movement matches full AO and shafts, even when crossing the near plane',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-bounded-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:451,height:281,developer:false});
  t.after(()=>b.close());
  const code=`use waves from "std/waves"
    use kit from "std/stock"
    uniform level:f32=0.0
    mesh Sheet {waves.tile(6,0.019)}
    material Liquid medium deep {
      displace(v){return vec3(0.0,level,0.0)}
      surface(f){return Medium{normal:f.normal,scattering:vec3(0.05,0.12,0.27),absorption:vec3(0.3)}}
    }
    material Wall {surface(f){return Surface{normal:f.normal,albedo:vec3(0.8)}}}
    world{
      place Sheet with Liquid at transform(vec3(0.0,-0.75,0.0),NO_ROTATION,vec3(2.0,9.0,9.0))
      place kit.Block with Wall at transform(vec3(0.0,-1.1,0.0),NO_ROTATION,vec3(12.0,0.1,12.0))
      place kit.Block with Wall at transform(vec3(-0.35,-0.69,0.0),NO_ROTATION,vec3(0.1,1.1,0.1))
    }
    on view(a){
      level=a*0.15
      camera{eye:vec3(0.0,0.0,3.3),look:vec3(0.0)}
      sun{dir:vec3(0.5,1.0,0.0),shadow_range:12.0}
      fog{color:vec3(0.7),density:0.15,shafts:0.8}
    }`;
  const file=join(dir,'bounded.html');
  const scene=compile(mem,{...src(code),portable:true});
  assert.ok(scene.meta.motion.region);
  writeFileSync(file,webPage(scene));
  const p=await b.page(pathToFileURL(file).href+'?manual=1&size=451x281');
  await p.ready();await p.settle();
  await p.ev(`window.clips=[];const rect=GPURenderPassEncoder.prototype.setScissorRect;
    GPURenderPassEncoder.prototype.setScissorRect=function(...a){clips.push(a);return rect.apply(this,a)};true`);
  const a=await p.pixels(0.9);
  const region=await p.ev('delete wl.prog.meta.motion.region;clips.slice()');
  assert.ok(region.length>=3,JSON.stringify(region));
  const low=await p.pixels(0.05), full=await p.pixels(0.9);
  assert.ok(a.some((x,i)=>x!==low[i]));
  assert.ok(a.every((x,i)=>x===full[i]),'cached pixels diverged from a full-frame recompute');
  assert.equal(await p.ev('clips.length'),region.length);
  assert.deepEqual(p.errors(),[]);
});

test('a broken interface leaves open samples transparent and keeps intervening depth',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-coverage-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:320,height:240,developer:false});
  t.after(()=>b.close());
  const code=`use k from "std/stock"
    material Back {surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:vec3(0.7,0.0,0.0)}}}
    material Gap medium deep {surface(f){
      let a=if f.world.x< -0.18{0.0}else{if f.world.x>0.18{1.0}else{0.5}}
      return Medium{normal:f.normal,ior:1.0,absorption:vec3(2.0),coverage:a}
    }}
    material Pane blend {surface(f){
      return Surface{normal:f.normal,albedo:vec3(0.0),glow:vec3(0.0,0.8,0.0),unlit:true,opacity:0.8}
    }}
    world{
      place k.Panel with Back at transform(vec3(0.0,0.0,-0.6),NO_ROTATION,vec3(6.0))
      place k.Panel with Gap at transform(vec3(0.0),NO_ROTATION,vec3(6.0))
      place k.Panel with Pane at transform(vec3(0.0,0.0,-0.3),NO_ROTATION,vec3(6.0))
    }
    sky(d){return vec3(0.0)}
    on view(a){
      camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}
      sun{dir:vec3(0.0,1.0,0.0),color:vec3(0.0)}
      grade{bloom:0.0,vignette:0.0}
    }`;
  const file=join(dir,'coverage.html');
  writeFileSync(file,webPage(compile(mem,{...src(code),portable:true})));
  const p=await b.page(pathToFileURL(file).href+'?manual=1&size=320x240');
  await p.ready();
  const px=await p.pixels();
  const [open,half,closed]=[80,160,240].map(x=>px[(120*320+x)*4+1]);
  assert.ok(open>half && half>closed && open>150 && closed<10,[open,half,closed].join(','));
  assert.deepEqual(p.errors(),[]);
});

test('moving, removed and returning casters leave no shadow outside their bounds',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-shadow-region-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:480,height:320,developer:false});
  t.after(()=>b.close());
  const code=`use k from "std/stock"
    material Matte{surface(f){return Surface{normal:f.normal,albedo:vec3(0.57)}}}
    world{
      place k.Block with Matte at transform(vec3(0.0,-0.25,0.0),NO_ROTATION,vec3(24.0,0.5,24.0))
      for i in 0..20{place k.Block with Matte at translate(vec3(f32(i)-10.0,0.5,-2.5))}
    }
    on view(a){
      camera{eye:vec3(0.0,4.0,6.0),look:vec3(0.0)}
      sun{dir:vec3(0.4,0.75,0.39),color:vec3(2.6),shadow_range:22.0}
      if a<0.8{draw k.Block with Matte at translate(vec3(a*6.0-1.6,0.72,0.2))}
    }`;
  const file=join(dir,'moving.html');
  writeFileSync(file,webPage(compile(mem,{...src(code),portable:true})));
  const p=await b.page(pathToFileURL(file).href+'?manual=1&size=480x320');
  await p.ready();await p.settle();
  await p.ev(`globalThis.regions=0;const old=GPURenderPassEncoder.prototype.setScissorRect;
    GPURenderPassEncoder.prototype.setScissorRect=function(...a){regions++;return old.apply(this,a)};true`);
  const a=await p.pixels(0.0),c=await p.pixels(0.95),d=await p.pixels(0.55);
  assert.ok(!a.equals(c) && !a.equals(d));
  assert.ok(c.equals(await p.pixels(0.95)));
  assert.ok(a.equals(await p.pixels(0.0)));
  assert.ok(await p.ev('regions>0'));
  assert.deepEqual(p.errors(),[]);
});

test('eye-segment absorption works without a visible interface, preserves the HUD and clears on exit',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-immersion-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:320,height:240,developer:false});
  t.after(()=>b.close());
  const code=`use k from "std/stock"
    material Card{surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),glow:vec3(0.55),unlit:true}}}
    material Text display{surface(f){return Surface{normal:f.normal,albedo:vec3(0.3,0.6,0.91)}}}
    world{
      place k.Panel with Card at transform(vec3(0.0,0.0,-2.0),NO_ROTATION,vec3(14.0))
      place k.Panel with Card at transform(vec3(-0.42,0.0,1.0),NO_ROTATION,vec3(0.54))
      place k.Panel with Text at transform(vec3(0.0,0.0,1.1),NO_ROTATION,vec3(0.12))
    }
    on view(a){
      camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),immersion:Immersion{depth:a,absorption:vec3(0.92,0.27,0.08)}}
      grade{bloom:0.0,vignette:0.0}
    }`;
  const file=join(dir,'dive.html');
  writeFileSync(file,webPage(compile(mem,{...src(code),portable:true})));
  const p=await b.page(pathToFileURL(file).href+'?manual=1&size=320x240');await p.ready();
  const dry=await p.pixels(0),wet=await p.pixels(0.5),out=await p.pixels(0);
  const rgb=(image,x)=>Array.from(image.slice((120*320+x)*4,(120*320+x)*4+3));
  const near=rgb(wet,70),far=rgb(wet,250);
  t.diagnostic(JSON.stringify({near,far,dry:rgb(dry,250),overlay:rgb(wet,160)}));
  assert.ok(near[0]>far[0]+40 && far[2]>far[1] && far[1]>far[0]);
  assert.deepEqual(rgb(wet,160),rgb(dry,160));
  assert.ok(dry.equals(out));assert.deepEqual(p.errors(),[]);
});

test('underwater exit transmits the sky inside the Snell cone and reflects beyond it',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-snell-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:320,height:240,developer:false});t.after(()=>b.close());
  const code=`use k from "std/stock"
    material Interface medium two_sided{surface(f){
      return Medium{boundary:true,ior:1.333,normal:vec3(0.0,1.0,0.0),rough:0.07}
    }}
    world{place k.Panel with Interface at transform(vec3(0.0),axis_angle(vec3(1.0,0.0,0.0),-90deg),vec3(120.0))}
    sky(d){return vec3(0.08,0.5,0.92)}
    on view(a){
      let x=if a<0.5{0.02}else{2.4}
      camera{eye:vec3(0.0,-1.0,0.0),look:vec3(x,0.0,0.0),immersion:Immersion{depth:1.0}}
      sun{dir:vec3(0.0,1.0,0.0),color:vec3(0.0),ambient:1.0}
      grade{bloom:0.0,vignette:0.0}
    }`;
  const file=join(dir,'snell.html');writeFileSync(file,webPage(compile(mem,{...src(code),portable:true})));
  const p=await b.page(pathToFileURL(file).href+'?manual=1&size=320x240');await p.ready();
  const channel=(image)=>image[4*(120*320+160)+2];
  const normal=channel(await p.pixels(0)),grazing=channel(await p.pixels(0.8));
  t.diagnostic(JSON.stringify({normal,grazing}));
  assert.ok(normal>170 && grazing<8);
  assert.deepEqual(p.errors(),[]);
});

test('refraction backdrop matches the live shader across sky uniforms, camera changes and cache reuse',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-refraction-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:320,height:240,developer:false});
  t.after(()=>b.close());
  const code=`use kit from "std/stock"
    uniform hue:f32=0.0
    material Clear medium {surface(f){
      return Medium{ior:1.1,thickness:0.005,normal:f.normal}
    }}
    sky(d){return vec3(0.06+hue,0.20+d.x*0.3,0.07+d.y*d.y)}
    world{place kit.Panel with Clear at transform(vec3(0.0),NO_ROTATION,vec3(0.60))}
    on view(a){
      hue=if a>0.25{0.63}else{0.0}
      let x=if a>0.75{1.1}else{0.0}
      camera{eye:vec3(0.0,0.0,2.0),look:vec3(x,0.0,0.0)}
      grade{bloom:0.0,vignette:0.0}
    }`;
  const file=join(dir,'sky.html');
  writeFileSync(file,webPage(compile(mem,{...src(code),portable:true})));
  const p=await b.page(pathToFileURL(file).href+'?manual=1&size=320x240');
  await p.ready();
  let previous;
  for(const a of [0.5,0.9,0.5,0,0.9]){
    const live=await p.pixels(a),built=await p.pixels(a),reused=await p.pixels(a);
    assert.ok(live.equals(built)&&live.equals(reused),'HDR cache must not change any channel');
    if(previous)assert.ok(!live.equals(previous),'sky should change');
    previous=live;
  }
  assert.deepEqual(p.errors(),[]);
});

test('reflected atmosphere joins the horizon without fogging a clear near field',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-airpath-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:320,height:240,developer:false});t.after(()=>b.close());
  const code=`use k from "std/stock"
    material Pond medium deep{surface(f){
      return Medium{boundary:true,normal:vec3(0.0,1.0,0.0),rough:0.07,slope_variance:0.0014}
    }}
    world{place k.Panel with Pond at transform(vec3(0.0),axis_angle(vec3(1.0,0.0,0.0),-90deg),vec3(300.0))}
    sky(d){return vec3(0.0)}
    on view(a){
      camera{eye:vec3(0.0,1.0,0.0),look:vec3(0.0,1.0,-1.0),range:350.0}
      fog{color:vec3(0.6),density:0.005*a,falloff:0.18,base:0.0}
      sun{dir:vec3(0.0,1.0,0.0),color:vec3(0.0),ambient:1.0}
      grade{bloom:0.0,vignette:0.0}
    }`;
  const file=join(dir,'air.html');writeFileSync(file,webPage(compile(mem,{...src(code),portable:true})));
  const p=await b.page(pathToFileURL(file).href+'?manual=1&size=320x240');await p.ready();
  const clear=await p.pixels(0),air=await p.pixels(.9);
  const at=(img,y)=>img[4*(y*320+160)];
  const sky=at(air,119),near=at(air,225),horizon=at(air,122);
  t.diagnostic(JSON.stringify({sky,horizon,near}));
  assert.ok(at(clear,122)<4 && at(clear,225)<4);
  assert.ok(horizon>160 && Math.abs(horizon-sky)<32 && near<horizon*.45);
  assert.ok(clear.equals(await p.pixels(0)));
  assert.deepEqual(p.errors(),[]);
});

test('a particulate medium scatters toward the viewer with a reversible light direction',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-particle-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:320,height:240,developer:false});t.after(()=>b.close());
  const code=`use k from "std/stock"
    uniform asymmetry:f32=0.45
    material Veil blend two_sided {surface(f){
      return Surface{normal:f.normal,albedo:vec3(0.7),particle:true,phase:asymmetry,opacity:0.43}
    }}
    world{place k.Panel with Veil at translate(vec3(0.0))}
    sky(d){return vec3(0.0)}
    on view(a){
      camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}
      asymmetry=if a>0.9{0.95}else{if a>0.2 && a<0.5{-0.95}else{0.45}}
      sun{dir:vec3(0.0,0.03,if a>0.5{-1.0}else{1.0}),color:vec3(1.0),ambient:0.0}
      grade{bloom:0.0,vignette:0.0}
    }`;
  const file=join(dir,'p.html');writeFileSync(file,webPage(compile(mem,{...src(code),portable:true})));
  const p=await b.page(pathToFileURL(file).href+'?manual=1&size=320x240');await p.ready();
  const back=await p.pixels(0),front=await p.pixels(.75),at=4*(120*320+160);
  const neg=await p.pixels(.375),pos=await p.pixels(.9375);
  t.diagnostic(JSON.stringify({forward:front[at],backward:back[at],positive:pos[at],negative:neg[at]}));
  assert.ok(pos[at]>front[at] && neg[at]>front[at]);
  assert.ok(front[at]>back[at]+60 && back[at]>0);
  assert.ok(front[0]<4 && back[0]<4);
  assert.ok(back.equals(await p.pixels(0)));
  assert.deepEqual(p.errors(),[]);
});
