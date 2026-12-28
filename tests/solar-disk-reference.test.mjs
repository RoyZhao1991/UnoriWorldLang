import assert from 'node:assert/strict';
import test from 'node:test';
import {disk,direction} from './solar-disk-reference.mjs';
import {reference} from './focus-roots-reference.mjs';

const deg=Math.PI/180;
const diff=(a,b)=>Math.max(...a.map((v,i)=>Math.abs(v-b[i])));

// A separate cap quadrature in incident angular coordinates. Avoid
// singularities here. This does not use the exit-area transformation.
function angular(x,y,options,n=32,m=16){
  const {diameter,angle}=options;
  const c=Math.cos(angle*deg),s=Math.sin(angle*deg);
  const edge=Math.cos(diameter/2),rgb=[0,0,0];
  for(let i=0;i<n;i++){
    const z=1-(1-edge)*(i+.5)/n,r=Math.sqrt(1-z*z);
    for(let j=0;j<m;j++){
      const phi=2*Math.PI*j/m,u=.6*z+.8*r*Math.cos(phi),v=r*Math.sin(phi);
      const sun=[u*c-v*s,u*s+v*c,-.8*z+.6*r*Math.cos(phi)];
      const color=direction(x,y,sun,options);
      for(let k=0;k<3;k++)rgb[k]+=color[k]*(2/(1+edge))/(m*n);
    }
  }
  return rgb;
}

test('directional limit matches independent cubic roots and the rotating stop',()=>{
  let worst=0;
  for(const angle of [0,30,90])for(let stop=0;stop<=3;stop++)
    for(let x=150;x<170;x++)for(let y=80;y<100;y+=3){
      const options={angle,stop};
      worst=Math.max(worst,diff(disk(x,y,options),reference(x,y,options)));
    }
  assert.ok(worst<2e-11,String(worst));
});

test('projected solar irradiance agrees with solid-angle integration away from folds',()=>{
  for(const angle of [0,30,90])for(let stop=0;stop<=3;stop++){
    const options={angle,stop,diameter:.53*deg};
    const rgb=disk(159,89,options);
    assert.ok(diff(rgb,angular(159,89,options))<1e-8);
    assert.ok(diff(rgb,reference(159,89,options))>.0001);
  }
  const base=disk(159.5,89.5,{diameter:deg});
  for(const angle of [30,90])assert.ok(diff(base,disk(159.5,89.5,{angle,diameter:deg}))<1e-13);
});

test('a finite disk has finite energy at a directional fold',()=>{
  const u=.6*Math.sqrt(Math.sqrt(5)-2);
  const x=159.5+u*(u*u-.36)/(u*u+.36)*450/13.996;
  assert.throws(()=>disk(x,89.5),/singular/);
  const rgb=disk(x,89.5,{diameter:.53*deg});
  assert.ok(rgb.every(v=>v>.6&&v<.9));
  assert.ok(diff(rgb,disk(x,89.5,{diameter:.53*deg,order:48}))<1e-10);
});

test('exit-coordinate integration converges through folds and partial occlusions',()=>{
  const cases=[
    [30,4,154,80,0],[30,.53,159,98,2],[30,1,166,92,0],[0,1,164,89,3],
    [0,2,163,89,3],[0,4,162,89,0],[90,4,169,87,2],[0,.53,165,89,1]
  ];
  for(const [angle,diameter,x,y,stop] of cases){
    const options={angle,diameter:diameter*deg,stop};
    const a=disk(x,y,options),b=disk(x,y,{...options,order:48});
    assert.ok(diff(a,b)<1e-8,JSON.stringify({x,y,a,b}));
  }
  const blocked=disk(165,89,{stop:1,diameter:.53*deg});
  const clear=disk(165,89,{diameter:.53*deg});
  assert.ok(clear[1]-blocked[1]>.001&&clear[1]-blocked[1]<.002);
});

test('invalid directions, receiver patches and angular sizes are rejected',()=>{
  assert.throws(()=>direction(159,89,[.3,0,-.4]),/unit Sun/);
  assert.throws(()=>direction(159,89,[-.6,0,.8]),/cone/);
  assert.throws(()=>disk(0,0),/aperture/);
  for(const diameter of [-1,5*deg,NaN])assert.throws(()=>disk(159,89,{diameter}),/angular/);
});
