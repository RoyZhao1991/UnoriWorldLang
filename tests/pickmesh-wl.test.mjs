import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {validate} from '../verify/index.mjs';
import {overlay,run} from './util.mjs';
import {source,mesh} from './pickmesh-wl-reference.mjs';

const file=fileURLToPath(source);

test('09.01 mesh corners keep original OBJ triangle order, independent of renderer LOD or batching',()=>{
  const c=compile(file,{portable:true,verify:validate});
  assert.equal(c.proof.ok,true);
  const {buffers,jobs,readbacks}=c.meta.compute;
  assert.deepEqual(jobs.map(j=>j.name),['intersect','group','nearest']);
  assert.deepEqual(readbacks.map(r=>[r.rate,r.words]),[['tick',4]]);
  const buf=buffers.find(q=>q.name==='corners'),{xyz,tri}=mesh();
  assert.deepEqual([xyz.length,tri.length,buf.count,buf.immutable],[302*3,1800,1800,true]);
  const p=instantiate(c);p.init();p.tick();p.view(0,320,180);
  const addr=c.meta.layout.stats.addr>>2;
  assert.deepEqual(Array.from(p.i32.subarray(addr,addr+2)),[8192,4915200]);
  const start=buf.addr>>2;
  const lohi=p.state('mesh-pick.bounds');
  for(const [i,index] of tri.entries()){
    for(let a=0;a<3;a++){
      const v=p.f32[start+4*i+a];
      assert.equal(v,Math.fround(xyz[index+a]));
      assert.ok(lohi[a]<v&&v<lohi[4+a]);
    }
    assert.equal(p.f32[start+4*i+3],1);
  }
  // The fifth world probe crosses the front instance box, but not its surface.
  assert.ok(.300/.875<lohi[4]&&(.117+.74)/.5625<lohi[5]);
});

test('09.01 a stale mesh corner count identifies the new length at compile time',()=>{
  const readFile=overlay({[file]:s=>s.replaceAll('[vec4;1800]','[vec4;1799]')});
  assert.throws(()=>compile(file,{readFile}),e=>
    e.diags.json().some(d=>d.code==='E0262'&&d.message.includes('1800')));
});

test('09.01 local finite rays preserve world distance, mirrored facing, parallel slabs and tie breaks',()=>{
  const p=run(`
    use p from "std/pickmesh"
    state flags:i32=0
    state out:[vec4;5]=[vec4(0.0);5]
    fn sample(r:p.Ray,obj:i32,ix:i32)->vec4{
      return p.face(r,obj,ix,vec3(-1.0,-1.0,0.0),vec3(1.0,-1.0,0.0),vec3(0.0,1.0,0.0))
    }
    on start{
      let pos=vec3(4.0,3.0,-1.0)
      let tx=Transform{pos:pos,rot:NO_ROTATION,scale:vec3(-2.0,0.5,4.0)}
      let z=vec3(0.0,0.0,-1.0)
      let origin=pos-8.0*z
      let r=p.local(tx,origin,z,8.0,8.0)
      let cut=p.local(tx,origin,z,0.0,3.9)
      let miss=p.local(tx,origin+vec3(2.1,0.0,0.0),z,0.0,10.0)
      let inside=p.local(tx,pos,z,0.0,1.0)
      let stopped=p.local(tx,pos,vec3(0.0),0.0,1.0)
      let flat=p.local(Transform{scale:vec3(0.0,1.0,1.0)},pos,z,0.0,3.0)
      let bad=p.local(Transform{rot:quat(0.0,0.0,0.0,0.0)},pos,z,0.0,3.0)
      let a=vec3(-1.0)
      let b=vec3(1.0)
      if p.overlaps(r,a,b){flags+=1}
      if !p.overlaps(cut,a,b){flags+=2}
      if !p.overlaps(miss,a,b){flags+=4}
      if p.overlaps(inside,a,b){flags+=8}
      if !p.overlaps(stopped,a,b){flags+=16}
      if !p.overlaps(flat,a,b){flags+=32}
      if !p.overlaps(bad,a,b){flags+=64}
      let low=sample(r,3,9)
      let high=sample(r,8,0)
      let first=sample(r,3,4)
      out[0]=p.closer(high,low)
      out[1]=p.closer(p.closer(low,high),first)
      out[2]=p.closer(p.closer(first,high),low)
      out[3]=sample(cut,2,1)
      out[4]=sample(stopped,2,1)
    }
  `);
  assert.equal(p.state('main.flags'),127);
  assert.deepEqual(p.state('main.out'),[3,8,9,-1,3,8,4,-1,3,8,4,-1,-1,0,0,0,-1,0,0,0]);
});
