import assert from 'node:assert/strict';
import test from 'node:test';
import {beamPages,openPages,digest} from './scatter-beam.mjs';
import {linearFrame} from './ray-linear.mjs';

// Independent uniform double-precision quadrature. No ray/lamp range
// intersections or WGSL midpoint weights are used here. Both sources
// lie inside the homogeneous tank, so the two path lengths simply add.
const loss=[.46,.48,.54],card=[.015,.031,.07];
const aperture=Math.cos(Math.PI/20),lens=Math.tan(.27)/90;
const sources=[[-2.45,1.29,5.3,1,-.55,-.12,[96,26,3]],[2.45,1.29,4.7,-1,-.55,.12,[2,41,115]]];
function reference(x,y,steps){
  const u=(x-159.5)*lens,v=(89.5-y)*lens,n=Math.hypot(u,v,1);
  const g=.15,k=g*(1.55-.55*g*g),dt=2.5*n/steps;
  const result=card.map((c,j)=>c*Math.exp(-loss[j]*n*2.5));
  for(const [px,py,pz,ax,ay,az,color] of sources){
    const norm=Math.hypot(ax,ay,az);
    for(let j=0;j<steps;j++){
      const distance=dt*(j+.5),z=3.75+distance/n;
      const a=px-u*(z+1.996),b=py-v*(z+1.996),c=pz-z;
      const d2=a*a+b*b+c*c,len=Math.sqrt(d2);
      if(d2>=49)continue;
      const cosine=-(a*ax+b*ay+c*az)/(norm*len);
      if(cosine<=aperture)continue;
      const q=Math.min(1,4*(cosine-aperture)/(1-aperture));
      const fall=1-(d2/49)**2;
      const phase=(1-k*k)/(1-k*(a*u+b*v+c)/(n*len))**2;
      const flux=dt*.25*.91*phase*q*q*(3-2*q)*fall*fall/(.35+d2);
      for(let i=0;i<3;i++)result[i]+=flux*color[i]*loss[i]*Math.exp(-loss[i]*(distance+len));
    }
  }
  return result;
}
function error(samples){
  const ordered=samples.toSorted((a,b)=>a-b);
  return {n:samples.length,mean:samples.reduce((a,b)=>a+b,0)/samples.length,
    p99:ordered[Math.ceil(samples.length*.99)-1],max:ordered.at(-1)};
}
test('07.03 restricted lamp integration resolves thin spot tips and avoids unlit regions without losing pixels',async t=>{
  const {pages,info}=beamPages();
  const frames={};
  await openPages(320,pages,async open=>{
    for(const name of Object.keys(pages)){
      frames[name]=await open(name,async p=>{
        assert.equal(await p.ev('wl.world.cinema.stats.rayTriangles'),16);
        return linearFrame(p,[0,0,320,180]);
      });
    }
  });
  const hashes=Object.fromEntries(Object.entries(frames).map(([k,f])=>[k,
    {rgba:digest(f.rgba),hdr:digest(new Float32Array(f.hdr))}]));
  assert.deepEqual(hashes.checked,hashes.focused);
  assert.deepEqual(hashes.fast,hashes.focused);
  assert.deepEqual(hashes.bounded,hashes.focused);
  assert.notEqual(hashes.uniform.hdr,hashes.focused.hdr);
  const uniform=[],focused=[],delta=[];
  for(let y=0;y<180;y+=3)for(let x=y%4;x<320;x+=4){
    const ref=reference(x,y,4096),half=reference(x,y,2048);
    for(let k=0;k<3;k++){
      const j=(320*y+x)*3+k;
      uniform.push(Math.abs(frames.uniform.hdr[j]-ref[k]));
      focused.push(Math.abs(frames.focused.hdr[j]-ref[k]));
      delta.push(Math.abs(half[k]-ref[k]));
    }
  }
  const a=error(uniform),b=error(focused),control=error(delta);
  t.diagnostic(JSON.stringify({info,hashes,uniform:a,focused:b,control}));
  assert.ok(control.mean<.00001);
  assert.ok(b.mean<a.mean*.25&&b.p99<a.p99*.25&&b.max<a.max*.25);
});
