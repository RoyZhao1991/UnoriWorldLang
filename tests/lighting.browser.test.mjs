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

test('offline WebGPU samples a baked emitter, occluded by a non-rendered wall, without a mirror pass',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-light-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:320,height:240,developer:false});
  t.after(()=>b.close());
  async function center(name,body) {
    const file=join(dir,name+'.html');
    const code=`use stock from "std/stock"
      use field from "std/light"
      material White { surface(f){return Surface{albedo:vec3(1.0),normal:f.normal}} }
      world {
        field.volume(vec3(-3.0),vec3(3.0),0.25)
        ${body}
        place stock.Block with White at translate(vec3(0.0))
      }
      sky(_d){return vec3(0.0)}
      on view(_a){camera {eye:vec3(0.0,0.0,5.0),look:vec3(0.0)};sun {dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}}
    `;
    writeFileSync(file,webPage(compile(mem,{...src(code),portable:true})));
    const p=await b.page(pathToFileURL(file).href+'?manual=1&size=320x240');
    await p.ready();await p.settle();
    const pixels=await p.pixels();
    assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
    assert.deepEqual(p.errors(),[]);
    await p.close();
    const k=(120*320+160)*4;
    return [...pixels.subarray(k,k+3)];
  }
  const lamp='field.source(vec3(0.0,0.0,1.87),vec3(0.5,0.5,0.09),vec3(4.0,0.0,0.0))';
  const off=await center('off',''),red=await center('red',lamp);
  const dark=await center('wall',lamp+';field.wall(vec3(0.0,0.0,1.5),vec3(3.0,3.0,0.1))');
  assert.ok(red[0]>off[0]+50 && red[0]>red[1]+50 && red[0]>red[2]+50,JSON.stringify({red,off}));
  assert.ok(Math.abs(dark[0]-off[0])<3,JSON.stringify({dark,off}));
});

test('a changing lamp behind a face reaches it through a diffuse reflector and leaves no stale light',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-bounce-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:320,height:240,developer:false});
  t.after(()=>b.close());
  const code=`use stock from "std/stock"
    use field from "std/light"
    material White {surface(f){return Surface{albedo:vec3(1.0),normal:f.normal}}}
    state phase:i32=0
    world {
      field.volume(vec3(-3.0),vec3(3.0),0.2)
      field.reflector(vec3(0.0,0.0,2.0),vec3(0.0,0.0,-1.0),1.2,vec3(0.85))
      place stock.Block with White at translate(vec3(0.0))
    }
    sky(_d){return vec3(0.0)}
    on tick(_dt){phase=phase+1}
    on view(_a) {
      camera {eye:vec3(0.0,0.0,5.0),look:vec3(0.0)}
      sun {dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
      if phase<2 {
        light {at:vec3(0.0,0.0,0.0),radius:5.0,color:if phase==0 {vec3(12.0,0.0,0.0)} else {vec3(0.0,0.0,12.0)}}
      }
    }`;
  const file=join(dir,'bounce.html');
  writeFileSync(file,webPage(compile(mem,{...src(code),portable:true})));
  const p=await b.page(pathToFileURL(file).href+'?manual=1&size=320x240');
  await p.ready();
  const samples=[];
  for(let i=0;i<3;i++){
    if(i)await p.ev('wl.step(1);wl.frame(0)');
    const k=(120*320+160)*4;
    samples.push([...(await p.pixels()).subarray(k,k+3)]);
  }
  const [red,blue,dark]=samples;
  assert.ok(red[0]>red[2]+50 && blue[2]>blue[0]+50 && Math.max(...dark)<5,JSON.stringify(samples));
  assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
  assert.deepEqual(p.errors(),[]);
});
