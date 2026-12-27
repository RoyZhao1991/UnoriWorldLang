import test from 'node:test';
import assert from 'node:assert/strict';
import {instantiate} from '../wl.mjs';
import {validate} from '../verify/index.mjs';
import {diagnose,VIEW,build,mem,src} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {geometryPages} from '../runtime/render.js';
import {mountWorld} from '../runtime/world.js';
import {createLineage} from '../runtime/lineage.js';
import {createSpatial} from '../runtime/spatial.js';
import {accounting,buildRoute} from './resident-wl-fixture.mjs';

const route=buildRoute(s=>s,{verify:validate});

test('03.04 the authored geometry compiles to three separately addressable fine pages',()=>{
  assert.equal(route.proof.ok,true);
  const {meta}=route;
  const want=meta.state['resident.want'],status=meta.state['resident.status'];
  assert.equal(want.words,3);
  assert.equal(status.words,3);
  assert.equal(meta.nStatic,0);
  assert.equal(meta.universe.geometryBytes,325000);
  assert.ok(meta.vertices*32>65536);
  const {parts}=route.streaming();
  assert.equal(parts.length,3);
  for(const [i,{id,split,page}] of parts.entries()){
    assert.equal(id,i);
    assert.ok(split>0&&page.length>split);
    assert.ok(meta.meshes[i].lods.length>=2);
    assert.deepEqual(meta.residency[i],{ids:[i],want:want.addr+4*i,status:status.addr+4*i});
  }
});

test('03.06 WL alone predicts the correct district four ticks before every seam in both directions',()=>{
  const p=instantiate(route),L=route.meta.layout;
  p.init();
  const count=i=>p.i32[(L.count.addr>>2)+i*route.meta.lodLevels];
  for(let n=0;n<=192;n++){
    p.view(0,640,360);
    const leg=n%96, x=5*Math.min(leg,96-leg);
    assert.equal(p.state('resident.x'),x);
    const next=x+(leg<48?20:-20);
    const visible=[0,120,240].map(c=>+(Math.abs(x-c)<=96));
    const demand=[0,120,240].map((c,i)=>+(visible[i]||Math.abs(next-c)<=96));
    assert.deepEqual(p.state('resident.want'),demand,'step '+n);
    assert.deepEqual([count(0),count(1),count(2)],visible);
    assert.equal(p.i32[L.n_dyn.addr>>2],visible.filter(Boolean).length);
    // CPU-only stepping expresses demand, without falsely reporting a GPU result.
    assert.deepEqual(p.state('resident.status'),[0,0,0]);
    p.tick();
  }
});

const scalar=`
mesh Tile{vert(vec3(0.0));vert(vec3(1.0,0.0,0.0));vert(vec3(0.0,1.0,0.0));tri(0,1,2)}
state want:bool=true
state status:i32=0
reside Tile when want -> status
`;
test('reside accepts a scalar binding and rejects invalid shapes, ambiguous writes and invalid budgets',()=>{
  const {meta}=build(scalar);
  assert.deepEqual(meta.residency,[{ids:[0],want:meta.state['main.want'].addr,status:meta.state['main.status'].addr}]);
  for(const [s,code] of [
    [scalar+'on tick(_dt){status=2}','E0226'],
    [scalar.replace('mesh Tile','mesh Tile[2](k)'),'E0265'],
    [scalar.replace('want:bool=true','want:i32=1'),'E0265'],
    [scalar.replace('status:i32=0','status:f32=0.0'),'E0265'],
    [scalar.replace('state status','input status'),'E0265'],
    [scalar+'reside Tile when want -> status','E0265'],
    [scalar+'storage data:[i32;1]\nreadback tick -> status = data[0]','E0263']
  ])assert.ok(diagnose(s+VIEW).some(d=>d.code===code),s);
  for(const bytes of ['47','48.5','2147483648']){
    assert.ok(diagnose('universe{geometryBytes:'+bytes+'}'+VIEW).some(d=>d.severity==='error'),bytes);
  }
  for(const bytes of ['0','1.5','2147483648']){
    assert.ok(diagnose('universe{geometryHostBytes:'+bytes+'}'+VIEW).some(d=>d.code==='E0260'),bytes);
  }
});

test('03.08 geometryHostBytes accounts for backing, remapping and both index widths before allocating working arrays',()=>{
  const limits={maxBufferSize:1<<20};
  for(const width of [2,4]){
    const sections={vertices:new ArrayBuffer(96),parents:new ArrayBuffer(12),indices:new ArrayBuffer(3*width)};
    const meta={vertices:3,indexFormat:width===2?'uint16':'uint32',meshes:[{base:0,lods:[[0,3]]}],batches:[],lodLevels:1};
    const bytes=96+12+3*width+3*4+3*48+3*width+(width===2?2:0);
    const setup=n=>geometryPages({limits},{...meta,universe:{geometryHostBytes:n}},sections,new Int32Array(0));
    assert.equal(setup(bytes).stats.hostBytes,bytes);
    assert.throws(()=>setup(bytes-1),new RegExp('requires '+bytes+' host bytes, geometryHostBytes limit '+(bytes-1)));
    assert.equal(setup(undefined).stats.hostBytes,bytes);
  }
});

test('03.08 observe and metrics share the same texture, patch and geometry charges without counting host or cinema targets twice',async t=>{
  // World modules share bindings in the generated page. Provide the same two
  // bindings here to test the real report with changing, known byte counts.
  for(const [k,v] of Object.entries({createSpatial,createLineage})){
    const old=globalThis[k];
    globalThis[k]=v;
    t.after(()=>{if(old===undefined)delete globalThis[k];else globalThis[k]=old;});
  }
  const p=instantiate(compile(mem,src(accounting)));
  p.init();p.mem=p.X.memory;p.sections={detail:{stats:{pending:2}}};
  const r={geometry:{hostBytes:7000,active:104,capacity:480},
    patches:{residentBytes:210,indexBytes:45},textures:{stats:{a:{bytes:90},b:{bytes:36}}},
    targetBytes:2000,cinema:{stats:{targetBytes:1300,bytes:40}},gpuTimes:[]};
  const w=await mountWorld(p,r,null,{},false);
  t.after(()=>w.destroy());
  const check=(textures,patches,pending)=>{
    w.report(1,16);
    p.tick();
    const m=w.api.metrics(),total=480+2000+40+textures+patches;
    assert.equal(m.gpuKnownBytes,total);
    assert.equal(m.gpuKnownBytes,Object.values(m.bytes).reduce((a,b)=>a+b,0));
    assert.equal(m.detailPending,pending);
    assert.equal(m.geometryHostBytes,7000);
    assert.deepEqual(p.state('main.geometry'),[104/1048576,480/1048576,7000/1048576,pending]);
    assert.deepEqual(p.state('main.resources'),[textures,patches,total].map(n=>n/1048576));
    return m;
  };
  const first=check(126,255,2);
  r.textures.stats.a.bytes=0;
  r.patches.residentBytes=0;
  p.sections.detail.stats.pending=0;
  check(36,45,0);
  assert.equal(first.bytes.textures,126);
  assert.equal(first.bytes.patches,255);
});
