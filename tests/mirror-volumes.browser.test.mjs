import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

const file=new URL('../acceptance/07/mirror-volumes.wl',import.meta.url);
const source=readFileSync(file,'utf8');
const rect=[116,58,204,122];
const samples=(rect[2]-rect[0])*(rect[3]-rect[1])*3;
const zero=[0,0,0];
const defaults={outer:true,inner:true,indices:[1.48,1.91],thickness:[6,2],
  outerDye:[.16,.024,.045],innerDye:[.025,.12,.29]};

// The probe rectangle crosses the +/-Z faces of each selected box.
// Solve those planes directly in double precision, without mesh data,
// a ray acceleration structure, or the renderer's medium stack.
function reference(x,y,{outer,inner,indices,thickness,outerDye,innerDye}){
  const u=(x-159.5)/360,v=(89.5-y)/360,len=Math.hypot(u,v,1);
  // Unfold the mirror, including the primary surface bias of .004.
  let px=0,py=0,pz=-1.996,power=1;
  const air=[u/len,v/len,1/len];
  const depth=[0,0,0];
  function cross(d,tilt,offset,width,height,loss){
    const s=Math.sin(tilt),c=Math.cos(tilt);
    const t=(offset-s*px-c*(pz-10))/(s*d[0]+c*d[2]);
    px+=t*d[0];py+=t*d[1];pz+=t*d[2];
    assert.ok(t>0&&Math.abs(c*px-s*(pz-10))<width&&Math.abs(py)<height,
      'probe meets a side face or misses a box');
    for(let k=0;k<3;k++)depth[k]+=t*loss[k];
  }
  // Tangential optical momentum is conserved. Parallel opposite faces
  // restore the incident direction, with the same Fresnel loss on exit.
  function enter(d,tilt,n1,n2){
    const s=Math.sin(tilt),c=Math.cos(tilt);
    const ci=s*d[0]+c*d[2];
    const a=(c*d[0]-s*d[2])*n1/n2,b=d[1]*n1/n2;
    const ct=Math.sqrt(1-a*a-b*b);
    assert.ok(ci>0&&ct>0,'probe has no direct transmission');
    const rs=(n1*ci-n2*ct)/(n1*ci+n2*ct);
    const rp=(n2*ci-n1*ct)/(n2*ci+n1*ct);
    power*=(1-(rs*rs+rp*rp)/2)**2;
    return [a*c+ct*s,b,ct*c-a*s];
  }
  const shell=outer?outerDye:zero;
  const n=outer?indices[0]:1;
  if(outer)cross(air,.17,-thickness[0]/2,5.2,3.3,zero);
  const through=outer?enter(air,.17,1,n):air;
  if(inner){
    cross(through,-.15,-thickness[1]/2,3.15,2.2,shell);
    const core=enter(through,-.15,n,indices[1]);
    cross(core,-.15,thickness[1]/2,3.15,2.2,innerDye);
  }
  if(outer)cross(through,.17,thickness[0]/2,5.2,3.3,shell);

  const a=.5-(px+u*(17-pz))/18,b=.5-(py+v*(17-pz))/10;
  assert.ok(a>0&&a<1&&b>0&&b<1);
  const rgb=[.06+.88*a,.08+.84*b,.5+.36*Math.cos(2*Math.PI*(4*a+1.5*b))];
  return rgb.map((color,k)=>color*power*Math.exp(-depth[k]));
}

async function render(t,p,patch={},blocked=false){
  const options={...defaults,...patch};
  await p.ev('wl.io.write('+JSON.stringify(options)+');wl.step(1)');
  const frame=await linearFrame(p,rect);
  assert.deepEqual(await p.ev('[wl.world.cinema.stats.rayTriangles,wl.renderer.errors]'),
    [4+12*(Number(options.outer)+Number(options.inner)),[]]);
  checkLinear(t,frame,blocked?()=>zero:(x,y)=>reference(x,y,options),{patch,blocked},samples);
  if(blocked)assert.ok(frame.hdr.every(c=>c===0),'light leaked through an invalid volume path');
  return frame.hdr;
}

test('07.03 a nested closed box displaces the UV chart and restores the surrounding glass on exit',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    await p.settle();
    const baseline=await render(t,p);
    const empty=await render(t,p,{outer:false,inner:false});
    const matched=await render(t,p,{indices:[1,1],outerDye:zero,innerDye:zero});
    for(let i=0;i<empty.length;i++)assert.ok(Math.abs(empty[i]-matched[i])<.0005);
    for(const patch of [
      {inner:false},{outer:false},{indices:[1.25,1.91]},{indices:[1.48,1.08]},
      {indices:[2.05,1.3],outerDye:zero,innerDye:zero},
      {indices:[1,1]},{indices:[1.61,1.61]},
      {thickness:[5,2]},{thickness:[6,.35]},{thickness:[7,3]},
      {outerDye:[.02,.24,.13]},{innerDye:[.5,.01,.02]}
    ]){
      const hdr=await render(t,p,patch);
      assert.ok(hdr.some((c,i)=>Math.abs(c-baseline[i])>.01),JSON.stringify(patch));
    }
    assert.deepEqual(await render(t,p),baseline);
  });
});

test('07.03 depth overflow, fourth boundary cutoff and non-LIFO exits stop transmission',async t=>{
  const run=await harness(t);
  // Move the core three units along +Z and align both boxes. The outer
  // back face now cuts the core in two. Both draws even share the same
  // IOR and dye, so a material ID or an optical comparison cannot detect
  // the invalid exit. A single remaining box must still transmit.
  const crossed=source.replace('center,yaw(-0.15)','vec3(0.0,0.0,13.0),yaw(0.17)');
  const same={indices:[1.48,1.48],innerDye:defaults.outerDye};
  for(const code of [source.replace('rayMediumDepth:2','rayMediumDepth:1'),
    source.replace('reflectionLayers:4','reflectionLayers:3'),crossed]){
    assert.notEqual(code,source);
    await run({source:code},async p=>{
      const visible=await render(t,p,{...same,inner:false});
      assert.ok(visible.some(c=>c>.1));
      await render(t,p,same,true);
      assert.deepEqual(await render(t,p,{...same,inner:false}),visible);
    });
  }
});
