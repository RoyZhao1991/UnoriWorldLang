import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {harness} from './compute-harness.mjs';
import {checkLinear,linearFrame} from './ray-linear.mjs';

const file=new URL('../acceptance/07/mirror-prism.wl',import.meta.url);
const source=readFileSync(file,'utf8');
const full=[0,0,320,180],centre=[120,78,200,102];
const clear=[0,0,0],dye=[.018,.052,.097];
const initial={ior:1.45,absorption:dye,side:true,rear:true};

// Exact unpolarized power at a dielectric boundary, with n = n_in / n_out.
function fresnel(ci,ct,n){
  const s=(n*ci-ct)/(n*ci+ct),p=(ci-n*ct)/(ci+n*ct);
  return (s*s+p*p)/2;
}

// Double-precision construction in the unfolded XZ section. No triangle
// intersection, normals, or path state from the renderer enter this oracle.
function reference(x,y,{ior:n,absorption,side,rear},{bounces=2,branches}){
  const u=(x-159.5)/900,v=(89.5-y)/900,r=Math.hypot(u,v,1);
  // Reflected eye at -2 + 0.004 (primary mirror bias), entrance at Z=6.
  const x0=7.996*u,y0=7.996*v;
  const a=u/(r*n),b=v/(r*n),c=Math.sqrt(1-a*a-b*b);
  const entry=1-fresnel(1/r,c,1/n);
  // Intersection with Z = X + 10. This is the entire glass path for a
  // ray transmitted at the oblique surface.
  const first=(4+x0)/(c-a),x1=x0+first*a,y1=y0+first*b;
  assert.ok(Math.abs(x1)<4&&Math.abs(y1)<4);
  const ci=(c-a)/Math.SQRT2,k=1-n*n*(1-ci*ci);
  const tir=k<=0,ct=Math.sqrt(Math.max(0,k));
  const reflected=tir?1:fresnel(ci,ct,n);
  const rgb=[0,0,0];
  if(rear&&!tir){
    // Tangential components scale by n on leaving glass. Resolve the
    // diagonal tangent and normal to reach the blue target at Z=20.
    const tangent=n*(a+c)/Math.SQRT2;
    const t=(10-x1)*Math.SQRT2/(tangent+ct);
    const X=x1+t*(tangent-ct)/Math.SQRT2,Y=y1+t*n*b;
    assert.ok(Math.abs(X)<12&&Math.abs(Y)<4);
    const wave=.5+.5*Math.cos(.9*X+1.1*Y);
    const chart=[0,.14+.18*wave,.30+.012*X+.20*wave];
    for(let j=0;j<3;j++)rgb[j]=entry*(1-reflected)*Math.exp(-absorption[j]*first)*chart[j];
  }
  // A positive reflection at the entrance spends the first split. TIR
  // needs a segment but never needs another split. Matched glass has no
  // reflection on either face.
  if(side&&bounces>1&&(tir||branches!==1)&&reflected>0){
    // Unfold X=4 about Z=X+10: the side becomes Z=14, parallel to
    // the entrance. Path length is 8/c, and reciprocity gives the same
    // transmission at exit. The next seven units are in air.
    const glass=8/c,Z=x0+a*glass+7*u,Y=y0+b*glass+7*v;
    assert.ok(Math.abs(Z)<4.5&&Math.abs(Y)<4);
    const band=Math.exp(-2.3*(Z*Z+Y*Y-2.2)**2);
    const chart=[.22+.04*Z+.45*band,.15+.03*Y+.18*band,0];
    for(let j=0;j<3;j++)rgb[j]+=entry*reflected*entry*Math.exp(-absorption[j]*glass)*chart[j];
  }
  return rgb;
}

async function verify(t,p,opts,budget={},rect=centre){
  const frame=await linearFrame(p,rect);
  assert.equal(await p.ev('wl.world.cinema.stats.rayTriangles'),10+(budget.bubble?12:0)+2*(Number(opts.side)+Number(opts.rear)));
  assert.equal(await p.ev('wl.renderer.errors.length'),0);
  const count=(rect[2]-rect[0])*(rect[3]-rect[1]);
  checkLinear(t,frame,(x,y)=>reference(x,y,opts,budget),{...opts,...budget},3*count);
  return frame;
}
async function render(t,p,patch={},budget={},rect=centre){
  const opts={...initial,...patch};
  await p.ev('wl.io.write('+JSON.stringify(opts)+');wl.step(1)');
  return verify(t,p,opts,budget,rect);
}
const lit=(frame,channel)=>frame.hdr.reduce((n,value,i)=>n+Number(i%3===channel&&value>0),0);

