import test from 'node:test';
import assert from 'node:assert/strict';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

const area=[116,61,204,119];
const initial={shell:1.4,core:1.8,dye:[.16,.04,.08],ink:[.03,.2,.5],inside:true};
// Parallel entrance and exit faces preserve tangential optical momentum.
// The entire crop crosses the front and back planes, never the sides.
function reference(x,y,{shell:a,core:b,dye,ink,inside}){
  const u=(x-159.5)/900,v=(89.5-y)/900;
  const s2=(u*u+v*v)/(1+u*u+v*v);
  const cos=n=>Math.sqrt(1-s2/(n*n));
  const through=(i,j)=>{
    const ci=cos(i),cj=cos(j);
    const s=(i*ci-j*cj)/(i*ci+j*cj),p=(i*cj-j*ci)/(i*cj+j*ci);
    return (1-(s*s+p*p)/2)**2;
  };
  const power=through(1,a)*(inside?through(a,b):1);
  const shell=(inside?4:6)/cos(a),core=inside?2/cos(b):0;
  return [.8,.5,.3].map((c,i)=>c*power*Math.exp(-dye[i]*shell-ink[i]*core));
}

test('AI trial I: independent shell and core controls, real crossing distances and keyboard state',async t=>{
  const file=new URL('../trials/inclusion/attempt1.wl',import.meta.url);
  const c=compile(file.pathname,{portable:true,verify:validate});
  assert.ok(c.proof.ok);
  assert.ok(c.meta.rayMedia&&c.meta.cinema.rayMediumDepth>=2);
  assert.equal(c.meta.cinema.reflectionBounces??1,1);
  const run=await harness(t);
  await run(file,async p=>{
    const compare=async(settings,action)=>{
      const frame=await linearFrame(p,area);
      checkLinear(t,frame,(x,y)=>reference(x,y,settings),{action,...settings},88*58*3);
      assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
      return frame.rgba;
    };
    const key=async code=>{
      await p.key(code,true);await p.key(code,false);
      await p.ev('wl.step(1)');
    };
    const first=await compare(initial,'default');
    for(const [k,inside] of [['Digit1',false],['Digit1',true],['Digit1',false],['KeyR',true]]){
      await key(k);
      const frame=await compare({...initial,inside},k);
      if(inside)assert.ok(frame.equals(first));
    }
    for(const shell of [1,1.33,2.14])for(const core of [1,1.7,2.14,2.43])for(const inside of [false,true]){
      const opts={shell,core,inside,dye:[.04*(shell-1),.19,.011],ink:[.33,.02*(core-1),.07]};
      await p.ev('wl.io.write('+JSON.stringify(opts)+');wl.step(1)');
      await compare(opts,'input');
    }
  });
});
