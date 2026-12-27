import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {ROOT,VIEW,diagnose} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {webPage} from '../src/web.mjs';

const file=id=>resolve(ROOT,'acceptance',id.slice(0,2),id+'.wl');
const matrix={
  '01.05':131072,'02.01':1048576,'02.02':4096,'02.03':8192,'02.04':1024,
  '02.05':512,'02.06':5,'02.07':32,'02.08':1024
};
for(const [id,count] of Object.entries(matrix))test(id+' independent WL source validates and exports offline',()=>{
  const c=compile(file(id),{portable:true,verify:validate});
  assert.equal(c.proof.ok,true);
  const {cloud,universe,compute}=c.meta;
  assert.equal(cloud.count,count);
  assert.equal(universe.adaptive,id==='02.08');
  if(id!=='02.08')assert.equal(cloud.density??1,1);
  const html=webPage(c);
  assert.ok(html.includes('createCloud('));
  for(const [key,type] of Object.entries({positions:'vec4',colors:'vec4',rotations:'vec4',scales:'vec4',
    field:'vec4',radii:'f32',data:'i32',flags:'i32'})){
    if(!cloud[key])continue;
    const b=compute.buffers.find(b=>b.name===cloud[key]);
    assert.equal(b.type,type);
    assert.equal(b.count,key==='field'?8:count);
    assert.ok(compute.jobs.some(job=>job.rate==='start'&&job.target===b.name));
  }
  if(id==='01.05'||id==='02.06'){
    const keys=id==='01.05'?['positions','rotations','scales']:['data','radii'];
    for(const key of keys)assert.ok(compute.jobs.some(job=>job.rate==='tick'&&job.target===cloud[key]));
    const exported=compile(file(id),{portable:true,release:true});
    assert.deepEqual(exported.meta.cloud,cloud);
    assert.ok(webPage(exported).includes('bindChannels'));
  }
});

test('per-slot channels reject absent, short and mistyped storage with E0260',()=>{
  const mesh='mesh:[-1,-1,0,1,-1,0,0,1,0],';
  for(const [key,kind] of Object.entries({rotations:'vec4',scales:'vec4',radii:'f32',data:'i32',flags:'i32'})){
    const required=kind==='vec4'?mesh:'';
    const name='channel';
    const check=(type,count,geometry=required)=>diagnose((type?'storage '+name+':['+type+';'+count+']\n':'')+
      'cloud {count:2,'+geometry+key+':"'+name+'"}'+VIEW).filter(d=>d.severity==='error');
    assert.deepEqual(check(kind,2),[]);
    for(const ds of [check(null),check(kind,1),check(kind==='i32'?'f32':'i32',2)]){
      assert.ok(ds.some(d=>d.code==='E0260'&&d.message.includes('cloud.'+key)),key);
    }
    if(required||key==='radii')assert.ok(check(kind,2,required?'':mesh).some(d=>d.code==='E0260'));
  }
});
