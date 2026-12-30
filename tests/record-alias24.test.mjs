import test from 'node:test';
import assert from 'node:assert/strict';
import {diagnose,mem,overlay,VIEW} from './util.mjs';
import {checkOnly,createCheckSession} from '../src/compile.mjs';

test('an alias to a primitive rejects braces with the constructor location',()=>{
  for(const name of ['i32','f32','vec3','bool']){
    const code='type Item='+name+'\nconst v:Item=Item{}';
    const [d]=diagnose(code+VIEW);
    assert.equal(d.code,'E0212');
    assert.equal(d.line,2);
    assert.equal(d.col,14);
    assert.match(d.message,new RegExp('requires a struct, found '+name));
    const ds=diagnose(code.replace('Item{}','Item{x:missing}')+VIEW);
    assert.ok(ds.some(d=>/missing/.test(d.message)));
    assert.ok(ds.some(d=>d.code==='E0212'&&/requires a struct/.test(d.message)));
  }
});

test('a module can change from record to primitive and back without stale aliases or an exception',()=>{
  const files={'main.wl':'use m from "m.wl" with {Value:vec3}\nstate v:m.Item=m.Item{}'+VIEW};
  const readFile=overlay(files);
  const run=createCheckSession(mem,{readFile,semantic:true,contextCache:'checks'});
  for(const body of ['pub struct Item{x:Value=vec3(0.0)}','pub type Item=f32','pub struct Item{}']){
    files['m.wl']='@option pub type Value=f32\n'+body;
    const d=run();
    assert.deepEqual(d.json(),checkOnly(mem,{readFile}).json());
    if(body.includes('type Item')){
      assert.equal(d.errors.length,1,d.render());
      assert.equal(d.errors[0].code,'E0212');
      assert.ok(!run.context('v').incremental.contextReused);
    }else{
      assert.equal(d.errors.length,0,d.render());
      assert.ok(run.context('v').incremental.contextReused);
    }
  }
});
