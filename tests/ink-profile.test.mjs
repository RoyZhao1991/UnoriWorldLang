import test from 'node:test';
import assert from 'node:assert/strict';
import {inkProfile} from '../runtime/ink-profile.js';

function raster(w,h,opacity){
  const bytes=new Uint8ClampedArray(4*w*h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)bytes[4*(y*w+x)+3]=opacity(x,y);
  return bytes;
}
function probes(w,h,xy){
  return new Float32Array(xy.flatMap(([x,y],i)=>[x/w,y/h,.375,i]));
}

// Independent binary64 reference. Enumerate each half-coverage edge once,
// including the transparent exterior. Search all crossings for every query.
// All coordinates here are in pixels, with centers at x+.5 and y+.5.
function reference(mask,w,h){
  const alpha=(x,y)=>x<0||y<0||x>=w||y>=h?0:mask[(y*w+x)*4+3]/255;
  const sites=[];
  let area=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const a=alpha(x,y);
    area+=a;
    if(a<.5)continue;
    for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
      const b=alpha(x+dx,y+dy);
      if(b>=.5)continue;
      const k=(a-.5)/(a-b);
      sites.push([x+.5+dx*k,y+.5+dy*k]);
    }
  }
  function signed(ix,iy){
    if(!sites.length)return 0;
    let distance=Infinity;
    for(const [x,y] of sites)distance=Math.min(distance,Math.hypot(x-ix-.5,y-iy-.5));
    return alpha(ix,iy)>=.5?distance:-distance;
  }
  function sample(x,y){
    const left=Math.floor(x-.5),top=Math.floor(y-.5);
    let sum=0;
    for(const ix of [left,left+1])for(const iy of [top,top+1]){
      sum+=signed(ix,iy)*(1-Math.abs(x-ix-.5))*(1-Math.abs(y-iy-.5));
    }
    return Math.max(0,sum);
  }
  return {area,sample,signed};
}

test('ink profile reproduces a brute-force contour search at pixel centers',t=>{
  let seed=11107,checked=0,maxPixelError=0;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  for(let trial=0;trial<100;trial++){
    const w=1+Math.floor(random()*16),h=1+Math.floor(random()*16);
    const mask=raster(w,h,()=>trial===0?0:trial===1?255:trial===2?1:Math.floor(random()*256));
    const p=probes(w,h,Array.from({length:w*h},(_,i)=>[i%w+.5,Math.floor(i/w)+.5]));
    const ref=reference(mask,w,h),got=inkProfile(mask,w,h,p);
    assert.ok(got instanceof Float32Array);
    assert.equal(got.length,p.length);
    for(let i=0;i<w*h;i++){
      const d=Math.max(0,ref.signed(i%w,Math.floor(i/w)));
      const error=Math.abs(d-h*got[4*i+2]);
      assert.ok(error<2e-6,'trial '+trial+' pixel '+i+' error '+error);
      maxPixelError=Math.max(maxPixelError,error);
      assert.ok(Math.abs(got[4*i+3]-Math.sqrt(ref.area/(w*h))/h)<1e-7);
      assert.ok(Math.hypot(got[4*i],got[4*i+1])<=1.000001);
      checked++;
    }
  }
  assert.equal(checked,7747);
  t.diagnostic(JSON.stringify({checked,maxPixelError}));
});

test('subpixel interpolation uses signed distances, handles holes and crops, and ignores RGB and sample metadata',()=>{
  const w=19,h=7,mask=raster(w,h,(x,y)=>{
    if(x>=4&&x<=9&&y>=2&&y<=4)return 0;
    return x===12?127:x===13?128:x===14?0:x===18?196:255;
  });
  const ref=reference(mask,w,h);
  const p=probes(w,h,[[0,0],[0,h],[w,0],[w,h],[1.8,3.7],[3.72,3.55],[5,3],[9.95,3],
    [12.5,3],[12.75,3],[13.5,3],[14.25,3],[18.8,5],[18.99,4.99]]);
  const saved=p.slice(),rgba=mask.slice(),got=inkProfile(mask,w,h,p);
  assert.deepEqual(p,saved);assert.deepEqual(mask,rgba);
  for(let i=0;i<p.length;i+=4){
    const px=ref.sample(p[i]*w,p[i+1]*h);
    assert.ok(Math.abs(got[i+2]*h-px)<2e-6);
    assert.ok(Math.abs(got[i+3]*h-Math.sqrt(ref.area/(p.length/4)))<2e-6);
    assert.ok(Math.hypot(got[i],got[i+1])<=1.000001);
    p[i+2]=0;p[i+3]=42;
  }
  assert.equal(got[4*6+2],0);
  assert.ok(got[4*5]>.9&&got[4*7]<-.9);
  for(let i=0;i<mask.length;i+=4)mask.set([255,130,35],i);
  assert.deepEqual(inkProfile(mask,w,h,p),got);
});

