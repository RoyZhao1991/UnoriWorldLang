// Check overlapping requests, physical rotation, duplicate material and
// texture IDs, and settlement after an unrelated visit or a device loss.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {compile} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {player} from './player.mjs';
import {runtimeDiagnostics} from '../../runtime/diagnostics.js';
import {gpuPrograms} from '../../runtime/programs.js';
const trace=runtimeDiagnostics(),a=trace.visit(0),b=trace.visit(1),c=trace.visit(0);
const old=trace.shared({phase:'startup'}),jobs=[];
const dev={createShaderModule:()=>({getCompilationInfo:async()=>({messages:[]})}),
  createRenderPipelineAsync(){const pending=Promise.withResolvers();jobs.push(pending);return pending.promise;}};
const api=gpuPrograms(dev,{trace:old.unassigned,scoped:true,limit:1});
assert.equal(gpuPrograms(dev),api);
function attach(scope,name){
  const probe=old.bind(scope,{materials:[{name,entry:{fs:'shade'}}]});
  const library=api.scoped(probe);
  const module=library.createShaderModule({code:'fn shade(){}'});
  const cache=library.cache('shadow');
  cache.has('entry');cache.set('entry',true);
  if(name==='A')cache.has('entry');
  return ()=>library.createRenderPipelineAsync({vertex:{module,entryPoint:'v'},fragment:{module,entryPoint:'shade'}});
}
const A=attach(a,'A'),B=attach(b,'B'),C=attach(c,'C');
const p=A(),q=B(),r=A(),s=C();
jobs[3].resolve();jobs[0].resolve();jobs[2].resolve();
await Promise.all([p,r,s]);
trace.shared({phase:'recovery'});
jobs[1].reject(Error('late'));await assert.rejects(q,/late/);
a.decoded(0,2,100);b.decoded(0,3,200);c.decoded(0,4,300);
a.texture(0,'upload',trace.clock(),100);
const data=trace.report();
assert.equal(data.devices.length,2);
assert.equal(data.devices[1].pipelines.length,0);
const g=data.devices[0];
assert.deepEqual(g.pipelines.map(p=>[p.generation,p.scene,p.visit,p.materials[0].name,p.fragment.module]),
 [[1,0,1,'A',1],[1,1,2,'B',2],[1,0,1,'A',4],[1,0,3,'C',3]]);
assert.deepEqual(g.modules.map(m=>[m.id,m.origin,m.visit]),[[1,1,1],[2,2,2],[3,3,3],[4,1,1]]);
assert.equal(g.caches.shadow.hits,1);
assert.deepEqual(g.visits.map(v=>v.caches.shadow.lookups),[2,1,1]);
assert.equal(data.failures[0].visit,2);
assert.equal(data.failures[0].generation,1);
assert.deepEqual(data.textures.map(t=>[t.id,t.scene,t.visit,t.decode.bytes,t.upload?.bytes]),[
 [0,0,1,100,100],[0,1,2,200,undefined],[0,0,3,300,undefined]]);
assert.equal(api.report().render,4);assert.equal(api.report().rotations,1);
api.close();assert.throws(A,/closed/);

const root=fileURLToPath(new URL('root.wl',import.meta.url));
for(const release of [false,true]){
  const html=webPage(compile(root,{portable:true,release}));
  const page=await player(html,{diagnostics:true,manual:!release});
  const {wl}=page;
  const first=wl.diagnostics();
  assert.equal(first.devices.length,1);
  assert.ok(first.startup.async.requests>0);
  assert.equal(first.startup.generation,1);
  assert.equal(first.scenes.visit,1);
  for(const [code,id] of [['Digit1',1],['Digit0',0]]){
    page.key(code);
    if(release)await page.step();else wl.step(1);
    await wl.scenes.settled();
    const d=wl.diagnostics();
    assert.equal(d.devices.length,1);
    const current=d.devices[0];
    assert.equal(d.scenes.current,id);
    assert.equal(d.scenes.visit,id===1?2:3);
    assert.equal(current.pipelines.length,d.programs.render+d.programs.compute);
    assert.equal(current.modules.length,d.programs.modules);
    assert.ok(current.pipelines.some(p=>p.visit===d.scenes.visit&&p.scene===id));
    assert.deepEqual(first.startup,d.startup);
  }
}

// A visible program can outlive its device. Its visit, common image id,
// compiler entry and module number must not hide the earlier generation.
const lost=await player(webPage(compile(root,{portable:true})),{diagnostics:true});
const firstReady=lost.wl.diagnostics().startup;
lost.opened[0].dev.destroy();
for(let n=0;n<1000&&!lost.wl.recovered;n++)await new Promise(done=>setImmediate(done));
assert.equal(lost.wl.recovered,1);
const recovered=lost.wl.diagnostics();
assert.deepEqual(firstReady,recovered.startup);
assert.equal(recovered.devices.length,2);
assert.equal(recovered.scenes.visit,2);
for(const g of recovered.devices){
  assert.ok(g.pipelines.length>0);
  assert.ok(g.pipelines.every(p=>p.generation===g.id&&p.visit===g.id&&p.scene===0));
}
