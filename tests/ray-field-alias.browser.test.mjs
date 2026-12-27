import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {pathToFileURL} from 'node:url';
import {harness} from './compute-harness.mjs';
import {source,grids} from './ray-field-fixture.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

test('07.03 same-named imported fields remain independent after adjacent updates and device replacement',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-field-imports-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  for(const name of ['east','west'])mkdirSync(join(dir,name));
  for(const [name,data] of Object.entries({...grids,'main.wl':source}))writeFileSync(join(dir,name),data);
  const run=await harness(t);
  await run(pathToFileURL(join(dir,'main.wl')),async p=>{
    await p.settle();
    const inspect=async (label,a,b)=>{
      const image=await linearFrame(p,[0,0,320,180]);
      const stats=await p.ev('wl.world.cinema.stats');
      assert.equal(stats.rayTriangles,4);
      assert.deepEqual(await p.ev('[wl.state("main.east.grid")[23],wl.state("main.west.grid")[0]]'),[a,b]);
      assert.equal(await p.ev('wl.world.metrics().bytes.fields'),160);
      assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
      checkLinear(t,image,()=>[a,b,1-a],{label,passes:stats.rayVertexPasses},320*180*3);
      return stats.rayVertexPasses;
    };
    const key=async code=>{await p.key(code,true);await p.key(code,false);await p.ev('wl.step(1)');};
    const passes=await inspect('initial',.25,.75);
    await p.ev(`window.transfers=[];window.original=GPUQueue.prototype.writeBuffer;
      GPUQueue.prototype.writeBuffer=function(buffer,offset,source,from,size){
        if(buffer.size===160&&(buffer.usage&GPUBufferUsage.STORAGE)){
          transfers.push([offset,size*source.BYTES_PER_ELEMENT]);
        }
        return original.apply(this,arguments);
      };true`);
    await key('KeyE');
    assert.equal(await inspect('last word of east',.5,.75),passes+1);
    await key('KeyW');
    assert.equal(await inspect('first word of west',.5,.125),passes+1);
    await p.ev('wl.renderer.device.destroy()');
    for(let i=0;i<100&&!(await p.ev('wl.recovered'));i++)await new Promise(resolve=>setTimeout(resolve,100));
    assert.deepEqual(await p.ev('[wl.lost,wl.recovered]'),[1,1]);
    await p.ev('wl.frame(0)');
    await inspect('rebuilt device',.5,.125);
    const transfers=await p.ev('GPUQueue.prototype.writeBuffer=original;transfers');
    t.diagnostic(JSON.stringify({transfers}));
    assert.deepEqual(transfers,[[92,4],[96,4],[0,96],[96,64]]);
  });
});
