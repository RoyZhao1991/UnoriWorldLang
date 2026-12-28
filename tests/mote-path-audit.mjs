// Rebuild the two exact page variants and re-evaluate all six rounds.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {compile} from './archive-optics.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT} from './util.mjs';
import {digest} from './scatter-beam.mjs';
import {beforeContact,wordBuild,wordSummary} from './light-words-cost.mjs';
const load=name=>JSON.parse(readFileSync(join(ROOT,'evidence',name+'.json')));
const results={};
for(const mode of ['near-1080','busy-180','sparse-1080','sparse-2160']){
  const [work,height]=mode.split('-');
  const {info}=wordBuild(work,true);
  const prior=load('particle/'+mode+'-1');
  assert.equal(info.source,prior.info.source);
  assert.equal(info.indexed,prior.info.indexed);
  assert.notEqual(info.proposed,info.indexed);
  const reps=Array.from({length:6},(_,i)=>load('particle-path/'+mode+'-'+(i+1)));
  for(const [i,r] of reps.entries()){
    assert.deepEqual(r.info,info);
    assert.deepEqual([r.config.mode,r.config.height,r.config.round],[work,+height,1+i%2]);
    assert.deepEqual(r.runs[0].shots,prior.runs[0].shots);
  }
  const summary=wordSummary(reps);
  for(const result of Object.values(summary)){
    assert.equal(result.latency.n,384);
    assert.equal(result.batch.n,48);
  }
  results[mode]={all:summary,pairs:[0,2,4].map(i=>wordSummary(reps.slice(i,i+2)))};
}
const transition=load('particle-path/transition');
assert.deepEqual(transition.counts,[4096,0,1,32,33,64,255,256,257,1023,1024,1025,2048,2049,3072,3073,4095,4096,257,255,32,1,0,4096]);
const tables=load('particle/checks').table.rows;
for(const [i,state] of [[0,'lit'],[9,'dark']]){
  assert.equal(transition[state].rgba,tables[i].hash);
  assert.match(transition[state].hdr,/^[0-9a-f]{64}$/);
}
assert.notEqual(transition.dark.hdr,transition.lit.hdr);
const product=compile(join(ROOT,'acceptance/07/mirror-particle-table.wl'),{portable:true,release:true,verify:validate});
assert.ok(product.proof.ok&&product.meta.rayShader.includes('if(words<=8u)'));
const html=webPage(beforeContact(product));
assert.equal(digest(html),load('particle-path/release').sha256);
console.log(JSON.stringify({results,release:digest(html)},null,2));
