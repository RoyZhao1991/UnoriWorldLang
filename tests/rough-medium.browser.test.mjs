import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

const file=new URL('../acceptance/07/mirror-frost.wl',import.meta.url);
const source=readFileSync(file,'utf8');
const rect=[138,76,182,104],channels=44*28*3;
const initial={width:.32,index:1.5,loss:[.12,.05,.01],gap:7,front:true,back:false};
const order=[
  [6,5,8,0,4,12,15,1,11,13,3,2,10,7,9,14],
  [4,8,14,0,11,5,9,3,13,2,1,15,6,12,10,7]
];
const norm=a=>{const length=Math.hypot(...a);return a.map(x=>x/length);};

// The test plates have fixed normals along Z. Resolve each spherical
// cap by solid angle in that frame and use optical momentum conservation
// along the sampled facet. No WGSL, ray tree or compiler sample table.
function cross(d,width,n1,n2,x,y,side,lane){
  if(n1===n2)return {d,weight:1};
  const a=width**2,eta=n1/n2;
  let normal=[0,0,-1];
  if(a){
    const [X,Y,Z]=norm([-d[0]*a,-d[1]*a,d[2]]);
    const k=order[side][lane];
    const angle=Math.acos(1-(1+Z)*(k+.5)/16);
    let phase=x*1973+y*9277+(side+1)*26699+1013;
    phase=Math.imul(phase^(phase>>>16),0x85ebca77);
    phase=Math.imul(phase^(phase>>>13),0xc2b2ae3d);
    const phi=2*Math.PI*((k-side-1)*(Math.sqrt(5)-1)/2+(phase>>>12)/2**20);
    normal=norm([a*(X-Math.sin(angle)*Math.cos(phi)),a*(Y+Math.sin(angle)*Math.sin(phi)),-Z-Math.cos(angle)]);
  }
  const ci=-normal.reduce((s,v,i)=>s+v*d[i],0);
  assert.ok(ci>0);
  const sin2=eta**2*(1-ci**2);
  if(sin2>=1)return null;
  const ct=Math.sqrt(1-sin2);
  const out=d.map((v,i)=>eta*(v+ci*normal[i])-ct*normal[i]);
  if(out[2]<=0)return null;
  const s=(n1*ci-n2*ct)/(n1*ci+n2*ct),p=(n1*ct-n2*ci)/(n1*ct+n2*ci);
  const lambda=c=>(Math.sqrt(1+a*a*(1/(c*c)-1))-1)/2;
  const weight=(1-(s*s+p*p)/2)*(1+lambda(d[2]))/(1+lambda(d[2])+lambda(out[2]));
  return {d:out,weight};
}

function solve(x,y,{width,index,loss,gap,front,back},single=false){
  const u=(x-159.5)/900,v=(89.5-y)/900;
  const result=[0,0,0];
  for(let j=0;j<16;j++){
    const enter=cross(norm([u,v,1]),front?width:0,1,index,x,y,0,j);
    assert.ok(enter);
    const length=2/enter.d[2];
    let X=9.996*u+length*enter.d[0],Y=9.996*v+length*enter.d[1];
    assert.ok(Math.abs(X)<6&&Math.abs(Y)<6);
    const exit=single?{d:enter.d,weight:1}:cross(enter.d,back?width:0,index,1,x,y,1,j);
    if(!exit)continue;
    X+=gap*exit.d[0]/exit.d[2];Y+=gap*exit.d[1]/exit.d[2];
    if(Math.max(Math.abs(X),Math.abs(Y))>=50)continue;
    const c=[.45+.32*Math.sin(3*X+1.6*Y),.43+.28*Math.cos(4.7*Y-.9*X),.49+.33*Math.cos(11*X+2.6*Y)];
    for(let i=0;i<3;i++)result[i]+=c[i]*enter.weight*exit.weight*Math.exp(-length*loss[i])/16;
  }
  return result;
}
async function compare(t,p,opts,single=false){
  const frame=await linearFrame(p,rect);
  checkLinear(t,frame,(x,y)=>solve(x,y,opts,single),{...opts,single},channels);
  assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
  return frame;
}
function contrast(frame){
  const samples=frame.hdr.filter((_,i)=>i%3===2);
  const mean=samples.reduce((a,b)=>a+b)/samples.length;
  return Math.sqrt(samples.reduce((s,x)=>s+(x-mean)**2,0)/samples.length);
}
test('07.03 frosted entry, exit and both faces filter a moving chart at the physical distance',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    const start=await compare(t,p,initial);
    const key=async code=>{await p.key(code,true);await p.key(code,false);await p.ev('wl.step(1)');};
    await key('Space');
    const near=await compare(t,p,{...initial,gap:.25});
    await key('Digit1');
    const smooth=await compare(t,p,{...initial,gap:.25,front:false});
    await key('Digit2');
    await compare(t,p,{...initial,gap:.25,front:false,back:true});
    await key('KeyR');
    assert.ok((await compare(t,p,initial)).rgba.equals(start.rgba));
    const metrics=[smooth,near,start].map(contrast);
    t.diagnostic(JSON.stringify({blueContrast:metrics}));
    assert.ok(metrics[0]>metrics[1]&&metrics[1]>2*metrics[2]);
    for(const patch of [{back:true},{width:.21,front:false,back:true},{width:0},
        {width:.62,index:1,back:true},{index:1.24,back:true,width:.37,gap:3.5},
        {index:1.9,loss:[.22,.03,.44],width:.28,back:true}]){
      const opts={...initial,...patch};
      await p.ev('wl.io.write('+JSON.stringify(opts)+');wl.step(1)');
      await compare(t,p,opts);
    }
  });
});

test('07.03 a rough open interface refracts without a fictitious solid exit',async t=>{
  const run=await harness(t);
  const open=source.replace('rayMediumDepth:1,','').replace('boundary:true,','')
    .replace('draw Plate with Ground','draw s.Panel with Ground')
    .replace('vec3(0.0,0.0,9.0),NO_ROTATION,vec3(6.0,6.0,1.0)','vec3(0.0,0.0,8.0),yaw(180deg),vec3(12.0)')
    .replace('rough:r,','rough:finish.x,thickness:0.0,');
  await run({source:open},async p=>{
    const opts={...initial,loss:[0,0,0]};
    await p.ev('wl.io.write('+JSON.stringify(opts)+');wl.step(1)');
    await compare(t,p,opts,true);
  });
});
