import test from 'node:test';
import assert from 'node:assert/strict';
import {topologyCache} from '../runtime/ray-geometry.js';

// A root with a two-face subtree on the left and a leaf on the right.
// Spatial order differs from author order. The last face uses radiance,
// while the first two use different surface attributes and a live tint.
function fixture(){
  const rows=new Float32Array(16*6),corners=new Float32Array(28*2);
  const order=new Uint32Array([80,48,64]);
  rows.set([6,1]);
  for(const k of [16,32])rows.set([-5,-5,-5,k===16?6:5,5,5,5],k);
  for(const [i,k] of order.entries()){
    rows[k+3]=i;
    rows[k+13]=i===0?1:0;
    rows[k+15]=i<2?2:1;
  }
  const positions=new Float32Array([0,0,0, 1,0,0, 1,1,0, 0,1,0]);
  const attributes=Float32Array.from({length:32},(_,i)=>i+.25);
  const card={material:3,positions,indices:new Uint16Array([0,1,2,2,3,0]),attributes,tint:[.5,1,.25,1]};
  const lamp={positions:new Float32Array([1,2,3, -4,0,1, 0,-1,1]),indices:new Uint32Array([2,0,1]),radiance:[2,3,1]};
  const list=[card,lamp];
  return {rows,corners,card,lamp,list,cache:topologyCache(list,rows,corners,order)};
}
test('secondary BVH refits in reverse order, preserving skip indices, material slots and original face IDs',()=>{
  const {rows,corners,card,lamp,list,cache}=fixture();
  assert.equal(cache.update(list),true);
  assert.deepEqual([...rows.slice(16,24)],[-4,-1,0,6,1,2,3,0]);
  assert.deepEqual([...rows.slice(32,40)],[-4,-1,0,5,1,2,3,0]);
  assert.deepEqual([...rows.slice(64,80)],[0,-1,1,2,1,3,2,0,-4,1,0,0,2,3,1,1]);
  assert.deepEqual([...corners.slice(0,8)],[...card.attributes.slice(16,24)]);
  assert.deepEqual([...corners.slice(28,36)],[...card.attributes.slice(0,8)]);
  assert.deepEqual([...corners.slice(52,56)],card.tint);
  card.material=8;card.tint[0]=.125;card.positions[3]=4;
  lamp.radiance[2]=6;
  assert.equal(cache.update(list),true);
  assert.equal(rows[20],4);assert.equal(rows[36],1);
  assert.equal(rows[92],8);assert.equal(rows[78],6);assert.equal(corners[24],.125);
  assert.equal(cache.update([card]),false);
  assert.equal(cache.update([{...card,indices:[0,1,2]},lamp]),false);
  assert.equal(cache.update([{...card,material:null},lamp]),false);
});
test('secondary BVH rejects invalid coordinates, stale partitions and bad radiance',()=>{
  const {cache,list,card,lamp}=fixture();
  lamp.radiance[0]=Infinity;
  assert.throws(()=>cache.update(list),/Invalid ray/);
  lamp.radiance[0]=1;card.positions[6]=NaN;
  assert.throws(()=>cache.update(list),/Invalid vertex/);
  card.positions[6]=1e4;
  assert.equal(cache.update(list),true);
  assert.equal(cache.update(list),false);
});
