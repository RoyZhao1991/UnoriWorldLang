// Compare complete examples at fixed native resolution. Queue completion
// includes simulation, rendering and all post passes. It excludes scan-out.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch,stats,diff} from './browser.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {png} from '../src/image.mjs';
import {ROOT} from './util.mjs';
const width=1920,height=1080,dir=mkdtempSync(join(tmpdir(),'wl-native-'));
const b=await launch({width,height,developer:false});
const report={width,height,units:'ms',warmup:12,frames:60,runs:[]};
try{
  for(const name of ['flux','cinema']){
    const file=join(dir,name+'.html');
    writeFileSync(file,webPage(compile(join(ROOT,'examples',name,'main.wl'),{portable:true})));
    const p=await b.page(pathToFileURL(file).href+'?manual=1&size='+width+'x'+height);
    await p.ready(50000);
    await p.settle();
    const before=png(await p.shot()).rgba;
    const result=await p.ev(`(async()=>{
      const q=wl.renderer.device.queue,step=()=>{wl.step(1);wl.frame(0);};
      for(let i=0;i<${report.warmup};i++)step();
      await q.onSubmittedWorkDone();
      const ms=[];
      for(let i=0;i<${report.frames};i++){
        const start=performance.now();step();await q.onSubmittedWorkDone();
        ms.push(+(performance.now()-start).toFixed(3));
      }
      const m=wl.world.metrics();
      return {ms,device:m.adapter,errors:wl.renderer.errors,trap:wl.trap,scale:wl.renderScale,
        resolution:[document.querySelector('canvas').width,document.querySelector('canvas').height],
        bytes:m.gpuKnownBytes,cloud:m.cloud,compute:m.compute,geometry:wl.stats()};
    })()`,120000);
    await b.wait(150);
    const after=png(await p.shot()).rgba;
    const ordered=result.ms.slice().sort((a,b)=>a-b);
    const motion=diff(before,after);
    assert.deepEqual(result.errors,[]);assert.deepEqual(p.errors(),[]);
    assert.ok(!result.trap);assert.equal(result.scale,1);
    assert.deepEqual(result.resolution,[width,height]);
    assert.ok(motion.max>16 && stats(after).std>5);
    if(name==='flux'){
      assert.equal(result.cloud.drawn,131072);
      assert.equal(result.compute.downloaded,0);
    }
    report.runs.push({name,...result,visual:stats(after),motion,
      medianMs:(ordered[29]+ordered[30])/2,p95Ms:ordered[56]});
    await p.close();
  }
  console.log(JSON.stringify(report,null,2));
}finally{await b.close();rmSync(dir,{recursive:true,force:true});}
