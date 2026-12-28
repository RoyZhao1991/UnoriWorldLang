import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {build} from './util.mjs';
import {webPage} from '../src/web.mjs';
import {launch} from './browser.mjs';

const program=`
universe {adaptive:false}
state phase:f32=0.125
output current:f32=0.125
on tick(_dt){phase+=0.0001220703125;current=phase}
@equation fn slide(p:vec2,t:f32)->vec2{return vec2(p.x+t,p.y)}
storage targets:[vec2;1]
storage roots:[vec4;3]
compute lookup frame -> roots = inverse(slide,targets,[-2,2,-2,2],[85,73],phase)
`;

test('offline dev and release pages schedule live maps and free retired workers',async t=>{
  const tmp=mkdtempSync(join(tmpdir(),'wl-chart-workers-'));
  t.after(()=>rmSync(tmp,{recursive:true,force:true}));
  const browser=await launch({width:320,height:180,developer:false});
  try{
    for(const release of [false,true]){
      const c=build(program,{portable:true,release});
      assert.deepEqual(c.diags.json(),[]);
      const path=join(tmp,'live-'+release+'.html');
      writeFileSync(path,webPage(c));
      const p=await browser.page(pathToFileURL(path).href+'?quality=native&size=320x180');
      try{
        await p.ready(60000);
        if(await p.ev('navigator.hardwareConcurrency<3'))return t.skip('Needs two worker threads and host');
        assert.ok(await p.until('wl.world.compute.stats.mapPool.builds>=3',30000));
        const check=await p.ev(`(async()=>{
          wl.world.pause(true);
          const g=wl.world.compute,pool=g.stats.mapPool;
          const n=pool.builds;
          const old=await g.read('roots');
          // A state can have advanced since the last visible frame.
          // Finish a prepare explicitly and verify the consumed snapshot.
          await g.prepareFrame();g.frame(0);
          const now=await g.read('roots'),phase=wl.io.read('current').current;
          await g.prepareFrame();g.frame(0);
          return {n,oldCount:old[0],pool,result:Array.from(now),phase};
        })()`,30000);
        assert.ok(check.pool.workers>=2&&check.pool.unavailable===0);
        assert.equal(check.oldCount,1);
        assert.equal(check.result[0],1);assert.equal(check.result[1],0);
        assert.ok(Math.abs(check.result[4]+check.phase)<1e-6);
        assert.equal(check.result[5],0);
        assert.equal(check.result[6],1);
        if(!release){
          const reloaded=await p.ev(`(async()=>{
            wl.stop();
            const old=wl.world.compute.stats.mapPool;
            await wl.restart();
            const g=wl.world.compute;
            await wl.step(1);await g.prepareFrame();wl.frame(0);
            return {old:old.workers,fresh:g.stats.mapPool,count:(await g.read('roots'))[0]};
          })()`,60000);
          assert.equal(reloaded.old,0);
          assert.ok(reloaded.fresh.workers>=2);
          assert.equal(reloaded.count,1);
        }
        assert.deepEqual(p.errors(),[]);
      }finally{await p.close();}
    }
  }finally{await browser.close();}
});
