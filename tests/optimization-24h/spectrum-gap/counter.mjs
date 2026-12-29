// Preserve the observed exception rather than silently replacing the first pair.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const runs=['mixed-ref','mixed-test','mirror/mixed-ref','mirror/mixed-test'].map(name=>
  JSON.parse(readFileSync(name+'-1920.json')));
const indices=(a,b,k)=>a.frames.flatMap((f,i)=>JSON.stringify(f[k])===JSON.stringify(b.frames[i][k])?[]:[i+1]);
for(const [index,row] of runs.entries()){
  assert.equal(row.info.page,runs[index%2].info.page);
  assert.equal(row.frames.length,112);
  for(const key of ['device','features','bytes','sequence','initial','passes','errors','traces'])
    assert.deepEqual(row[key],runs[0][key]);
  assert.deepEqual(indices(row,runs[1],'state'),[]);
  assert.deepEqual(indices(row,runs[1],'hdr'),[]);
  assert.deepEqual(indices(row,runs[1],'rgba'),index?[]:[1,2]);
  console.log(index,row.utc,row.info.page,createHash('sha256').update(JSON.stringify(row.frames)).digest('hex'),indices(row,runs[1],'rgba'));
}
