// The driver feeds input and checks outputs. All graph operations live in WL.
import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT,run,diagnose} from './util.mjs';

const program=i=>join(ROOT,'acceptance','05','05.0'+i+'.wl');
const key=(p,k)=>{p.key(k,1);p.key(k,0);p.tick();};
const view=p=>{p.view(0,1280,720);return p.drain().hud;};

test('05.01–07 author programs pass checked compilation, Wasm execution, HUD and -O0 equivalence',()=>{
  for(let i=1;i<=7;i++){
    const stem='05.0'+i;
    const build=compile(program(i),{verify:validate,portable:true,release:true});
    assert.deepEqual(build.diags.list,[]);
    assert.ok(build.proof.ok,stem);
    assert.equal(build.meta.universe,undefined);
    assert.ok(!webPage(build).includes('createLineage('));
    const p=instantiate(build),q=instantiate(compile(program(i),{opt:false}));
    p.init();q.init();
    assert.equal(p.state(stem+'.ok'),1,stem);
    assert.equal(p.hash(),q.hash(),stem);
    const hud=view(p);
    assert.ok(hud.length);
    assert.deepEqual(hud,view(q));
    if(i===3){
      const l=build.meta.layout.stats;
      assert.equal(p.i32[l.addr>>2],1);
      assert.equal(p.i32[(l.addr>>2)+1],12);
      assert.match(hud[1].text,/375/);
    }
    if(i===4)assert.equal(p.state(stem+'.value'),19);
    if(i===5){
      assert.equal(p.state(stem+'.path'),123);
      assert.equal(p.state(stem+'.depth'),4);
    }
    if(i===7){
      assert.equal(p.state(stem+'.sources'),6);
      assert.equal(p.state(stem+'.sum'),21);
      assert.equal(new Set(hud.slice(1).map(h=>h.text.split(' ')[0])).size,6);
    }
  }
});

test('05.02 next, back and replay preserve the active identity through three chapter representations',()=>{
  const p=instantiate(compile(program(2)));p.init();
  const initial=view(p),hash=p.hash();
  for(let round=0;round<2;round++){
    for(const [k,n] of [['ArrowRight',2],['ArrowRight',3],['ArrowLeft',2],['ArrowLeft',1]]){
      key(p,k);
      assert.equal(p.state('05.02.chapter'),n);
      assert.equal(p.state('05.02.active'),804);
      assert.equal(p.state('05.02.ok'),1);
      assert.match(view(p)[0].text,new RegExp('Chapter '+n+' .*object 804'));
    }
    key(p,'ArrowRight');key(p,'KeyR');
    assert.deepEqual(view(p),initial);
    assert.equal(p.hash(),hash);
  }
});

test('05.06 pointer state survives repeated representation replacement and one-slot generation reuse',()=>{
  const p=instantiate(compile(program(6)));p.init();
  const initial=view(p);
  p.pointer(1,0,0,0,0,0);p.tick();
  assert.equal(p.state('05.06.selected'),0);
  for(let i=1;i<=18;i++){
    key(p,'Space');
    assert.equal(p.state('05.06.revision'),i);
    assert.equal(p.state('05.06.selected'),0);
    assert.equal(p.state('05.06.ok'),1);
    assert.match(view(p)[1].text,/Focus 301.*flags 5/);
  }
  p.pointer(1,0,0,0,0,0);p.tick();
  assert.equal(p.state('05.06.selected'),1);
  assert.deepEqual(view(p)[0],initial[0]);
});

