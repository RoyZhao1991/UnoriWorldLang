import test from 'node:test';
import assert from 'node:assert/strict';
import {run,build,diagnose,VIEW,mem,overlay} from './util.mjs';
import {editSession} from '../src/edit-session.mjs';
import {explainImpact} from '../src/impact.mjs';

test('indexed choices describe other positions without changing a live selection',()=>{
  const code=`@choices("木","石","水") @keys("KeyN") state finish=1
@choices("断","通") state live=false
state saved=0
on tick(dt){
  print("{finish.label} {finish.labels[saved]} {live.labels[1]} {live.label}")
  saved=finish
}`;
  for(const opt of [true,false]){
    const p=run(code,1,{opt});
    assert.deepEqual(p.drain().prints,['石 木 通 断']);
    for(const x of ['水 石 通 断','木 水 通 断','石 木 通 断']){
      p.key('KeyN',1);p.key('KeyN',0);p.tick();
      assert.deepEqual(p.drain().prints,[x]);
    }
  }
});

test('row projections and imported declarations share checked label lookup',()=>{
  const files={'dial.wl':`pub const stops:[i32]=["冷":4,"暖":6,"热":9]
@choices(stops.labels) pub state mode=1
pub const labels:[i32]=[24,37]`};
  const code=`use dial from "dial.wl"
state i=0
on tick(dt){
  print("{dial.mode.labels[i]} {dial.stops.labels[i]} {dial.labels[1]}")
  i+=1
}`;
  const p=run(code,3,{},files);
  assert.deepEqual(p.drain().prints,['冷 冷 37','暖 暖 37','热 热 37']);
  assert.throws(()=>p.tick(),/index out of range/);
  assert.ok(diagnose(code+VIEW,{'dial.wl':files['dial.wl'].replace('pub state','state')}).some(e=>e.code==='E0204'));
});

test('direct subscripts require in-range i32, current label retains its fallback',()=>{
  for(const index of ['-1','2','false','1.0']){
    const d=diagnose('@choices("甲","乙") state mode=0\non tick(dt){print("{mode.labels['+index+']}")}'+VIEW);
    assert.ok(d.some(e=>e.level!=='warning'),index);
  }
  const invalid=diagnose('@range(0,7,1) state mode=1\non tick(dt){print("{mode.labels[0]}")}'+VIEW);
  assert.ok(invalid.some(e=>e.code==='E0481'&&e.message.includes('@choices')));
  const p=run('@choices("x","y") state mode=1\non tick(dt){mode=9;print("{mode.label} {mode.labels[0]}")}');
  assert.deepEqual(p.drain().prints,['? x']);
});

test('declaration context is static, the supplied index is the only state read',()=>{
  const code='@choices("待命","启动") state mode=0\nstate past=1\non tick(dt){print("{mode.labels[past]}")}';
  const c=build(code);
  const d=explainImpact(c.prog,c.diags,'mode').direct;
  assert.deepEqual(d.map(x=>[x.domain,x.read]),[[[3],undefined]]);
  assert.deepEqual(explainImpact(c.prog,c.diags,'past').direct[0].read,[3]);
  const query=editSession(mem,{semantic:true,readFile:overlay({'main.wl':code+VIEW})});
  const sites=query({context:'mode'}).context.sites;
  assert.deepEqual(sites.map(s=>s.role),['definition','domain labels']);
  assert.deepEqual(query({context:{at:['main.wl',3,28]}}).context.sites,sites);
  assert.deepEqual(query({text:code.replace('启动','过载')+VIEW}).errors,[]);
  assert.ok(query({context:'mode'}).context.ok);
  assert.ok(query({text:code.replace('@choices("待命","启动") ','')+VIEW}).errors.length);
});

test('an ordinary local field and a visible choice with the same name retain lexical meaning',()=>{
  const d=diagnose(`@choices("甲","乙") state category=1
on tick(dt){
  let category=5
  print("{category.labels[0]}")
}`+VIEW);
  assert.ok(d.length);
});

test('indexed choice names cannot leak as numeric or first-class string values',()=>{
  for(const command of ['print("{mode.labels[1]:.1}")','print("{mode.labels[0]?x:y}")','let row=mode.labels[1]']){
    const d=diagnose('@choices("队列","执行") output mode=1\non tick(dt){'+command+'}'+VIEW);
    assert.ok(d.some(e=>e.code==='E0485'),JSON.stringify(d));
  }
});

test('repeated labels across domains and pre-interned text preserve order',()=>{
  const code=`@choices("阳","阴") state flag=true
@choices("阴","雨","雪") output skyMode=0
state i=0
on tick(dt){
  print("阴")
  print("{flag.labels[i%2]} {skyMode.labels[i]} {flag.labels[1]}")
  i+=1
}`;
  for(const opt of [true,false]){
    const p=run(code,3,{opt});
    assert.deepEqual(p.drain().prints,['阴','阳 阴 阴','阴','阴 雨 阴','阴','阳 雪 阴']);
  }
});
