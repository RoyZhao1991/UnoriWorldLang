// Public replay. No author source, hidden tasks, private request text or
// browser needed. A separate command audits the private ledgers in place.
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';

const dir=new URL('../../../evidence/optimization-24h/revision/',import.meta.url);
const read=file=>readFileSync(new URL(file,dir));
const {entries,order,version}=JSON.parse(gunzipSync(read('ledger.json.gz')));
const reference=JSON.parse(read('summary.json'));
const observed=JSON.parse(read('observer-digests.json'));
const arms=['W0','W1','T'];
const sum=(list,f)=>list.reduce((n,e)=>n+f(e),0);
const middle=list=>{
  const a=list.slice().sort((x,y)=>x-y);
  return (a[(a.length-1)>>1]+a[a.length>>1])/2;
};
assert.equal(version,'42244ff3b33858ff68990f38f59e8b63004add03286e49f47ca1c2cad1f37f07');
assert.equal(entries.length,30);
assert.equal(new Set(order).size,30);
assert.deepEqual(entries.map(e=>e.key),order);
for(const e of entries){
  assert.equal(e.actualModelUsage,null);
  assert.equal(e.version,version);
  assert.equal(e.key,e.id+'-'+e.arm);
  assert.equal(sum(e.calls,x=>x.request+x.reply),e.traffic.visible);
  assert.equal(sum(e.calls,x=>x.request),e.traffic.requests);
  assert.equal(sum(e.calls,x=>x.reply),e.traffic.replies);
  assert.equal(e.calls.length,e.traffic.calls);
  assert.equal(e.source.revisions.length,e.source.repairRounds+1);
  for(const stage of ['first','final']){
    assert.equal(e[stage].groups.length,3);
    assert.equal(e[stage].steps,sum(e[stage].groups,x=>x.steps));
    for(const g of e[stage].groups){
      const row=observed[e.key].find(r=>r.stage===stage&&r.group===g.group);
      assert.equal(g.output,row.sha256);
      assert.equal(g.automatic,!!row.automatic);
    }
    const src=e.source[stage];
    for(const k of ['added','deleted'])assert.equal(src[k],sum(src.changes,x=>x[k]));
    assert.equal(src.hunks,sum(src.changes,x=>x.ranges.length));
  }
}
for(const stage of ['first','final']){
  assert.deepEqual(entries.filter(e=>!e[stage].auto).map(e=>e.key).sort(),
    reference.automaticFailures[stage].slice().sort());
}
function stats(arm,predicate){
  const group=entries.filter(e=>e.arm===arm&&predicate(e));
  const tot=f=>sum(group,f);
  const calls=(f,g)=>tot(e=>sum(e.calls,c=>f(c)?g(c):0));
  return {
    arm,n:group.length,steps:tot(e=>e.final.steps),
    first:tot(e=>e.source.first.full),firstAdded:tot(e=>e.source.first.added),firstDeleted:tot(e=>e.source.first.deleted),
    passes:tot(e=>+e.first.auto),repairs:tot(e=>e.source.repairRounds),
    full:tot(e=>e.source.final.full),added:tot(e=>e.source.final.added),deleted:tot(e=>e.source.final.deleted),
    neutral:tot(e=>e.neutral.added),hunks:middle(group.map(e=>e.source.final.hunks)),
    calls:tot(e=>e.traffic.calls),requests:tot(e=>e.traffic.requests),replies:tot(e=>e.traffic.replies),
    visible:tot(e=>e.traffic.visible),work:calls(c=>c.op.startsWith('work.'),c=>c.reply),
    docs:calls(c=>c.op.startsWith('docs.'),c=>c.reply),edit:calls(c=>c.op==='edit',c=>c.request),
    context:calls(c=>c.op==='context',()=>1),afterFirstIO:calls(c=>c.stage==='repair',c=>c.request+c.reply),
    wall:middle(group.map(e=>e.wall.submitMs)),host:middle(group.map(e=>e.wall.hostMs))
  };
}
const report={};
for(const [name,fn] of [['initialSix',e=>+e.id<=12],['extension',e=>+e.id>=13],['all',()=>true]]){
  report[name]=arms.map(a=>stats(a,fn));
  assert.ok(report[name].every(r=>r.steps===report[name][0].steps));
}
for(const row of report.all)assert.equal(row.steps,reference.steps[row.arm]);
console.log(JSON.stringify(report,null,2));
