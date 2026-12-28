import test from 'node:test';
import assert from 'node:assert/strict';
import {topologyCache} from '../runtime/ray-geometry.js';

for(const faceWords of [28,40])for(const endpoints of [false,true]){
  test('motion refit preserves the rest pose and face slots, words='+faceWords+', endpoints='+endpoints,()=>{
    const order=new Uint32Array([48,32]),rows=new Float32Array(64);
    rows.set([4,1]);rows.set([-2e9,-2,-2,4,2e9,2,2],16);
    rows[35]=1;rows[47]=2;rows[61]=1;rows[63]=2;
    const corners=new Float32Array(faceWords*2).fill(-23);
    const p=new Float32Array([1e9,0,-0, 1,1,0, 0,1,0, 3,0,0]);
    const attrs=n=>Float32Array.from({length:32},(_,i)=>n+0.5*i);
    const a={material:0,volume:-4,positions:p,indices:[0,1,2],attributes:attrs(2),tint:[1,.5,0,1]};
    const b={material:2,positions:p,indices:[3,2,1],attributes:attrs(10),tint:[.5,.25,1,.5]};
    const uploads=[],points=new Float32Array(12);
    const deform={movers:new Set([0]),refresh:x=>uploads.push(x.slice())};
    const cache=topologyCache([a,b],rows,corners,order,endpoints,{deform,faceWords,points});
    assert.equal(cache.bytes,48+order.byteLength+rows.byteLength+corners.byteLength+8+48);
    assert.ok(cache.update([a,b]));
    assert.deepEqual([...uploads[0]],[1e9,0,-0,3, 1,1,0,0, 0,1,0,1]);
    assert.equal(rows[62],-4);
    assert.equal(rows[52],endpoints?1:-1e9);
    for(const [slot,object] of [b,a].entries()){
      const expected=object.indices.flatMap(i=>Array.from(object.attributes.slice(8*i,8*i+8)));
      assert.deepEqual([...corners.slice(slot*faceWords,(slot+1)*faceWords)],
        [...expected,...object.tint,...Array(faceWords-28).fill(-23)]);
    }
    const before=rows.slice();
    assert.equal(cache.update([b,a]),false);
    assert.deepEqual(rows,before);
    assert.equal(uploads.length,1);
    p[0]=.25;a.indices=[1,0,2];a.tint[2]=.75;
    assert.ok(cache.update([a,b]));
    assert.deepEqual([...uploads[1]],[1,1,0,3, .25,0,-0,0, 0,1,0,1]);
    assert.equal(corners[faceWords+26],.75);
  });
}