test('05.04 failed transactions leave no records, graph edges or poisoned probe chains',()=>{
  const p=run(`use g from "std/lineage" with {RECORDS:7,EDGES:4,BINDINGS:1}
    state ok:bool=false
    on start{
      g.origin(1,1,1.0)
      // 1, 16 and 31 collide in a table with 15 buckets.
      g.begin(2)
      g.include(1)
      g.produce(16,1.0)
      let hidden= !g.has(16) && g.get(16).id==0
      let dup= !g.produce(16,2.0) && !g.commit()
      let bad= !g.split(1,1,16,2.0,1,3.0) && !g.derive(16,16,3,4.0) && !g.origin(0,1,0.0)
      let retry=g.split(1,1,16,2.0,31,3.0)
      let reject= !g.merge(2,31,31,4,1.0) && !g.merge(2,31,7,4,1.0)
      let failed= !g.begin(0) && g.begin(9) && g.include(1) && g.include(16) &&
        g.produce(46,1.0) && g.produce(61,3.0) && !g.commit()
      ok=hidden && dup && bad && retry && reject && failed && g.size()==3 &&
        !g.has(46) && !g.has(61) && g.merge(46,16,31,9,5.0) && g.origins(46)==1 &&
        g.result(0)==1 && g.result(1)==0 && g.result(-1)==0 && g.parent(46,1)==31 &&
        g.parent(46,2)==0 && !g.derive(61,46,1,1.0) && g.descendants(1)==3 &&
        g.trace(61)==0 && g.via(31)==0 && g.count()==0
    }`);
  assert.equal(p.state('main.ok'),1);
});

test('05.05 multi-input multi-output commits and converging paths preserve the entire ancestry',()=>{
  const p=run(`use g from "std/lineage" with {RECORDS:5,EDGES:6,BINDINGS:1}
    state ok:bool=false
    on start{
      g.origin(2,8,3.0)
      g.origin(3,9,4.0)
      g.begin(10)
      g.include(2)
      g.include(3)
      g.produce(4,7.0)
      g.produce(5,12.0)
      let done=g.commit()
      g.merge(6,4,5,22,19.0)
      ok=done && g.get(5).inputs==2 && g.parent(4,0)==2 && g.parent(5,1)==3 &&
        g.trace(6)==5 && g.via(3)==4 && g.via(4)==6 && g.via(6)==0 &&
        g.descendants(3)==3 && g.origins(6)==2 && g.get(g.result(0)).source==8 &&
        g.get(g.result(1)).source==9 && !g.origin(7,21,0.0) && g.size()==5
    }`);
  assert.equal(p.state('main.ok'),1);
});

test('05.01/03 colliding view keys, slot recycling and independently configured graphs stay isolated',()=>{
  const p=run(`use g from "std/lineage" with {RECORDS:4,BINDINGS:3,EDGES:1}
    use h from "std/lineage" with {RECORDS:2,BINDINGS:1,EDGES:1}
    state ok:bool=false
    on start{
      g.origin(8,91,4.0)
      g.origin(9,92,3.0)
      h.origin(8,99,1.0)
      let a=g.View{kind:g.MODEL,key:1}
      let b=g.View{kind:g.MODEL,key:4}
      let c=g.View{kind:g.MODEL,key:7}
      let d=g.View{scene:2,kind:g.PARTICLE,key:1,generation:5}
      let added=g.bind(8,a) && g.bind(8,b) && g.bind(8,c) && g.bind(8,c)
      let bad= !g.bind(9,c) && !g.bind(8,d) && !g.bind(8,g.View{}) && !g.bind(999,a)
      let drop=g.unbind(b) && !g.unbind(b) && g.resolve(b)==0 && g.bind(9,d)
      let focus=g.focus(8) && !g.focus(18) && g.focused()==8 && g.focus(0)
      ok=added && bad && drop && focus && g.locate(8,0,1).key==1 && g.locate(8,2,0).kind==0 &&
        g.resolve(a)==8 && g.resolve(c)==8 && g.resolve(d)==9 &&
        g.unbind(a) && g.unbind(c) && g.unbind(d) && g.resolve(d)==0 &&
        h.get(8).source==99 && g.get(8).source==91 && h.size()==1
    }`);
  assert.equal(p.state('main.ok'),1);
});

test('05 query scratch and mutations obey simulation effects, pure readers remain available in view',()=>{
  for(const call of ['g.trace(1)','g.origin(1,2,3.0)','g.select(1,true)']){
    const diagnostics=diagnose('use g from "std/lineage"\non view(a){'+call+'}');
    assert.ok(diagnostics.some(d=>d.code==='E0240'),call);
  }
});
