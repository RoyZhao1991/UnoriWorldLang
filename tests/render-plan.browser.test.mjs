import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch} from './browser.mjs';
import {ROOT} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {rasterDependencies} from '../src/render-plan.mjs';

test('offline material entries match real WebGPU pipeline requests in the bundled player',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-render-plan-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const browser=await launch({width:384,height:216,developer:false});
  t.after(()=>browser.close());
  for(const file of ['tests/optimization-24h/device-startup/surface.wl','examples/cinema/main.wl',
    'tests/optimization-24h/first-visible/synth.wl']){
    const c=compile(join(ROOT,file),{portable:true});
    const model=rasterDependencies(c.meta);
    const page=join(dir,file.split('/').at(-1)+'.html');
    writeFileSync(page,webPage(c));
    const p=await browser.page(pathToFileURL(page).href+'?manual=1&size=384x216&diagnostics=1');
    await p.ready(40000);
    const trace=await p.ev('wl.diagnostics().devices[0]');
    assert.equal(trace.dropped,0);
    const pending=trace.pipelines.slice();
    for(const {pass,vertex,fragment} of model.pipelines){
      const i=pending.findIndex(q=>q.vertex?.entry===vertex&&(q.fragment?.entry??null)===fragment);
      assert.notEqual(i,-1,JSON.stringify({file,pass,vertex,fragment}));
      assert.ok(!pending[i].error);
      pending.splice(i,1);
    }
    // Also disallow duplicate requests and unexpected material-specific jobs.
    assert.deepEqual(pending.filter(q=>q.materials?.length||
      /^(?:translucent_|motion_fs_)\d+$/.test(q.fragment?.entry)),[]);
    assert.deepEqual(p.errors(),[]);
  }
});
