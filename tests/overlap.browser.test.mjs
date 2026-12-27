import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

const file=new URL('../acceptance/07/mirror-overlap.wl',import.meta.url);
const source=readFileSync(file,'utf8');
const rect=[114,58,206,122],samples=92*64*3;
const black=[0,0,0];
const defaults={indices:[1.48,1.71],dyeA:[.27,.041,.02],dyeB:[.009,.21,.17]};

// Known independent plane order in this rectangle. Skip a buried exit
// entirely: solve the chord of the newer glass in one uninterrupted step.
// Every tuple is [boundary, side, material on the far side].
const paths=[
  [[1,-1,1],[2,-1,2],[2,1,0]],
  [[1,-1,1],[2,-1,2],[2,1,1],[1,1,0]],
  [[1,-1,1],[1,1,0],[2,-1,2],[2,1,0]],
  [[2,-1,2],[1,-1,1],[1,1,0]]
];
function ref(x,y,{phase=0,first=true,second=true,clear=false,indices,dyeA,dyeB}){
  const chart=first&&second?paths[phase]:first?[[1,-1,1],[1,1,0]]:second?[[2,-1,2],[2,1,0]]:[];
  const n=[1,...indices],dye=clear?[black,black,black]:[black,dyeA,dyeB];
  const u=(x-159.5)/360,v=(89.5-y)/360;
  let X=0,Y=0,Z=-1.996,dz=1/Math.hypot(u,v,1),dx=u*dz,dy=v*dz;
  let medium=0,energy=1;
  const tau=[0,0,0];
  for(const [face,side,next] of chart){
    const yaw=face===1?.08:-.11,S=Math.sin(yaw),C=Math.cos(yaw);
    const center=face===1?9:[11.7,9,16.25,6][phase];
    const ci=S*dx+C*dz;
    const dist=(side*(face===1?3:phase===1?1.3:2.2)-S*X-C*(Z-center))/ci;
    assert.ok(dist>0&&ci>0);
    X+=dx*dist;Y+=dy*dist;Z+=dz*dist;
    assert.ok(Math.abs(C*X-S*(Z-center))<(face===1?6.5:phase===1?5.1:8.8)&&Math.abs(Y)<(face===2&&phase===1?3.2:4.2));
    for(let k=0;k<3;k++)tau[k]+=dist*dye[medium][k];
    const a=n[medium],b=n[next];
    const hx=(C*dx-S*dz)*a/b,hy=dy*a/b;
    const ct=Math.sqrt(1-hx*hx-hy*hy);
    assert.ok(ct>0);
    const rs=(a*ci-b*ct)/(a*ci+b*ct),rp=(b*ci-a*ct)/(b*ci+a*ct);
    energy*=1-(rs*rs+rp*rp)/2;
    dx=hx*C+ct*S;dy=hy;dz=ct*C-hx*S;
    medium=next;
  }
  const s=-(X+(20-Z)*dx/dz)/32,t=-(Y+(20-Z)*dy/dz)/18;
  const ring=.53+.37*Math.cos(2*Math.PI*(24*(s*s+t*t)+1.6*t));
  const stripes=.59+.34*Math.sin(2*Math.PI*(8*s+2*t));
  return [stripes,ring,.5+.9*s].map((c,k)=>c*energy*Math.exp(-tau[k]));
}
async function render(t,p,opts={},blocked=false){
  const {phase=0,first=true,second=true,clear=false,...patch}=opts;
  const data={...defaults,...patch};
  await p.ev('wl.io.write('+JSON.stringify(data)+');wl.step(1)');
  const frame=await linearFrame(p,rect);
  const tri=4+12*(Number(first)+Number(second));
  assert.deepEqual(await p.ev('[wl.world.cinema.stats.rayTriangles,wl.renderer.errors]'),[tri,[]]);
  checkLinear(t,frame,blocked?()=>black:(x,y)=>ref(x,y,{phase,first,second,clear,...data}),{opts,blocked},samples);
  if(blocked)assert.ok(frame.hdr.every(c=>c===0));
  return frame;
}
test('07.03 tilted overlapping glass transmits over one continuous chord and tracks live changes',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    const key=async code=>{await p.key(code,true);await p.key(code,false);await p.ev('wl.step(1)');};
    const initial=await render(t,p);
    for(const opts of [{indices:[1.1,1.83]},{indices:[1.85,1.2]},
      {indices:[1.41,1.41]},{dyeA:[0,.37,.29]},{dyeB:[.42,.04,.2]}]){
      const frame=await render(t,p,opts);
      assert.ok(frame.hdr.some((c,i)=>Math.abs(c-initial.hdr[i])>.01));
    }
    for(const phase of [1,2,3]){
      await key('ArrowRight');
      const frame=await render(t,p,{phase});
      assert.ok(frame.hdr.some((c,i)=>Math.abs(c-initial.hdr[i])>.01));
    }
    await key('ArrowLeft');
    await render(t,p,{phase:2});
    await key('KeyR');
    for(const [code,opts] of [['Digit1',{first:false}],['Digit2',{first:false,second:false}],
      ['Digit1',{second:false}],['Digit2',{}],['Space',{clear:true}]]){
      await key(code);
      await render(t,p,opts);
    }
    await key('KeyR');
    assert.deepEqual((await render(t,p)).rgba,initial.rgba);
  });
});
test('07.03 crossed glass remains bounded by identity, layer count and visibility',async t=>{
  const run=await harness(t);
  for(const [patch,blocked] of [
    [['rayOverlap:true','rayOverlap:false'],true],
    [['reflectionLayers:4','reflectionLayers:3'],true],
    [['vec3(8.8,','vec3(-8.8,'],false],
    [['rayOverlap:true','rayOverlap:true,rayRoughSamples:4'],false]
  ]){
    const alt=source.replace(...patch);
    assert.notEqual(alt,source);
    await run({source:alt},async p=>{await render(t,p,{},blocked);});
  }
});

