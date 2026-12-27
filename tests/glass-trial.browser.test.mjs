import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {harness} from './compute-harness.mjs';
import {checkLinear,linearFrame} from './ray-linear.mjs';
import {diagnose} from './util.mjs';

const file=n=>new URL('../trials/glass/attempt'+n+'.wl',import.meta.url);
const digest=a=>createHash('sha256').update(a).digest('hex');
test('WL glass trial keeps the failed first draft and measures the repaired one against dielectric transmission',async t=>{
  const first=readFileSync(file(1),'utf8'),second=readFileSync(file(2),'utf8');
  assert.deepEqual(diagnose(first).filter(e=>e.severity==='error').map(e=>[e.code,e.line]),[['E0219',37]]);
  assert.equal(second.replace('dir:vec3(0.0,1.0,0.0), ',''),first);
  const c=compile(file(2).pathname,{portable:true,verify:validate});
  assert.ok(c.proof.ok&&c.meta.rayMedia);
  assert.equal(c.meta.cinema.curve,'linear');
  const run=await harness(t);
  await run(file(2),async p=>{
    const rect=[90,50,230,130],s=Math.tan(14*Math.PI/180)/90;
    const measure=async(depth,remove)=>{
      await p.ev('wl.io.write('+JSON.stringify({depth,remove})+');wl.step(1)');
      const frame=await linearFrame(p,rect);
      assert.equal(await p.ev('wl.world.cinema.stats.rayTriangles'),remove?4:6);
      checkLinear(t,frame,(x,y)=>{
        if(remove)return [1,1,1];
        const ci=1/Math.hypot(1,s*(x-159.5),s*(89.5-y));
        const ct=Math.sqrt(1-(1-ci*ci)/2.25);
        const rs=(ci-1.5*ct)/(ci+1.5*ct),rp=(1.5*ci-ct)/(1.5*ci+ct);
        const tr=1-.5*(rs*rs+rp*rp);
        return [.85,.2,.03].map(a=>tr*Math.exp(-a*depth/ct));
      },{depth,remove},33600);
      return digest(frame.rgba);
    };
    const start=await measure(1,false);
    const hashes=new Set([start]);
    for(const depth of [.125,.5,1.6,2.5,4])hashes.add(await measure(depth,false));
    assert.equal(hashes.size,6);
    assert.equal(await measure(1,true),await measure(4,true));
    assert.equal(await measure(1,false),start);
    await p.ev('wl.world.cinema.set({reflection:0})');
    const black=await p.pixels();
    for(let i=0;i<black.length;i+=4)assert.equal(black[i]|black[i+1]|black[i+2],0);
  });
});
