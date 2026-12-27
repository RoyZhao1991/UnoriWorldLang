import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {ports} from '../runtime/ports.js';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT,run} from './util.mjs';

test('09.01–05 compile standalone, verify CPU code and declare only the expected tick readbacks',()=>{
  for(let i=1;i<=5;i++){
    const c=compile(join(ROOT,'acceptance','09','09.0'+i+'.wl'),{verify:validate,portable:true});
    assert.equal(c.proof.ok,true);
    const plan=c.meta.compute;
    assert.ok(plan.jobs.every(j=>!j.rank));
    assert.deepEqual(plan.readbacks.map(r=>r.rate),plan.readbacks.map(()=>'tick'));
    const words=plan.readbacks.map(r=>r.words);
    assert.deepEqual(words,[[4],[4],[2048,1,1],[16,4],[4,4]][i-1]);
    const p=instantiate(c);p.init();p.tick();p.view(0,320,320);
  }
});

test('09.01 nearest hit is independent of group order, coplanar ties favor smaller ID',()=>{
  const p=run(`
    use s from "std/selection"
    state h:[vec4;8]=[vec4(0.0);8]
    fn intersect(id:i32,z:f32,near:f32,far:f32)->vec4{
      return s.triangle(id,vec3(0.0,0.0,z),vec3(0.0,0.0,-1.0),
        vec3(-1.0,-1.0,0.0),vec3(1.0,-1.0,0.0),vec3(0.0,1.0,0.0),near,far)
    }
    on start{
      let a=intersect(11,2.0,0.1,4.0)
      let b=intersect(5,1.0,0.1,4.0)
      let c=intersect(2,1.0,0.1,4.0)
      h[0]=s.nearest(s.nearest(c,b),a)
      h[1]=s.nearest(b,s.nearest(a,c))
      h[2]=s.nearest(a,b)
      h[3]=intersect(1,1.0,2.0,3.0)
      h[4]=intersect(1,4.0,2.0,3.0)
      h[5]=intersect(1,-1.0,0.1,3.0)
      h[6]=s.triangle(3,vec3(0.0),vec3(1.0,0.0,0.0),vec3(0.0),vec3(0.0),vec3(0.0),0.0,1.0)
      h[7]=s.nearest(s.miss(),a)
    }
  `);
  const records=p.state('main.h');
  const ids=records.filter((_,i)=>i%4===0);
  assert.deepEqual(ids,[2,2,5,-1,-1,-1,-1,11]);
  assert.deepEqual(records.slice(0,4),[2,1,.25,.5]);
});

test('09.02–03 projection round-trips a non-axis-aligned pointer, region and data tests combine',()=>{
  const p=run(`
    use s from "std/selection"
    use m from "std/mechanics"
    state q:vec3=vec3(0.0)
    state check:i32=0
    on start{
      let cam=Camera{eye:vec3(-1.0,2.0,3.0),look:vec3(4.0,1.0,-2.0),fov:62deg}
      let d=m.ray(cam,vec2(0.26,-0.32))
      q=s.project(cam.eye,cam.look-cam.eye,cam.up,tan(cam.fov*0.5),cam.eye+d*3.0)
      if s.rect(q.xy,vec2(0.3,-0.4),vec2(0.2,-0.3)){check+=1}
      if s.crossing(q.xy,vec2(0.7,1.0),vec2(0.5,-1.0)){check+=2}
      if !s.crossing(q.xy,vec2(0.8,1.0),vec2(0.6,1.0)){check+=4}
      if s.matches(7,5,0.4,0.4,0.5) && !s.matches(6,5,0.4,0.1,0.7){check+=8}
    }
  `);
  const [x,y,z]=p.state('main.q');
  assert.ok(Math.abs(x-.26)<1e-5&&Math.abs(y+.32)<1e-5&&z>0);
  assert.equal(p.state('main.check'),15);
});