test('ink gradients point outwards in screen axes and decay continuously at the center of a stroke',()=>{
  const w=32,h=16,ink=raster(w,h,x=>x>=8&&x<24?255:0);
  const xy=[[8,8],[24,8],[16,0],[16,h],[8.5,8],[7.5,8],[16,8],[15.99,8],[16.01,8],[15.75,8],[16.25,8]];
  const out=inkProfile(ink,w,h,probes(w,h,xy));
  for(const [i,[x,y]] of [[-1,0],[1,0],[0,-1],[0,1]].entries()){
    assert.equal(out[4*i],x);assert.equal(out[4*i+1],y);
    assert.equal(out[4*i+2],0);
  }
  assert.equal(out[4*4+2],.5/h);assert.equal(out[4*5+2],0);
  assert.equal(Math.hypot(out[24],out[25]),0);
  assert.ok(out[28]<0&&out[32]>0&&Math.max(-out[28],out[32])<.01);
  assert.ok(out[36]<out[28]&&out[40]>out[32]);
});

test('antialiased circle normals match analytic directions through a full turn',t=>{
  const w=64,h=64,r=21;
  const mask=raster(w,h,(x,y)=>255*(.5+r-Math.hypot(x+.5-32,y+.5-32)));
  const angles=Array.from({length:72},(_,i)=>i*Math.PI/36);
  const xy=angles.map(a=>[32+(r-1)*Math.cos(a),32+(r-1)*Math.sin(a)]);
  const got=inkProfile(mask,w,h,probes(w,h,xy));
  let maxDegrees=0;
  for(const [i,a] of angles.entries()){
    const x=got[4*i],y=got[4*i+1],dot=Math.cos(a)*x+Math.sin(a)*y;
    assert.ok(Math.abs(Math.hypot(x,y)-1)<1e-6);
    maxDegrees=Math.max(maxDegrees,Math.acos(Math.min(1,dot))*180/Math.PI);
  }
  assert.ok(maxDegrees<3);
  t.diagnostic(JSON.stringify({angles:angles.length,maxDegrees}));
});

test('empty, subthreshold and single-pixel masks retain well-defined pitch and finite output',()=>{
  const p=Float32Array.of(.5,.5,1,0);
  const mask=a=>raster(1,1,()=>a);
  for(const a of [0,1,127,128,255]){
    const [x,y,z,pitch]=inkProfile(mask(a),1,1,p);
    assert.equal(Math.hypot(x,y),0);
    assert.ok(Math.abs(z-(a<128?0:1-127.5/a))<1e-7);
    assert.equal(pitch,Math.fround(Math.sqrt(a/255)));
  }
  assert.deepEqual(inkProfile(mask(255),1,1,new Float32Array()),new Float32Array());
  for(const [w,h] of [[0,0],[0,3],[3,0]])assert.deepEqual(inkProfile(mask(0),w,h,p),new Float32Array(4));
  assert.throws(()=>inkProfile(mask(0),1,2,p),RangeError);
  assert.throws(()=>inkProfile(mask(0),1,1,p.subarray(1)),RangeError);
  assert.throws(()=>inkProfile(mask(0),2,.5,p),RangeError);
});

test('sparse stencils agree with the complete contour on islands, empty rows, checkerboards and distant edges',()=>{
  for(const [w,h,f] of [[233,105,(x,y)=>((x-40)**2+(y-30)**2<400||x>100&&y>60)?255:0],
                          [7,473,(x,y)=>x<4||y===30||y>398?128:127],
                          [95,48,(x,y)=>(x+y)%2?0:255],
                          [419,67,()=>255]]){
    const mask=raster(w,h,f);
    const ref=reference(mask,w,h);
    const p=probes(w,h,[[0,0],[w,h],[w/2,h/2],[.2,h-2.25],[w-2.5,2.25],
      ...Array.from({length:21},(_,i)=>[(i*31+.24)%w,(i*19+.67)%h])]);
    const a=inkProfile(mask,w,h,p);
    for(let i=0;i<p.length;i+=4){
      const d=ref.sample(p[i]*w,p[i+1]*h);
      assert.ok(Math.abs(a[i+2]*h-d)<1e-5);
      const single=inkProfile(mask,w,h,p.subarray(i,i+4));
      assert.deepEqual(single.slice(0,3),a.slice(i,i+3));
    }
  }
});
