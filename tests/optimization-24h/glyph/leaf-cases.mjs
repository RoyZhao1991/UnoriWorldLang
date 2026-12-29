// Exact leaf comparisons across both lexical and nearest-neighbour ties.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.env.WL_GLYPH_DIR;
const read=async dir=>(await import(pathToFileURL(join(root,dir,'runtime/ink-match.js')))).matchInk;
const old=await read('base'),next=await read('next');
const p=x=>[x,.5],f32=2**-149,big=3.4e38;
const cloud=[
  [p(.7),p(.4),p(.3),p(.2)],[[.2,.1],[.2,.2],[.2,.4],[.2,.3]],
  [[.1,.4],[.2,.3],[.3,.2],[.4,.1]],[[.1,.1],[.2,.2],[.3,.3],[.4,.4]],
  [[0,-0],[0,-0],[0,+0],[0,+0]],[[0,0],[0,1],[1,0],[1,1]],
  [[f32,0],[0,-f32],[-f32,f32],[0,f32]],[[big,-big],[-big,big],[big,big],[-big,-big]],
  [[.1,.1],[.1,.1],[.2,.1],[.3,.1]],[[1,3],[3,1],[2,2],[4,4]]
];
function points(coords,n,reverse){
  const ordered=reverse?coords.slice().reverse():coords;
  return Float32Array.from(ordered.flatMap(([x,y],i)=>[x,y,1,i<n?0:1]));
}
let checked=0;
for(const a of cloud)for(const b of cloud)for(const reverse of [false,true])
  for(const left of [2,3,4])for(const right of [2,3,4]){
    const x=points(a,left,reverse),y=points(b,right,!reverse);
    for(const aspect of [1e-210,1e-6,.25,1,4,1e6,1e210]){
      const opts={beforeText:'Ab',afterText:'Ac',aspect};
      assert.deepEqual(next(x,y,opts),old(x,y,opts));checked++;
    }
  }
let seed=7789;
const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
for(const count of [7,40,128,1023,1024,2047,2048,4096,8191,8192,12288,65536]){
  for(let k=0;k<4;k++){
    const p=new Float32Array(count*4),q=p.slice();
    for(const a of [p,q])for(let j=0;j<a.length;j+=4){
      const size=k===1?9:259000;
      a[j]=(1+Math.floor(rand()*size))/size;
      a[j+1]=(1+Math.floor(rand()*size))/size;
      a[j+2]=1;
      a[j+3]=Math.floor(rand()*(k===0?1:5));
    }
    const opts={beforeText:'AABCD',afterText:'DAC12',aspect:[.75,1.2,2.9,5.6][k]};
    assert.deepEqual(next(p,q,opts),old(p,q,opts));checked++;
  }
}
console.log({checked});
