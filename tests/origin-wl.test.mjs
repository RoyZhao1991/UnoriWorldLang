// Compare real .wl simulations and packed camera data against independent
// f64 geometry. Never convert a world address to one large f32.
import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT} from './util.mjs';

function open(id){
  const path=join(ROOT,'acceptance','03',id+'.wl');
  const c=compile(path,{verify:validate});
  assert.ok(c.proof.ok);
  assert.deepEqual(c.diags.list,[]);
  const p=instantiate(c),reference=instantiate(compile(path,{opt:false}));
  p.init();reference.init();
  const address=name=>c.meta.state[id+'.'+name].addr>>2;
  function cell(name){
    const i=address(name);
    const grid=[...p.i32.subarray(i,i+3)];
    const local=[...p.f32.subarray(i+3,i+6)];
    assert.ok(local.every(x=>x>=-.5&&x<.5));
    return {grid,local};
  }
  const off=name=>c.meta.layout[name].addr>>2;
  function render(n,slot){
    p.view(0,3840,2160);
    p.drain();
    assert.equal(p.i32[off('stats')],n);
    const a=off('insts')+16*slot;
    const xyz=[...p.f32.subarray(a,a+3)];
    const dot=j=>xyz.reduce((s,x,k)=>s+p.f32[off('frame')+j+k]*x,p.f32[off('frame')+j+3]);
    const w=dot(12);
    return [1920*(1+dot(0)/w),1080*(1-dot(4)/w)];
  }
  const read=name=>p.state(id+'.'+name);
  function step(){
    assert.equal(read('ok'),1);
    assert.equal(p.hash(),reference.hash());
    p.tick();reference.tick();
  }
  return {cell,render,step,read};
}
const residual=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
const project=([x,y,z])=>[1920+1080*Math.sqrt(3)*x/(-z),1080-1080*Math.sqrt(3)*y/(-z)];

test('03.01 floating eye traverses signed cell boundaries and returns with a micrometre witness',t=>{
  const {cell,read,step,render}=open('03.01');
  assert.deepEqual(read('distant'),[-3000000000,2500000000,-1202000000]);
  const start=cell('eye'),crossings=[0,0,0],snapshots=[];
  let previous=start,maxMicro=0,maxPixel=0;
  for(let i=0;i<=8192;i++){
    const j=Math.min(i,8192-i);
    const travel=[j/1024,-j/2048,j/512];
    const expected=[2-travel[0],-1-travel[1],-7-travel[2]];
    const eye=cell('eye');
    for(let k=0;k<3;k++){
      assert.equal(eye.grid[k]-start.grid[k]+(eye.local[k]-start.local[k]),travel[k]||0);
      crossings[k]+=Math.abs(eye.grid[k]-previous.grid[k]);
    }
    previous=eye;
    assert.equal(read('naive'),0);
    assert.equal(residual(read('displacement'),travel),0);
    assert.equal(residual(read('apparent'),expected),0);
    maxMicro=Math.max(maxMicro,residual(read('micro'),[1e-6,-2e-6,3e-6]));
    const xy=render(1,0);
    maxPixel=Math.max(maxPixel,residual(xy,project(expected)));
    if(i<=4096)snapshots.push(xy);
    else assert.deepEqual(xy,snapshots[j]);
    step();
  }
  assert.deepEqual(previous,start);
  // X and Z start just short of the positive boundary. Y starts just
  // short of the negative boundary and traverses two cells in each leg.
  assert.deepEqual(crossings,[8,4,16]);
  t.diagnostic(JSON.stringify({crossings,maxMicroMetres:maxMicro,maxPixel}));
  assert.ok(maxMicro<8e-8);
  assert.ok(maxPixel<.001);
});

test('03.02 four nested frames, inverse placement and 4K projection agree for a full orbit',t=>{
  const {cell,read,step,render}=open('03.02');
  const anchor=[210000000,-612000000,74000000],origin=[Math.fround(.4999),Math.fround(-.34),.25];
  let maxRoot=0,maxLocal=0,maxWorld=0,maxPixel=0,maxProbe=0,first,rebase=0,last;
  for(let i=0;i<=720;i++){
    const a=2*Math.PI*i/720,c=Math.cos(a),s=Math.sin(a);
    const tip=[-.5+1.25*c,.125,-1.25*s];
    // Quarter turn about Z, yaw about Y, then 1/16 root scale.
    const sample=[tip[0]+(.25*c+.75*s)/16,tip[1]+.5/16,tip[2]+(.75*c-.25*s)/16];
    const location=cell('tip');
    if(last&&location.grid.some((x,k)=>x!==last[k]))rebase++;
    last=location.grid;
    const actual=location.grid.map((x,k)=>x-anchor[k]+location.local[k]-origin[k]);
    maxWorld=Math.max(maxWorld,residual(actual,[2*tip[2],2*tip[1],-2*tip[0]]));
    assert.equal(read('unitRatio'),1/16);
    maxRoot=Math.max(maxRoot,residual(read('pose').slice(0,3),tip));
    maxLocal=Math.max(maxLocal,residual(read('roundTrip'),[.5,-.25,.75]));
    maxProbe=Math.max(maxProbe,residual(read('sampleInRoot'),sample));
    const xy=render(3,2);
    maxPixel=Math.max(maxPixel,residual(xy,project([sample[0],sample[1],sample[2]-5])));
    if(i===0)first=xy;
    if(i===720)assert.deepEqual(xy,first);
    step();
  }
  t.diagnostic(JSON.stringify({rebase,maxWorld,maxRoot,maxLocal,maxProbe,maxPixel}));
  assert.ok(rebase>10);
  assert.ok(maxWorld<1e-5&&maxRoot<1e-5&&maxLocal<2e-5&&maxProbe<1e-5);
  assert.ok(maxPixel<.005);
});
