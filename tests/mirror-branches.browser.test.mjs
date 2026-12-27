import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {png} from '../src/image.mjs';
import {harness} from './compute-harness.mjs';
import {checkLinear,linearFrame} from './ray-linear.mjs';

const file=new URL('../acceptance/07/mirror-branches.wl',import.meta.url);
const source=readFileSync(file,'utf8');
const defaults={rear:true,side:true,front:true,ior:[2.42,2.42],shift:[0,0,0],white:false};
const centre=[88,46,232,134],full=[0,0,320,180];

// Work in double precision in a coordinate frame unfolded at each reflection.
// The two local horizontal coordinates are X and 8-Z. In each frame the pane
// rises at 45 degrees and its intersection depth is L/(1-slope).
function fresnel(ci,n){
  const ct=Math.sqrt(1-(1-ci*ci)/(n*n));
  const s=(ci-n*ct)/(ci+n*ct),p=(n*ci-ct)/(n*ci+ct);
  return (s*s+p*p)/2;
}
function split(slope,v,n,L,reach){
  const length=Math.hypot(1,slope,v),t=L/(1-slope),h=t*slope;
  const cosine=(1-slope)/(length*Math.SQRT2);
  const tangential=(1+slope)/(length*Math.SQRT2*n),vertical=v/(length*n);
  const normal=Math.sqrt(1-tangential*tangential-vertical*vertical);
  const slopeOut=(tangential-normal)/(tangential+normal);
  const yOut=vertical*Math.SQRT2/(tangential+normal);
  return {F:fresnel(cosine,n),h,y:t*v,slopeOut,yOut,
    xHit:h+(reach-h)*slopeOut,yHit:t*v+(reach-h)*yOut};
}
function paths(x,y,ior){
  const u=(x-159.5)/900,v=(89.5-y)/900;
  // Virtual eye starts at Z=-2+.004. First reflection swaps X and Z.
  // The second takes (1,v,u) to (-u,v,-1), reaching the front at Z=3.
  const a=split(u,v,ior[0],9.996,7),b=split(-u,v,ior[1],15.996,6);
  assert.ok(Math.abs(a.h)*Math.SQRT2<3.25&&Math.abs(a.y)<1.3);
  assert.ok(Math.abs(b.h-.3)*Math.SQRT2<5.1&&Math.abs(b.y)<2.05);
  return {a,b,frontX:6-20.996*u,frontY:20.996*v};
}
function ring(u,v,aspect,white){
  assert.ok(Math.abs(u)<.5&&Math.abs(v)<.5,'the reference ray missed the card');
  if(white)return 1;
  const q=(aspect*u)**2+(5.6*v)**2,d=(q-1)**2;
  return .02+.16*Math.exp(-.9*q)+.72*Math.exp(-20*d)+.08*Math.exp(-4*d);
}
function reference(x,y,{ior,shift,rear,side,front,white},twice=true){
  const {a,b,frontX,frontY}=paths(x,y,ior);
  const r=ring((a.xHit+4.6-shift[0])/18,(a.yHit-.3)/4.2,19.4,white);
  const g=ring((8-b.xHit-12.35-shift[1])/18.5,(b.yHit-.45)/5.6,13.9,white);
  const blue=ring((frontX-6-shift[2])/8.8,(frontY+.72)/6.24,7.86,white);
  const t=rear?(1-a.F)*r:0,rt=side?a.F*(1-b.F)*g:0,rr=front&&twice?a.F*b.F*blue:0;
  return white?[t+rt+rr,t+rt+rr,t+rt+rr]:[t,4*rt,16*rr];
}
function compare(t,frame,expected,details){
  const [x0,y0,x1,y1]=frame.rect;
  checkLinear(t,frame,expected,details,3*(x1-x0)*(y1-y0));
}
async function render(t,p,patch={},twice=true,rect=centre){
  const opts={...defaults,...patch};
  await p.ev('wl.io.write('+JSON.stringify(opts)+');wl.step(1)');
  const frame=await linearFrame(p,rect);
  assert.equal(await p.ev('wl.world.cinema.stats.rayTriangles'),6+2*[opts.rear,opts.side,opts.front].filter(Boolean).length);
  assert.equal(await p.ev('wl.renderer.errors.length'),0);
  compare(t,frame,(x,y)=>reference(x,y,opts,twice),{patch,twice});
  return frame;
}
function unchanged(frame,baseline){
  for(const name of ['rgba','hdr']){
    assert.equal(frame[name].length,baseline[name].length);
    const i=frame[name].findIndex((x,i)=>x!==baseline[name][i]);
    assert.equal(i,-1,'first changed '+name+' sample at '+i);
  }
}

test('07.03 two glass reflections reach three independent WL emitters and conserve energy',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    await p.settle();
    const baseline=await render(t,p);
    const parts=[];
    for(const patch of [{side:false,front:false},{rear:false,front:false},{rear:false,side:false}]){
      const part=await render(t,p,patch);
      assert.ok(part.hdr.some(x=>x>.1),'missing isolated contribution');
      parts.push(part);
    }
    for(const [i,c] of baseline.hdr.entries())
      assert.ok(Math.abs(c-parts[0].hdr[i]-parts[1].hdr[i]-parts[2].hdr[i])<.001,'branch sum');
    const dark=await render(t,p,{rear:false,side:false,front:false});
    assert.ok(dark.hdr.every(x=>x===0));
    for(const patch of [{shift:[.5,-.5,.42]},{shift:[-.5,.44,-.5],ior:[2.3,2.1]},
      {ior:[1,2.42]},{ior:[2.42,1]},{ior:[1.33,2.5]}]){
      const frame=await render(t,p,patch);
      assert.ok(!frame.rgba.equals(baseline.rgba));
    }
    // Include the four corners and both signs of the oblique angle.
    await render(t,p,{ior:[2.5,2.5]},true,full);
    for(const ior of [[2.42,2.42],[1.13,1.85]]){
      const equal=await render(t,p,{ior,white:true},true,full);
      assert.ok(equal.hdr.every(x=>Math.abs(x-1)<.001),'equal sources must return unit radiance');
    }
    await p.ev('wl.world.cinema.set({reflection:0})');
    const bare=await p.pixels();
    assert.ok(bare.every((x,i)=>i%4===3||x===0),'a target is directly visible');
    await p.ev('wl.world.cinema.set({reflection:1})');
    unchanged(await render(t,p),baseline);
  });
});

