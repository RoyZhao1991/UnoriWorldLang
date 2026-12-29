import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {finish as old} from '../../../../src/mesh.mjs';
import {finish as next} from '../../../../../partial/src/mesh.mjs';
import {grid} from './mesh-inputs.mjs';
import {rng} from '../../../util.mjs';
const digest=createHash('sha256');
const random=rng(41996);
let count=0,meshCount=0;
function trial(m,angle){
  const save=structuredClone(m);
  const a=old(m,angle),b=next(m,angle);
  assert.deepEqual(a,b);assert.deepEqual(m,save);
  for(const k of ['pos','nrm','uv','idx','weld'])digest.update(Buffer.from(Float64Array.from(b[k]).buffer));
  count++;
  return b;
}
const sample={
  pos:[0,0,0,1,0,0,0,1,0,0,0,-1,0,0,0,0,0,0],
  uv:[0,0,1,0,0,1,0,1,1,1,0,0],
  nrm:[0,1,0,0,-0,0,0,0,1,0,-1,0,0,1,0,0,-1,0],
  idx:[0,1,2,1,0,3,4,1,2,5,1,2,0,1,2]
};
const hard=trial(sample,0),soft=trial(sample,Math.PI);
assert.notEqual(hard.idx[1],hard.idx[3]);
assert.equal(soft.idx[1],soft.idx[3]);
for(const result of [hard,soft]){
  assert.equal(result.idx[0],result.idx[4]);
  assert.equal(result.idx[0],result.idx[12]);
  assert.notEqual(result.idx[0],result.idx[6]);
  assert.notEqual(result.idx[0],result.idx[9]);
  for(const v of [6,9])assert.equal(result.weld[result.idx[0]],result.weld[result.idx[v]]);
}
const snapshot=structuredClone(hard);
sample.nrm[1]=-1;trial(sample,0);
sample.uv[0]=1;trial(sample,0);
sample.nrm[1]=0;trial(sample,0);
assert.deepEqual(snapshot,hard);
for(let n=2;n<=16;n+=2){
  for(const kind of ['explicit','implicit','mixed','split'])for(let j=0;j<5;j++){
    const m=grid(n,kind);meshCount++;
    const original=structuredClone(m);
    const first=trial(m,0);
    for(let i=0;i<m.pos.length;i+=3){
      if(random()<.3)m.nrm.splice(i,3,0,-0,0);
      else if(random()<.5)m.nrm.splice(i,3,(i&1)?Number.MIN_VALUE:2**-149,-0,0);
      if(random()<.2)m.uv[2*i/3+1]=random();
    }
    for(const crease of [0,.15,Math.PI,random()])trial(m,crease);
    const second=trial(original,0);
    assert.deepEqual(first,second);
  }
}
console.log(JSON.stringify({count,meshCount,hard:hard.idx,soft:soft.idx,digest:digest.digest('hex')}));
