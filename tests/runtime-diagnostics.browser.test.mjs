import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {pngFixture} from './png-fixture.mjs';
import {launch} from './browser.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';

test('portable GPU diagnostics preserve clean release mode, trace maps and restart after device loss',async t=>{
  const folder=mkdtempSync(join(tmpdir(),'wl-diagnostic-'));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  const b=await launch({developer:false,width:320,height:240});
  t.after(()=>b.close());
  const file=join(folder,'fixture.wl');
  writeFileSync(join(folder,'tile.png'),pngFixture(64,64,3,8,new Array(64*(64*3+1)).fill(0)));
  writeFileSync(file,`use s from "std/stock"
texture Tile from "tile.png" nearest
material Panel display {
  varying(v){return vec4(v.uv,0.0,1.0)}
  surface(f){return Surface{albedo:sample2d(Tile,f.attr.xy).xyz,normal:f.normal}}
}
world {place s.Panel with Panel at translate(vec3(0.0))}
on view(_a){camera{eye:vec3(0.0,0.0,1.0),look:vec3(0.0)}}`);
  for(const release of [true,false]){
    const c=compile(file,{portable:true,release});
    const path=join(folder,release?'release.html':'dev.html');
    writeFileSync(path,webPage(c));
    const url=pathToFileURL(path).href;
    if(release){
      const clean=await b.page(url);
      await clean.ready();
      assert.equal(await clean.ev('typeof wl.diagnostics'),'undefined');
      await clean.close();
    }
    const p=await b.page(url+'?diagnostics=1');
    await p.ready();
    assert.ok(await p.until('wl.diagnostics().flow.intervalMs.n>=3'));
    const d=await p.ev('wl.diagnostics()');
    assert.equal(d.schema,1);
    assert.equal(d.startup.mode,'gpu');
    assert.equal(d.startup.generation,d.devices[0].id);
    assert.equal(d.startup.async.complete,true);
    assert.equal(d.startup.async.pending+d.startup.async.failed,0);
    assert.equal(d.startup.async.requests,d.devices[0].pipelines.filter(x=>x.async).length);
    assert.equal(d.startup.drawMs,d.timingsMs.firstSubmit-d.timingsMs.firstDraw);
    assert.equal(d.startup.queueWaitMs,d.timingsMs.firstComplete-d.timingsMs.firstSubmit);
    assert.equal(d.devices[0].capabilities.phase,'startup');
    assert.ok(d.programs.render>0);
    assert.equal(d.programs.failures,0);
    assert.equal(d.devices[0].pipelines.length,d.programs.render+d.programs.compute);
    assert.ok(d.devices[0].modules.some(m=>m.infoMs>=0));
    assert.ok(d.timingsMs.firstSubmit<=d.timingsMs.firstComplete&&d.timingsMs.firstComplete<=d.timingsMs.ready);
    assert.ok(d.flow.fps>0&&d.flow.cpuMs.n>0);
    assert.ok(d.memory.gpuTrackedBytes>0&&d.memory.wasm>0);
    assert.ok(d.textures.some(x=>x.decode?.bytes===64*64*4&&x.upload?.bytes===64*64*4));
    assert.deepEqual(d.failures,[]);
    if(!release){
      await p.ev('wl.renderer.device.destroy()');
      assert.ok(await p.until('wl.recovered===1'));
      const after=await p.ev('wl.diagnostics()');
      assert.deepEqual(after.startup,d.startup);
      assert.equal(after.devices.length,2);
      assert.equal(after.losses[0].reason,'destroyed');
      assert.equal(after.devices[1].capabilities.phase,'recovery');
      assert.equal(after.devices[1].capabilities.lost.reason,'destroyed');
      assert.equal(after.programs.closed,false);
    }
    await p.close();
  }
});