function budget(n){
  return source.replace('reflectionBranches:2,',n?'reflectionBranches:'+n+',':'');
}
test('07.03 one spare path, two segments or the legacy default each clips the blue return',async t=>{
  const run=await harness(t);
  for(const code of [budget(1),budget(2).replace('reflectionBounces:3','reflectionBounces:2'),budget(0)]){
    await run({source:code},async p=>{
      await p.settle();
      const baseline=await render(t,p,{},false);
      unchanged(await render(t,p,{front:false},false),baseline);
      const clipped=await render(t,p,{white:true},false);
      assert.ok(clipped.hdr.every(x=>x<.99),'clipped energy was reassigned to transmission');
    });
  }
});

// A third pane at Z=12 lies on the first transmission, in competition
// with the second reflection. Its reflected ray keeps the X,Y slopes and
// travels six metres back in Z to a fourth card to the left of the mirror.
// Close the red and green cards. A pure white return identifies the nested
// reflection. A tinted return identifies the later sibling on the main ray.
test('07.03 the extra path budget is shared across a pixel, nearest reflection before transmission',async t=>{
  const run=await harness(t),rect=[106,56,214,124];
  for(const limit of [1,2,3,0]){
    const scene=budget(limit).replace('reflectionLayers:1','reflectionLayers:2')
      .replace('rayTriangles:12','rayTriangles:16')
      .replace('  if rear',`  draw s.Panel with Pane at transform(vec3(-2.2,0.0,12.0),yaw(180deg),vec3(3.2,3.0,1.0)) tint vec4(2.0)
  draw s.Panel with s.Lamp at transform(vec3(-5.3,0.0,6.0),NO_ROTATION,vec3(4.0,3.0,1.0)) tint vec4(0.58,0.81,0.24,1.0)
  if rear`);
    await run({source:scene},async p=>{
      for(const n of limit===2?[2.42,1]:[2.42]){
        const ior=[2.42,n];
        const opts={...defaults,rear:false,side:false,white:true,ior};
        await p.ev('wl.io.write('+JSON.stringify(opts)+');wl.step(1)');
        const frame=await linearFrame(p,rect);
        compare(t,frame,(x,y)=>{
          const {a,b}=paths(x,y,ior);
          const cx=a.xHit-3*a.slopeOut,cy=a.yHit-3*a.yOut;
          const dx=cx+6*a.slopeOut,dy=cy+6*a.yOut;
          assert.ok(Math.abs(cx+2.2)<1.6&&Math.abs(cy)<1.5);
          assert.ok(Math.abs(dx+5.3)<2&&Math.abs(dy)<1.5);
          const F=fresnel(1/Math.hypot(1,a.slopeOut,a.yOut),2);
          // A matched second pane uses no slot. The old policy (limit
          // omitted) splits only along the two main-path transmissions.
          const nested=limit>=2?a.F*b.F:0;
          const sibling=limit===0||limit>=3||(limit===2&&n===1)?(1-a.F)*F:0;
          return [.58,.81,.24].map(c=>nested+sibling*c);
        },{limit,ior});
      }
    });
  }
});

test('07.03 offline release responds to public ports and keyboard overrides, then restores exactly',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    assert.ok(await p.ev('!wl.prog&&document.getElementById("trap").hidden'));
    async function shot(patch={}){
      const opts={...defaults,...patch};
      const pose=[...opts.ior,...opts.shift];
      assert.ok(await p.until('(()=>{const o=wl.io.read();return [...o.indices,...o.offsets].every((x,i)=>Math.abs(x-'+JSON.stringify(pose)+'[i])<1e-5)})()'));
      await p.ev('new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true))))');
      const photo=png(await p.shot());
      assert.equal(photo.width,320);
      assert.equal(photo.height,180);
      const frame=await linearFrame(p,centre,photo.rgba);
      compare(t,frame,(x,y)=>reference(x,y,opts),{release:true,patch});
      return frame;
    }
    async function press(...codes){
      for(const code of codes){
        await p.key(code,true);
        await p.key(code,false);
      }
    }
    const baseline=await shot();
    const patch={ior:[2.12,2.3],shift:[-.21,.32,.08],side:false};
    await p.ev('wl.io.write('+JSON.stringify(patch)+')');
    await shot(patch);
    await p.ev('wl.io.write('+JSON.stringify(defaults)+')');
    await press('KeyJ','KeyN','KeyA','KeyW','KeyD');
    const changed={ior:[2.32,2.32],shift:[.16,-.16,.16]};
    await shot(changed);
    await press('Digit1','Digit2','Space');
    await shot({...changed,rear:false,side:false,white:true});
    await press('Digit3');
    await shot({...changed,rear:false,side:false,front:false,white:true});
    await press('KeyR');
    unchanged(await shot(),baseline);
  },true);
});
