import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

const file=new URL('../acceptance/07/mirror-origin.wl',import.meta.url);
const source=readFileSync(file,'utf8');
const rect=[120,64,200,116],channels=80*52*3;
const defaults={indices:[1.23,1.51],shellDye:[.13,.015,.044],coreDye:[.024,.102,.059]};

// Solve the optical path from the interior directly. The known planes
// avoid a containment probe or a copy of the renderer's placement logic.
// The outgoing medium is either the enclosing shell or air.
function reference(x,y,{indices,shellDye,coreDye,outer=true,inner=true,clear=false,close=false,angle=.13}){
  const u=(x-159.5)/450,v=(89.5-y)/450;
  let X=2*u,Y=2*v,Z=.004,dz=1/Math.hypot(u,v,1),dx=u*dz,dy=v*dz;
  const power=[1,1,1];
  function travel(t,dye){
    assert.ok(t>0);
    X+=t*dx;Y+=t*dy;Z+=t*dz;
    if(dye&&!clear)for(let i=0;i<3;i++)power[i]*=Math.exp(-t*dye[i]);
  }
  function exit(yaw,offset,dye,a,b){
    const s=Math.sin(yaw),c=Math.cos(yaw);
    const ci=dx*s+dz*c;
    travel((offset-X*s-Z*c)/ci,dye);
    assert.ok(Math.abs(Y)<4&&Math.abs(X*c-Z*s)<5.4);
    // Conservation of tangential optical momentum, including the
    // out-of-plane component, at a tilted dielectric boundary.
    const da=(dx*c-dz*s)*a/b,db=dy*a/b;
    if(da*da+db*db>=1)return false;
    const ct=Math.sqrt(1-da*da-db*db);
    const rs=(a*ci-b*ct)/(a*ci+b*ct),rp=(b*ci-a*ct)/(b*ci+a*ct);
    for(let i=0;i<3;i++)power[i]*=1-(rs*rs+rp*rp)/2;
    dx=da*c+ct*s;dy=db;dz=ct*c-da*s;
    return true;
  }
  if(close){
    travel((2.8-Z)/dz,inner?coreDye:outer?shellDye:null);
  }else{
    if(inner&&!exit(angle,4,coreDye,indices[1],outer?indices[0]:1))return [0,0,0];
    if(outer&&!exit(-.075,7,shellDye,indices[0],1))return [0,0,0];
    travel((12-Z)/dz,null);
  }
  const fan=.52+.39*Math.cos(3.8*X+.75*Math.sin(2.8*Y));
  const wave=.54+.32*Math.sin(3.2*Y-.58*X);
  const ring=.61+.3*Math.cos(.53*(X*X+Y*Y));
  return [fan,wave,ring].map((c,k)=>c*power[k]);
}
async function compare(t,p,opts={},block=false){
  const frame=await linearFrame(p,rect);
  const tri=4+12*(Number(opts.inner!==false)+Number(opts.outer!==false));
  assert.deepEqual(await p.ev('[wl.world.cinema.stats.rayTriangles,wl.renderer.errors]'),[tri,[]]);
  const spec={...defaults,...opts};
  checkLinear(t,frame,block?()=>[0,0,0]:(x,y)=>reference(x,y,spec),{opts,block},channels);
  if(block)assert.ok(frame.hdr.every(c=>c===0));
  return frame;
}
test('07.03 internal mirror returns the actual inclined exit and attenuates an enclosed emitter',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    const key=async code=>{await p.key(code,true);await p.key(code,false);await p.ev('wl.step(1)');};
    const initial=await compare(t,p);
    for(const patch of [{indices:[1.03,1.85]},{indices:[1.42,1.06]},{indices:[1,1]},
      {shellDye:[.022,.187,.023]},{coreDye:[.179,.01,.111]}]){
      await p.ev('wl.io.write('+JSON.stringify({...defaults,...patch})+');wl.step(1)');
      const r=await compare(t,p,patch);
      assert.ok(r.hdr.some((a,i)=>Math.abs(a-initial.hdr[i])>.01));
    }
    await p.ev('wl.io.write('+JSON.stringify(defaults)+');wl.step(1)');
    const sequence=[
      ['ArrowLeft',{angle:.08}],['ArrowRight',{}],['ArrowRight',{angle:.18}],
      ['KeyR',{}],['KeyT',{close:true}],['Space',{close:true,clear:true}],
      ['Space',{close:true}],['Digit2',{inner:false,close:true}],
      ['KeyT',{inner:false}],['Digit1',{inner:false,outer:false}],
      ['Digit2',{outer:false}],['Space',{outer:false,clear:true}]
    ];
    for(const [code,options] of sequence){
      await key(code);
      await compare(t,p,options);
    }
    await key('KeyR');
    const reset=await compare(t,p);
    assert.deepEqual(reset.hdr,initial.hdr);
    assert.deepEqual(reset.rgba,initial.rgba);
  });
});
test('07.03 internal classification and reflection layers are independent; probes ignore opaque hits',async t=>{
  const run=await harness(t);
  for(const [from,to,block,close] of [
    ['rayOriginSolids:2,','',true,false],
    ['rayOriginSolids:2','rayOriginSolids:1',true,true],
    ['rayMediumDepth:2','rayMediumDepth:1',true,true],
    ['reflectionLayers:2','reflectionLayers:1',true,false],
    ['reflectionLayers:2','reflectionLayers:1',false,true],
    ['rayOriginSolids:2','rayOriginSolids:32,rayRoughSamples:6',false,false],
    ['vec3(5.4,4.0,4.0)','vec3(5.4,4.0,-4.0)',false,false]
  ]){
    const alt=source.replace(from,to);
    assert.notEqual(alt,source);
    await run({source:alt},async p=>{
      if(close){await p.key('KeyT',true);await p.key('KeyT',false);await p.ev('wl.step(1)');}
      await compare(t,p,{from,to,close},block);
    });
  }
});