// Force ray derivatives and six independent samples. A rough patch on the
// hidden exit must have no optical effect. Moving the same patch to the
// exposed entrance must change the image. Test the entire interior crop.
test('07.03 a buried rough exit preserves texture footprints and the exposed face still scatters',async t=>{
  const run=await harness(t);
  const scene=source.replace('rayOverlap:true','rayOverlap:true,rayRoughSamples:6')
    .replace('material Chart {',`texture Stripes[32,32] mipmap repeat {
  for i in 0..16 {rect(vec2(f32(i)*2.0,0.0),vec2(1.0,32.0),vec4(1.0),0.0)}
}
material Chart {`)
    .replace('let ring=0.53+0.37*cos(TAU*(24.0*dot(uv,uv)+1.6*uv.y))',
      'let ring=0.2+0.51*sample2d(Stripes,f.uv*8.0).w+2.0*f.pixelSpan');
  async function sample(z){
    let hdr;
    const roughness=z?'if f.tint.x>0.2 && f.local.z'+z+'0.0 {0.32} else {0.0}':'0.0';
    await run({source:scene.replace('boundary:true,rough:0.0','boundary:true,rough:'+roughness)},async p=>{
      hdr=(await linearFrame(p,rect)).hdr;
      assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
    });
    return hdr;
  }
  const base=await sample(''),buried=await sample('>'),exposed=await sample('<');
  let hiddenMax=0,changed=0;
  for(let i=0;i<base.length;i++){
    hiddenMax=Math.max(hiddenMax,Math.abs(base[i]-buried[i]));
    if(Math.abs(base[i]-exposed[i])>.005)changed++;
  }
  t.diagnostic(JSON.stringify({channels:base.length,hiddenMax,changed}));
  assert.equal(hiddenMax,0);
  assert.ok(changed>samples*.1);
});