test('09.04–05 refraction handles total internal reflection and picking rejects stale identities',()=>{
  const p=run(`
    use s from "std/selection"
    state a:vec3=vec3(0.0)
    state b:vec3=vec3(0.0)
    state live:bool=false
    on start{
      let n=vec3(0.0,0.0,1.0)
      let d=vec3(0.8,0.0,-0.6)
      a=s.transmit(d,n,0.75)
      b=s.transmit(d,n,1.5)
      let h=vec4(7.0,1.0,4.0,0.0)
      live=s.current(7,4,h) && !s.current(6,4,h) && !s.current(7,3,h) && !s.current(-1,0,s.miss())
    }
  `);
  const [x,y,z]=p.state('main.a');
  assert.ok(Math.abs(x-.6)<1e-6&&y===0&&Math.abs(z+.8)<1e-6);
  assert.deepEqual(p.state('main.b'),[0,0,0]);
  assert.equal(p.state('main.live'),1);
});

// Reuse the exact WL query bodies in a serial CPU fixture. This provides
// numerical coverage when a machine has no graphics adapter. Dispatch and
// readback behavior are covered separately by the Chrome tests.
function serial(id){
  const source=readFileSync(join(ROOT,'acceptance','09','09.0'+id+'.wl'),'utf8');
  const end=id===4?'material Layer':'cloud {';
  const jobs=[];
  const code=source.slice(0,source.indexOf(end))
    .replace(/^storage (\w+):\[vec4;(\d+)\].*$/gm,'state $1:[vec4;$2]=[vec4(0.0);$2]')
    .replace(/^compute (\w+)\((\w+)(,tick)?\) tick -> (\w+)\s*\{/gm,(_,name,index,counter,buffer)=>{
      jobs.push(`for i in 0..len(${buffer}){${buffer}[i]=${name}(i${counter?',stepNo':''})}`);
      return `fn ${name}(${index}:i32${counter?',tick:i32':''})->vec4{`;
    })
    .replace(/^readback .*$/gm,'')
    .replace('on tick(_dt){','fn prepare(dt0:f32){').replace('on tick(dt){','fn prepare(dt:f32){');
  const cpu=id===4?'for j in 0..2{controls[j]=params[j]}':'command[0]=request;pointer0[0]=lookup';
  const mirror=id===4?'for j in 0..4{picked[j]=traces[j]};ids=order[0]':'tracked=lock[0];anchor=target[0]';
  const p=run(code+`
    state stepNo:i32=0
    on tick(_dt){
      prepare(_dt)
      ${cpu}
      ${jobs.join('\n')}
      ${mirror}
      stepNo+=1
    }
  `,0);
  const {api}=ports(p);
  return input=>{api.write(input);p.tick();return api.read()};
}

test('09.04 actual WL ray body follows a refracted hit through a narrow panel',()=>{
  const pick=serial(4);
  assert.deepEqual(pick({}).ids,[0,3,2,-1]);
  assert.deepEqual(pick({through:true}).ids,[0,3,2,1]);
  assert.deepEqual(pick({through:false,cutoff:.5}).ids,[3,2,-1,-1]);
  assert.deepEqual(pick({ior:1}).ids,[2,-1,-1,-1]);
  assert.deepEqual(pick({layers:2}).ids,[-1,-1,-1,-1]);
  assert.deepEqual(pick({through:true}).ids,[1,-1,-1,-1]);
  assert.deepEqual(pick({cursor:[1,1]}).ids,[-1,-1,-1,-1]);
});

test('09.05 actual WL selection body follows movement and invalidates stale slots',()=>{
  const pick=serial(5);
  const a=pick({});
  assert.deepEqual(a.tracked,[36,0,1,1]);
  assert.ok(pick({}).anchor[0]>a.anchor[0]);
  assert.equal(pick({epoch:2}).tracked[0],-1);
  assert.equal(pick({epoch:1}).tracked[0],-1);
  assert.deepEqual(pick({reselect:true,epoch:2,slot:9}).tracked,[9,0,2,1]);
});
