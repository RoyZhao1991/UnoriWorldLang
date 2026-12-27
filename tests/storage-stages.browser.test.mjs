import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {harness} from './compute-harness.mjs';

const gpu=`storage sequence:[i32;1]
compute walk(i) tick -> sequence {return (sequence[i]+1)%5}
fn positionIndex()->f32{return f32(sequence[0])}`;
const cpu=`state sequence:i32=0
on tick(_dt){sequence=(sequence+1)%5}
uniform progress:f32=0.0
fn positionIndex()->f32{return progress}`;
const scene=`use s from "std/stock"
universe {adaptive:false}
${gpu}
mesh Card {
  displaced(1.6,1.6)
  let n=vec3(0.0,0.0,1.0)
  let a=vert_full(vec3(-0.5,-0.5,0.0),n,vec2(0.0,1.0))
  let b=vert_full(vec3( 0.5,-0.5,0.0),n,vec2(1.0,1.0))
  let c=vert_full(vec3( 0.5, 0.5,0.0),n,vec2(1.0,0.0))
  let d=vert_full(vec3(-0.5, 0.5,0.0),n,vec2(0.0))
  quad(a,b,c,d)
}
material Ink {
  displace(v){return vec3((positionIndex()-2.0)*0.6,0.0,0.0)}
  varying(v){return vec4(v.uv,0.125+0.16*positionIndex(),1.0)}
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:vec3(f.attr.z,0.12,0.8)}}
}
material Silver {
  surface(f){return Surface{normal:f.normal,metal:1.0,rough:0.12,albedo:vec3(1.0)}}
}
sky(_d,lighting){
  let t=positionIndex()/4.0
  return if lighting {vec3(0.2+0.7*t,0.1,1.0-0.65*t)} else {vec3(0.04,0.12+0.08*t,0.08)}
}
world {
  place Card with Ink at transform(vec3(0.0,0.32,0.0),NO_ROTATION,vec3(0.5,0.6,1.0))
  place s.Panel with Silver at transform(vec3(0.0,-0.54,0.0),NO_ROTATION,vec3(3.5,0.58,1.0))
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:1.0}
  grade{bloom:0.0,vignette:0.0}
}`;
const rgb=(img,x,y)=>[...img.subarray((y*320+x)*4,(y*320+x)*4+3)];
const samples=(img,phase)=>({sky:rgb(img,10,10),card:rgb(img,160+(phase-2)*54,61),light:rgb(img,160,140)});
const digest=img=>createHash('sha256').update(img).digest('hex');

test('primary storage drives displacement, varying, visible sky and filtered lighting without cinema',async t=>{
  const run=await harness(t);
  const oracle=scene.replace(gpu,cpu).replace('on view(_a){','on view(_a){\n  progress=f32(sequence)');
  const steps=[0,2,1,1,1];
  const refs=[];
  await run({source:oracle},async p=>{
    await p.settle();
    for(const n of steps){
      await p.ev('wl.step('+n+')');
      refs.push(await p.pixels());
    }
  });
  await run({source:scene},async p=>{
    await p.settle();
    let phase=0,last,prior;
    const stats=()=>p.ev(`(()=>{
      const c=wl.world.compute;
      const {dispatches,uploaded,downloaded}=c.stats;
      return {slot:c.buffer("sequence").label,dispatches,uploaded,downloaded};
    })()`);
    for(const [i,n] of steps.entries()){
      await p.ev('wl.step('+n+')');
      phase=(phase+n)%5;
      const img=await p.pixels();
      const s=await stats(),current=samples(img,phase);
      const hash=digest(img);
      t.diagnostic(JSON.stringify({phase,n,...s,...current,hash}));
      assert.equal(hash,digest(refs[i]));
      assert.equal(s.uploaded,0);
      assert.equal(s.downloaded,0);
      assert.equal(s.dispatches,(last?.dispatches??0)+n);
      assert.ok(current.card[2]>185);
      if(last){
        assert.equal(s.slot===last.slot,n%2===0);
        // Project the previous centre through the camera, 90 pixels per world unit.
        assert.ok(rgb(img,160+(prior.phase-2)*54,61)[2]<100);
        const sign=phase>prior.phase?1:-1;
        assert.ok(sign*(current.card[0]-prior.card[0])>5);
        assert.ok(sign*(current.sky[1]-prior.sky[1])>3);
        assert.ok(sign*(current.light[0]-prior.light[0])>5);
      }
      last=s;
      prior={phase,...current};
    }
    assert.equal(digest(refs[0]),digest(refs.at(-1)));
    // Alter and restore the active slot in place. No bind group swap can
    // invalidate the sky here, so the write itself must be observed.
    await p.ev('wl.world.snapshot().then(s=>{window.pose=s})');
    await p.ev('wl.step(2)');
    assert.equal(digest(await p.pixels()),digest(refs[1]));
    await p.ev('wl.world.restore(pose)');
    assert.equal(digest(await p.pixels()),digest(refs[0]));
    await p.ev('wl.step(2)');
    assert.equal(digest(await p.pixels()),digest(refs[1]));
    const replay=await stats();
    t.diagnostic(JSON.stringify({replay}));
    assert.deepEqual(replay,{slot:last.slot,dispatches:last.dispatches+4,uploaded:4,downloaded:4});
    assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
  });
});
