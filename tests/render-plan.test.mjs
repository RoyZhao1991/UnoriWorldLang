import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {ROOT,build} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {inspectRender,parseViewport,rasterDependencies,rasterView,selectRender} from '../src/render-plan.mjs';

const strip=resolve(ROOT,'tests/optimization-24h/first-visible/synth.wl');
const panels=resolve(ROOT,'tests/optimization-24h/device-startup/surface.wl');
const cli=(file,...args)=>execFileSync(process.execPath,[resolve(ROOT,'wl.mjs'),'inspect',file,'--render-plan',...args],
  {encoding:'utf8',stdio:'pipe'});

test('inspect material work separately from host visibility, with source IDs preserved',()=>{
  const r=inspectRender(compile(strip,{portable:true}),'1920x1080',instantiate);
  assert.deepEqual(r.counts,{shadow:1,main:75,mirror:75,identity:0,cinema:0});
  assert.equal(r.pipelines[0].materials.length,75);
  const s=selectRender(r,{compact:true});
  assert.deepEqual(s.totals,{materials:75,batches:78,textures:0,pipelines:151});
  assert.deepEqual(s.view.candidates.main,{materials:4,slots:5,textures:0});
  assert.deepEqual(s.view.candidates.mirror,s.view.candidates.main);
  assert.equal(s.view.candidates.shadow2.materials,2);
  assert.equal(s.materials,undefined);
  const f=selectRender(r,{focus:'Mat0'});
  assert.deepEqual(f,selectRender(r,{focus:String(f.material.id)}));
  assert.deepEqual(f.pipelines.map(p=>p.pass),['shadow','mirror','main']);
  assert.equal(f.pipelines[0].materials.length,75);
  for(const group of Object.values(f.view.candidates))for(const {batch} of group)
    assert.ok(f.batches.some(b=>b.id===batch&&b.material===f.material.id));
  assert.equal(selectRender(r),r);
  assert.throws(()=>selectRender(r,{focus:'Mat700'}),/Unknown/);
});

test('slot counts are produced by the compiled view and do not imply fragment coverage',()=>{
  const r=JSON.parse(cli(panels,'--viewport','3840x2160','--focus','A'));
  assert.equal(r.view.source,'initial-wasm-counts');
  assert.equal(r.material.name,'A');
  assert.deepEqual(r.batches,[{id:0,material:0,mesh:0}]);
  assert.deepEqual(r.material.textures,[0]);
  assert.deepEqual(r.textures[0].materials,[0]);
  assert.equal(r.textures[0].name,'First');
  assert.deepEqual(r.view.candidates.main,[{batch:0,level:2,instances:1}]);
  assert.deepEqual(r.view.candidates.shadow0,[]);
  assert.deepEqual(r.pipelines[0].materials,[0,1]);
  const c=build('');
  assert.deepEqual(inspectRender(c,'4x4',instantiate).view.candidates.main.rows,[]);
  const reject=()=>assert.fail('must not execute the uninitialized world');
  for(const field of ['presentation','universe','imprints','layoutFits']){
    const result=inspectRender({meta:{...c.meta,[field]:true}},'640x480',reject);
    assert.equal(result.view.source,'requires-host');
    assert.equal(selectRender(result,{compact:true}).view.candidates,undefined);
  }
  assert.equal(inspectRender(c,undefined,reject).view,undefined);
});

test('surface, depth-only, display, transparent and medium work are distinct',()=>{
  const entry={vs:'vs',fs:'fs',mv:'mv',mf:'mf',sh:'sh'};
  const meta={reflection:true,cinema:{oit:true},materials:[
    {entry,name:'one'},{entry:{sh:'depth'},name:'two'},{entry,medium:'layer'},
    {entry,blend:true},{entry:{...entry,identity:'direct'},display:true,name:'one'},{entry,name:'unused'}
  ],batches:[0,1,2,3,4].map(mat=>({mat,mesh:1}))};
  const a=rasterDependencies(meta);
  assert.deepEqual(a.counts,{shadow:2,main:4,mirror:3,identity:1,cinema:2});
  assert.deepEqual(a.pipelines.filter(p=>p.pass==='cinema').map(p=>[p.vertex,p.fragment]),
    [['motion_vs_0','motion_fs_0'],['vs','translucent_3']]);
  assert.deepEqual(a.materials[5].pipelines,[]);
  assert.throws(()=>selectRender(a,{focus:'one'}),/Ambiguous.*0, 4/);
  assert.equal(selectRender(a,{focus:'4'}).material.id,4);
  assert.equal(rasterDependencies({...meta,cinema:{oit:false}}).counts.cinema,1);
  const direct=rasterDependencies({...meta,reflection:false,output:'direct'});
  assert.deepEqual(direct.counts,{shadow:0,main:1,mirror:0,identity:1,cinema:0});
  assert.throws(()=>rasterDependencies({...meta,materials:[{entry,textures:[3]}],batches:[]}),/Unknown texture/);
});

test('visibility memory, viewport range and contradictory CLI options fail explicitly',()=>{
  assert.deepEqual(parseViewport('2160x3840'),{width:2160,height:3840});
  for(const v of ['004x4','640','9x3','4097x5','4096x4096','1.5x1','80x120@2'])
    assert.throws(()=>parseViewport(v),/viewport/);
  const meta={batches:[{mat:0}],materials:[{}],lodLevels:1,layout:{count:{addr:0,words:4}}};
  assert.throws(()=>rasterView(meta,new Int32Array(3),{}),/layout/);
  assert.throws(()=>rasterView(meta,Int32Array.of(1,0,-1,0),{}),/instance count/);
  for(const opts of [['--compact','--focus','A'],['--focus'],['--wgsl'],['--compact','--compact'],['--viewport','--compact']])
    assert.throws(()=>cli(panels,...opts),e=>e.status===1&&/render-plan|requires exactly/.test(e.stderr));
});
