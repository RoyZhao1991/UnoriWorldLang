// Compare computed versus fragment-evaluated terms directly, in a separate
// diagnostic render pass. Do not infer changes to fused callers from this.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {writeFileSync,readFileSync} from 'node:fs';
import {variant} from './candidate.mjs';
import {compile} from '../../../../src/compile.mjs';
import {validate} from '../../../../verify/index.mjs';
import {ROOT} from '../../../util.mjs';
import {digest} from '../../../scatter-beam.mjs';
import {bind,session,sequence} from '../../../industry-orbit/build.mjs';
const [mode,dir]=process.argv.slice(2);
const {html,plan}=variant(compile(join(ROOT,'examples/equation-orbit/main.wl'),{verify:validate,portable:true}),true);
const file=join(dir,'probe.json');
if(mode==='record'){
  await session(1920,{world:html},open=>open('world',async(p,start)=>{
    const setup=await bind('world',p,1920,start);
    const rows=await p.ev(`(async()=>{const rows=[];
      for(const k of ${JSON.stringify(sequence)}){app.draw(k);rows.push({state:app.state(),xor:await probe()});}
      return rows;})()`,30000);
    writeFileSync(file,JSON.stringify({setup,plan,page:digest(html),rows})+'\n',{flag:'wx'});
  }));
}
const data=JSON.parse(readFileSync(file)),frames=JSON.parse(readFileSync(join(dir,'check-1920.json'))).records[0].frames;
assert.deepEqual(data.plan,plan);
assert.equal(data.page,digest(html));
assert.equal(data.rows.length,sequence.length);
let diff=0;
for(const [i,r] of data.rows.entries()){
  assert.deepEqual(r.state,frames[i].state);
  assert.equal(r.xor.length,4*plan.size);
  diff+=r.xor.filter(Boolean).length;
}
console.log({total:sequence.length*4*plan.size,diff});
