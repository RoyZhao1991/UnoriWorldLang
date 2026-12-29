// Public verification of the measurement identities, independent of Git,
// private event streams, tokenizer and working-tree query implementations.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {hashes} from './pinned.mjs';
const evidence=new URL('../../../../evidence/optimization-24h/revision/',import.meta.url);
const load=file=>JSON.parse(readFileSync(new URL(file,evidence),'utf8'));
const usage=load('usage/measures.json');
const {arms,...recorded}=load('discovery/report.json');
const costs=load('discovery/breakdown.json');
const operations=['source.find','source.read','doc.find','doc.read'];
const cohorts=['W0','W1','T'];
const sum=(xs,fn)=>xs.reduce((n,x)=>n+fn(x),0);
const modes=['first','cover','expand','full'];
const fields=['channels','compact','session','referenced'];

function numericOnly(value) {
  if(value!==null&&typeof value==='object') {
    for(const v of Object.values(value))numericOnly(v);
  }else assert(Number.isSafeInteger(value)&&value>=0);
}
numericOnly(arms);
numericOnly(costs.arms);
assert.deepEqual(recorded,hashes);
assert.deepEqual(costs.columns,fields);
assert.deepEqual(Object.keys(arms).sort(),[...cohorts].sort());
assert.deepEqual(Object.keys(costs.arms).sort(),[...cohorts].sort());

let requests=0,rows=0;
for(const arm of cohorts){
  const {all,matched}=arms[arm].overall;
  const {old,first,cover,expand,full}=all;
  const groups=costs.arms[arm];
  assert.deepEqual(Object.keys(groups).sort(),[...operations].sort());
  const sessions=usage.rows.filter(x=>x.arm===arm);
  assert.equal(sessions.length,10);
  const prior=(op,key)=>sum(sessions,x=>x[op+'.'+key]??0);
  for(const op of operations){
    assert.equal(groups[op].old,prior(op,'requests')+prior(op,'replies'));
    for(const mode of ['cover','expand','full'])assert.equal(groups[op][mode].length,fields.length);
  }
  for(const [key,field]of Object.entries({queries:'calls',hits:'payloadHits',request:'requests',reply:'replies'}))
    assert.equal(old[key],sum(operations,op=>prior(op,field)));
  assert.equal(old.channels,old.request+old.reply);
  requests+=old.queries;
  rows+=old.hits;
  for(const mode of modes){
    const item=all[mode],subset=matched[mode];
    assert.equal(item.initialCalls,old.queries);
    assert.equal(item.received+item.missing,old.hits);
    assert.equal(item.complete+item.previews,item.received);
    assert.equal(item.calls,item.initialCalls+(item.nextCalls??0)+(item.retryCalls??0)+(item.expandCalls??0));
    assert.equal(item.channels,item.initialTokens+(item.nextTokens??0)+(item.retryTokens??0)+(item.expandTokens??0));
    assert.equal(item.channels,item.request+item.reply);
    assert.equal(item.compact,item.request+item.compactReply);
    assert.equal(item.session,item.request+item.sessionReply);
    assert.equal(item.exact,subset.sameHits.queries);
    assert.equal(item.exactBody,subset.sameBodies.queries);
    assert.equal(subset.sameBodies.previews,0);
    assert(item.exactBody<=item.exact&&item.exact<=old.queries);
    assert(item.exact>=old.queries-item.missingQueries-item.extraQueries);
    assert(item.exact<=old.queries-Math.max(item.missingQueries,item.extraQueries));
    for(const key of ['queries','hits','original',...fields]){
      assert(subset.sameBodies[key]<=subset.sameHits[key]);
      const upper=key==='original'?old.channels:fields.includes(key)?item[key]:old[key];
      assert(subset.sameHits[key]<=upper);
    }
    if(mode!=='first'){
      assert.equal(item.missing,0);
      fields.forEach((key,i)=>assert.equal(item[key],sum(operations,op=>groups[op][mode][i])));
    }
    if(mode==='full'||mode==='expand'){
      assert.equal(item.previews,0);
      assert.deepEqual(subset.sameHits,subset.sameBodies);
    }
  }
  assert.equal(first.calls,old.queries);
  assert.equal(first.channels,cover.initialTokens);
  assert.equal(cover.previews,expand.beforeExpand);
  assert.equal(cover.extra,expand.extra);
  assert(cover.channels<=expand.channels);
  for(const shape of [all.samePreview,all.sameFull]){
    assert.equal(shape.channels,shape.request+shape.reply);
    assert.equal(shape.compact,shape.request+shape.single);
    assert.equal(shape.session,shape.request+shape.stateful);
    assert.equal(shape.repage.channels,shape.repage.request+shape.repage.reply);
    assert(shape.repage.calls>=old.queries);
  }
  console.log(arm,JSON.stringify({
    old:old.channels,first:first.channels,firstMissing:first.missing,covered:cover.channels,
    expanded:expand.channels,full:full.channels,packed:full.compact,withVersion:full.session,
    withLines:full.referenced,sameBodies:matched.full.sameBodies,
  }));
}
assert.equal(requests,129);
assert.equal(rows,3923);
console.log('Accounted for '+requests+' requests and '+rows+' target lines.');
