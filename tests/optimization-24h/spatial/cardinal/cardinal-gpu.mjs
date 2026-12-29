import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {webPage} from '../../../../src/web.mjs';
import {compile as reference} from '../../../../src/compile.mjs';
import {launch} from '../../../../src/chrome.mjs';
import {cases,check,measure,lanes} from '../../../oriented-contact-cases.mjs';
import {sha} from '../harness.mjs';
import {trial,candidate,project} from './cardinal-source.mjs';
const rows=cases(),outputs=[],out={project,utc:new Date(),node:process.version,frames:rows.length/lanes,lanes,variants:[]};
const dir=mkdtempSync(join(tmpdir(),'wl-plane-'));
let chrome;
try{
  chrome=await launch({width:320,height:180,developer:false});
  for(const compiler of [reference,candidate]){
    const w=trial(compiler),file=join(dir,'case'+outputs.length+'.html');
    writeFileSync(file,webPage(w.c));
    const page=await chrome.page(pathToFileURL(file).href+'?manual=1&size=320x180');
    const gpu=measure(),vsCpu=measure(),frames=[];
    try{
      await page.ready();
      const info=await page.ev('wl.renderer.info');
      assert.equal(info.fallback,false);
      for(let frame=0;frame<rows.length/lanes;frame++){
        const batch=rows.slice(frame*lanes,(frame+1)*lanes);
        const data=batch.flatMap(row=>row.data.flat());
        await page.ev('wl.world.compute.write("poses",'+JSON.stringify(data)+');wl.world.compute.tick(1/60);0');
        const bits=await page.ev('wl.world.compute.read("observed").then(a=>Array.from(new Uint32Array(a.buffer,a.byteOffset,a.length)))');
        assert.equal(bits.length,lanes*12);
        const words=new Uint32Array(bits);
        frames.push(Buffer.from(words.buffer));
        const result=new Float32Array(words.buffer);
        for(const [i,row] of batch.entries()){
          const v=[0,1,2].flatMap(k=>Array.from(result.slice(4*(k*lanes+i),4*(k*lanes+i+1))));
          check(gpu,row,v);check(vsCpu,{...row,expected:w.run(row.data)},v);
        }
      }
      assert.deepEqual(await page.ev('wl.renderer.errors'),[]);
      assert.deepEqual(page.errors(),[]);
      const bytes=Buffer.concat(frames);
      outputs.push(bytes);
      out.variants.push({info,gpu,vsCpu,bytes:bytes.length,digest:sha(bytes),view:sha(w.c.wgsl),jobs:w.c.meta.compute.jobs.map(j=>sha(j.code))});
    }finally{await page.close();}
  }
  out.equal=outputs[0].equals(outputs[1]);
  console.log(JSON.stringify(out));
  assert.equal(out.equal,true);
}finally{
  await chrome?.close();
  rmSync(dir,{recursive:true,force:true});
}
