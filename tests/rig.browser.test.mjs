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

test('independent hinge and extension of a flat mechanical blade change actual GPU pixels offline',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-blade-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const rig={format:'wlrig-1',pad:2,positions:[0,0,0,1,0,0,1,.25,0,0,.25,0],indices:[0,1,2,2,3,0],
    normals:Array(4).fill([0,0,1]).flat(),uv:[0,0,1,0,1,1,0,1],
    joints:[{name:'hinge',parent:-1,pivot:[0,0,0]}],weights:Array(4).fill([[0,1]]),
    targets:[{name:'length',deltas:[[1,.5,0,0,0,0,0],[2,.5,0,0,0,0,0]]}]};
  const scene=`state arm:[vec3;1]=[vec3(0.0);1]
    state w:[f32;1]=[0.0;1]
    mesh Blade from "blade.wlrig" pose arm morph w
    material Paint display {surface(f){return Surface{normal:f.normal,albedo:vec3(1.0,0.0,0.0)}}}
    world {place Blade with Paint at translate(vec3(0.0))}
    on key "KeyA" down {arm[0]=vec3(0.0,0.0,90deg)}
    on key "KeyB" down {w[0]=1.0}
    on view(_a){camera {eye:vec3(0.0,0.0,3.0),look:vec3(0.0),fov:60deg}}`;
  const file=join(dir,'offline.html');
  writeFileSync(file,webPage(compile(mem,{...src(scene,{'blade.wlrig':JSON.stringify(rig)}),portable:true})));
  const browser=await launch({width:320,height:320,developer:false}); t.after(()=>browser.close());
  const p=await browser.page('about:blank');
  await p.cdp('Network.enable');
  await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await p.cdp('Page.navigate',{url:pathToFileURL(file).href+'?manual=1&size=320x320'});
  await p.ready();
  const sample=async code=>{
    if(code)await p.ev('wl.push("key",wl.prog.meta.keys.'+code+',1);wl.step(1)');
    const b=await p.pixels();
    const hit=(x,y)=>Math.max(b[(320*y+x)*4],b[(320*y+x)*4+2])>200;
    return [hit(215,150),hit(150,99),hit(150,42)];
  };
  assert.deepEqual(await sample(),[true,false,false]);
  assert.deepEqual(await sample('KeyA'),[false,true,false]);
  assert.deepEqual(await sample('KeyB'),[false,true,true]);
  assert.deepEqual(await p.ev('wl.renderer.errors'),[]);assert.deepEqual(p.errors(),[]);
});
