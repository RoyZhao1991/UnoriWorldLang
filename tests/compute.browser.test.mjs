import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch} from './browser.mjs';
import {build} from './util.mjs';
import {webPage} from '../src/web.mjs';

const scene=`
universe {inspect:true, pauseKey:"Space", records:[
 {id:"speed-a",source:"sensor-A",value:12},
 {id:"speed-b",source:"sensor-B",value:18},
 {id:"average",parents:["speed-a","speed-b"],operation:"mean",value:15,
 views:[{kind:"particle",key:1},{scene:"end",kind:"chart",key:"speed"}]}]}
storage cells:[i32;259]
storage copy:[i32;259]
storage order:[i32;259]
storage points:[vec4;259]
compute seed(i) start -> cells {return i%5-2}
fn prev(i:i32)->i32{return cells[i-1]}
compute move(i,step,_dt) tick -> cells {return prev(i)+step}
compute next(i) tick -> copy {return cells[i]*2}
compute reverse(i) manual -> copy {return cells[258-i]}
compute anchor(i) start -> points {return vec4(f32(i)*0.1,0.0,0.0,1.0)}
cloud {count:259,positions:"points",radius:3.0,life:0}
state steps:i32=0
on tick(_dt){steps+=1}
`;
test('WebGPU kernels, stable argsort, picking and a combined CPU/GPU rewind',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-compute-'));
  const b=await launch({width:320,height:180,developer:false});
  try{
    for(const release of [false,true]){
      const file=join(dir,'compute-'+release+'.html');
      writeFileSync(file,webPage(build(scene,{portable:true,release})));
      const p=await b.page(pathToFileURL(file).href+'?manual=1&size=320x180');
      await p.ready();
      const info=await p.ev(`(async()=>{
        const w=wl.world,g=w.compute;
        const hit=await w.pick(160,90),id=w.lineage.resolve({scene:'end',kind:'chart',key:'speed'});
        const snapshot=await w.snapshot();
        g.write('cells',[-9,44],1);
        const before=[...await g.read('cells',0,6)];
        g.sort('cells','order');
        const indices=[...await g.read('order')];
        g.run('reverse');
        const reversed=[...await g.read('copy',255,4)];
        w.restore(snapshot);
        return {id,pick:hit?.record,origins:hit?.origins.map(r=>r.source),active:w.lineage.state(id),before,indices,
          reversed,restored:[...await g.read('cells',0,4)],stats:w.metrics().compute};
      })()`);
      assert.deepEqual(info.before,[-2,-9,44,1,2,-2]);assert.deepEqual(info.reversed,[1,44,-9,-2]);
      assert.deepEqual(info.restored,[-2,-1,0,1]);
      const keys=Array.from({length:259},(_,i)=>i===1?-9:i===2?44:i%5-2);
      assert.deepEqual(info.indices,keys.map((_,i)=>i).sort((i,j)=>keys[i]-keys[j]));
      assert.equal(info.id,'average');assert.equal(info.pick,'average');
      assert.deepEqual(info.origins,['sensor-A','sensor-B']);assert.deepEqual(info.active,{focused:true,selected:true});
      assert.ok(info.stats.sortPasses>1);
      if(!release){
        const replay=await p.ev(`(async()=>{
          const w=wl.world,c=w.compute;
          const state=async()=>[wl.state('main.steps'),[...await c.read('cells',0,6)],[...await c.read('copy',0,6)],w.metrics().cloud.steps];
          wl.step(1);const s=await w.snapshot();w.pause();wl.step(10);
          const paused=await state();w.resume();wl.step(2);const a=await state();
          w.restore(s);wl.step(2);const b=await state();
          return {paused,a,b};
        })()`);
        assert.deepEqual(replay.paused,[1,[-2,-2,-1,0,1,2],[-4,-4,-2,0,2,4],1]);
        assert.deepEqual(replay.a,replay.b);assert.equal(replay.a[0],3);
      }
      assert.deepEqual(p.errors(),[]);await p.close();
    }
  }finally{await b.close();rmSync(dir,{recursive:true,force:true});}
});

test('01.04 and 01.07 state changes touch one word and update a stored surface without CPU readback',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-cell-'));
  const b=await launch({width:256,height:160,developer:false});
  try{
    const file=join(dir,'surface.html');
    const scene=`
use stock from "std/stock"
state table:[f32;4096]=[0.0;4096]
input strength:f32=0.04
on tick(_dt){table[2048]=strength}
storage source:[f32;4096] from table
storage light:[f32;4096]
compute energy(i) tick -> light {return source[i]*2.0}
material Colors{surface(f){
  return Surface{albedo:vec3(0.0),normal:f.normal,unlit:true,glow:vec3(light[2048],0.0,0.0)}
}}
world {place stock.Block with Colors at Transform{}}
`;
    writeFileSync(file,webPage(build(scene,{portable:true})));
    const page=await b.page(pathToFileURL(file).href+'?manual=1&size=256x160');
    await page.ready();
    const result=await page.ev(`(async()=>{
      const c=wl.world.compute;
      async function read(){wl.step(1);const img=await wl.pixels();return [c.stats.uploaded,img[4*(128+256*80)]];}
      const a=await read();const b=await read();wl.io.write({strength:2});const d=await read();
      return {a,b,d,download:c.stats.downloaded,errors:wl.renderer.errors};
    })()`);
    assert.equal(result.download,0);assert.equal(result.a[0],result.b[0]);
    assert.equal(result.d[0]-result.a[0],4);assert.ok(result.d[1]>result.a[1]+40);
    assert.deepEqual(result.errors,[]);assert.deepEqual(page.errors(),[]);
  }finally{await b.close();rmSync(dir,{recursive:true,force:true});}
});
