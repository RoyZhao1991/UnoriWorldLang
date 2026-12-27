import test from 'node:test';
import assert from 'node:assert/strict';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {VIEW,diagnose,run} from './util.mjs';

test('02.05 candidate limit is an explicit, checked contract',()=>{
  for(const fields of [
    'contactLimit:0,collision:0.5','contactLimit:513,collision:0.5',
    'contactLimit:10.1,collision:0.5','contactLimit:42',
    'contactLimit:42,collision:0.5,positions:"src"'
  ]){
    const ds=diagnose('storage src:[vec4;512]\ncloud{count:512,'+fields+'}'+VIEW);
    assert.ok(ds.some(d=>d.code==='E0260'&&d.message.includes('contactLimit')),fields);
  }
  for(const n of [1,512])assert.deepEqual(diagnose('cloud{count:512,contactLimit:'+n+',collision:0.5}'+VIEW),[]);
});

test('02.05 shipping programs verify and use either built-in or externally integrated positions',()=>{
  for(const [path,expected] of [['../acceptance/02/02.05.wl',512],['./collision-wl-external.wl',65536]]){
    const c=compile(new URL(path,import.meta.url).pathname,{verify:validate,portable:true,release:true});
    assert.ok(c.proof.ok);assert.equal(c.meta.cloud.count,expected);
    if(expected===512){assert.equal(c.meta.cloud.contactLimit,512);assert.ok(c.meta.observe);}
    else{
      assert.equal(c.meta.cloud.positions,'pos');
      assert.deepEqual(c.meta.compute.jobs.map(k=>k.name),['startPos','startSpeed','bounce','move']);
    }
  }
});

test('02.05 pair operator excludes self, preserves symmetric momenta and handles coincident bodies',()=>{
  const p=run(`
    use c from "std/contacts"
    state pairs:[vec3;6]=[vec3(0.0);6]
    on start{
      let d=vec3(-0.5,0.0,0.0)
      let v=vec3(2.0,0.0,0.0)
      pairs[0]=c.velocityDelta(0,1,d,v,1.0,0.0,1.0,0.1)
      pairs[1]=c.velocityDelta(1,0,-d,-v,1.0,0.0,1.0,0.1)
      pairs[2]=c.velocityDelta(2,2,d,v,1.0,0.0,1.0,0.1)
      pairs[3]=c.velocityDelta(3,4,d,v,0.5,1.0,1.0,0.1)
      pairs[4]=c.velocityDelta(4,5,vec3(0.0),vec3(0.0),2.0,4.0,1.0,0.125)
      pairs[5]=c.velocityDelta(5,4,vec3(0.0),vec3(0.0),2.0,4.0,1.0,0.125)
    }`);
  assert.deepEqual(p.state('main.pairs').map(x=>x+0),[-2,0,0,2,0,0,0,0,0,0,0,0,-1,0,0,1,0,0]);
});