test('07.03 closed prism refracts below the critical angle and internally reflects above it',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    const straight=await render(t,p,{ior:1,absorption:clear},{},full);
    assert.equal(lit(straight,0),0);
    assert.equal(lit(straight,2),320*180);
    const split=await render(t,p,{ior:1.23},{},full);
    assert.equal(lit(split,0),320*180);
    assert.equal(lit(split,2),320*180);
    const internal=await render(t,p,{ior:1.82,absorption:[.105,.017,.23]},{},full);
    assert.equal(lit(internal,0),320*180);
    assert.equal(lit(internal,2),0);
    const blocked=await render(t,p,{ior:1.82,side:false});
    assert.ok(blocked.hdr.every(c=>c===0),'a propagating transmission survived TIR');

    // The critical line moves across the centre. At n=sqrt(2) exactly
    // half of this crop reaches the rear screen, with no discarded pixels.
    const counts=[];
    for(const ior of [1.39,Math.SQRT2,1.43]){
      const frame=await render(t,p,{ior,absorption:clear});
      counts.push(lit(frame,2));
    }
    assert.ok(counts[0]>counts[1]&&counts[1]>counts[2]&&counts[2]>0);
    assert.equal(counts[1],40*24);
    const baseline=await render(t,p);
    async function press(code){
      await p.key(code,true);await p.key(code,false);
      await p.ev('wl.step(1)');
    }
    await press('KeyJ');await press('Space');await press('Digit2');
    await verify(t,p,{...initial,ior:1.43,absorption:clear,rear:false});
    await press('KeyR');
    const reset=await verify(t,p,initial);
    assert.ok(reset.rgba.equals(baseline.rgba),'reset did not recover the initial image');
  });
});

test('07.03 TIR needs a reflection segment even when the glass branch budget is exhausted',async t=>{
  const run=await harness(t);
  for(const budget of [{bounces:1},{bounces:2,branches:1},{bounces:2,branches:2}]){
    const {bounces,branches}=budget;
    const options='reflectionBounces:'+bounces+(branches?',reflectionBranches:'+branches:'');
    await run({source:source.replace('reflectionBounces:2',options)},async p=>{
      const frame=await render(t,p,{ior:Math.SQRT2,absorption:[.06,.005,.12]},budget);
      assert.equal(lit(frame,2),40*24);
      // One branch is already spent on the black entrance reflection.
      // Only the TIR half can then reach the amber target.
      assert.equal(lit(frame,0),bounces===1?0:branches===1?40*24:80*24);
      if(bounces===1){
        const cutoff=await render(t,p,{ior:1.82},budget);
        assert.ok(cutoff.hdr.every(c=>c===0),'a segment beyond the limit was traced');
      }
    });
  }
});

test('07.03 TIR stays inside the last admitted layer and ordinary transmission still needs an exit slot',async t=>{
  const run=await harness(t);
  const one=source.replace('reflectionLayers:4','reflectionLayers:1');
  assert.notEqual(one,source);
  await run({source:one},async p=>{
    // One entry, a total reflection without crossing, then a fresh segment
    // with one exit. The identical ordinary exit needs another layer.
    const frame=await render(t,p,{ior:1.82},{layers:1});
    assert.equal(lit(frame,0),80*24);
    assert.equal(lit(frame,2),0);
    await p.ev('wl.io.write({ior:1.23});wl.step(1)');
    const below=await linearFrame(p,centre);
    assert.equal(lit(below,2),0);
    assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
  });
});

test('07.03 a tilted optical normal cannot transmit back into the solid it just exited',async t=>{
  const run=await harness(t);
  // At n=1.99 a normal tilted 30 degrees from +Z gives k ~ .01.
  // The putative transmitted direction points into the 45-degree face.
  // Recover the geometric normal (TIR) before changing the stack.
  const normal='if f.normal.x < -0.5 {vec3(-0.5,0.0,0.8660254)} else {f.normal}';
  const tilted=source.replace('normal:f.normal,boundary:true','normal:'+normal+',boundary:true');
  assert.notEqual(tilted,source);
  await run({source:tilted},async p=>{
    const frame=await render(t,p,{ior:1.99},{},[157,82,163,98]);
    assert.equal(lit(frame,0),6*16);
    assert.equal(lit(frame,2),0);
  });
});

test('07.03 TIR on an air inclusion consumes no extra stack slot at full depth',async t=>{
  const run=await harness(t);
  // Flip the prism to fill the opposite side of Z=X+10 with air.
  // The surrounding box still has its entrance at Z=6 and exit at X=4.
  const embedded='use form from "std/form"\n'+source
    .replace('rayTriangles:14','rayTriangles:26')
    .replace('world{',`mesh Shell {crease(45deg);form.box(vec3(0.0),vec3(1.0),NO_ROTATION)}
material Air medium two_sided {
  surface(f){return Medium{normal:f.normal,ior:1.0,boundary:true,rough:0.0}}
}
world{`)
    .replace('place Prism with Glass at Transform{}',`place Shell with Glass at transform(vec3(0.0,0.0,10.0),NO_ROTATION,vec3(4.0))
  place Prism with Air at transform(vec3(0.0,0.0,15.0),NO_ROTATION,vec3(-0.5))`);
  for(const depth of [1,2]){
    await run({source:embedded.replace('rayMediumDepth:1','rayMediumDepth:'+depth)},async p=>{
      const frame=await render(t,p,{ior:1.82},{bubble:true,depth});
      assert.equal(lit(frame,0),80*24);
      assert.equal(lit(frame,2),0);
    });
  }
});
