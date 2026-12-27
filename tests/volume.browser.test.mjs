import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch,diff} from './browser.mjs';
import {mem,src} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';

test('volumes on real WebGPU: depth, optical addition, inside, drift, disable, behind camera',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-fog-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:360,height:260,developer:false});
  t.after(()=>b.close());
  const code=`use mist from "std/volume"
    use stock from "std/stock"
    input strength:f32=0.0
    input count:i32=1
    input z:f32=0.0
    input x:f32=0.0
    input t:f32=0.0
    input rough:f32=0.0
    input egg:bool=false
    material Red {surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),glow:vec3(0.9,0.0,0.0),unlit:true}}}
    world{place stock.Panel with Red at transform(vec3(0.36,0.0,1.1),NO_ROTATION,vec3(0.22))}
    sky(d){return vec3(0.0)}
    on view(_a){
      camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}
      sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:1.0}
      grade{bloom:0.0,vignette:0.0}
      let a=mist.Region{center:vec3(x,0.0,z),size:vec3(2.0,1.6,1.0),variation:rough,ellipsoid:egg,
        edge:0.0,density:strength,wind:vec3(0.5,0.0,0.0),scale:0.44}
      for i in 0..count{mist.render(a,t)}
    }`;
  const file=join(dir,'fog.html');
  writeFileSync(file,webPage(compile(mem,{...src(code),portable:true})));
  const p=await b.page(pathToFileURL(file).href+'?manual=1&size=321x241');
  await p.ready();
  const at=async opt=>{await p.ev('wl.io.write('+JSON.stringify(opt)+');true');return p.pixels(0);};
  const clear=await at({}),thin=await at({strength:.25}),dense=await at({strength:.5}),twice=await at({strength:.25,count:2});
  const center=a=>a[(120*321+160)*4+1];
  assert.ok(center(clear)<4 && center(thin)>60 && center(dense)>center(thin)+15);
  assert.ok(diff(dense,twice).max<=1);
  let red=0;
  for(let i=4*321*120;i<4*321*121;i+=4)if(clear[i]>200 && clear[i+1]<3){
    red++;
    if(clear[i-4]>200 && clear[i+4]>200)assert.ok(dense[i+1]<4);
  }
  assert.ok(red>16);
  const inside=await at({z:2,count:1,strength:.5});
  assert.ok(Math.abs(center(inside)-center(thin))<=2);
  assert.equal(diff(clear,await at({z:3})).max,0);
  assert.equal(diff(clear,await at({z:0,x:8})).max,0);
  const holes=await at({x:0,egg:true,rough:1,strength:2});
  assert.equal(diff(holes,await at({})).max,0);
  const blown=await at({t:.8});
  assert.ok(diff(holes,blown).meanAbs>6);
  assert.equal(diff(clear,await at({strength:0})).max,0);
  assert.equal(diff(blown,await at({strength:2})).max,0);
  t.diagnostic(JSON.stringify({red,center:[clear,thin,dense,twice,inside].map(center),wind:diff(holes,blown)}));
  assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
  assert.deepEqual(p.errors(),[]);
});
