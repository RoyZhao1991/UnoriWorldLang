// Validate the aggregate on a checkout with no development transcripts.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const data=name=>JSON.parse(readFileSync(new URL('../../../../evidence/optimization-24h/revision/'+name,import.meta.url)));
const {rows,encoding}=data('transport.json');
const usage=data('usage/measures.json').rows;
const id=r=>r.id+'-'+r.arm;
const controls=new Map(usage.map(u=>[id(u),u]));
assert.equal(encoding,'o200k_base');
assert.equal(controls.size,30);
assert.equal(rows.length,30);
const operations=['source.find','source.read','docs.find','docs.read'];
const modes=['old','plain','compact','reuse','preview'];
const sums={};
for(const row of rows){
  const control=controls.get(id(row));
  assert.ok(control&&controls.delete(id(row)));
  for(const mode of modes){
    assert.deepEqual(Object.keys(row[mode]).sort(),operations.slice().sort());
    const arm=sums[row.arm]??={};
    const tally=arm[mode]??={calls:0,request:0,reply:0,rows:0,extra:0,previews:0,notices:0};
    for(const op of operations){
      const record=row[mode][op];
      const key=op.replace('docs.','doc.')+'.';
      assert.deepEqual(Object.keys(record).sort(),Object.keys(tally).sort());
      for(const field in record){
        assert.ok(Number.isSafeInteger(record[field])&&record[field]>=0);
        tally[field]+=record[field];
      }
      const baseline=suffix=>control[key+suffix]??0;
      assert.equal(record.rows,baseline('payloadHits'));
      if(mode==='old'){
        assert.equal(record.calls,baseline('calls'));
        assert.equal(record.request,baseline('requests'));
        assert.equal(record.reply,baseline('replies'));
        assert.equal(record.extra,0);
      }
      if(!op.endsWith('.read'))assert.equal(record.extra,0);
      assert.ok(record.extra<=baseline('calls'));
      if(mode!=='preview'||op!=='docs.find')assert.equal(record.previews,0);
      assert.ok(record.previews<=record.rows);
      assert.equal(record.notices,0);
      assert.ok(record.calls>=baseline('calls'));
    }
  }
}
assert.equal(controls.size,0);
assert.deepEqual(Object.keys(sums).sort(),['T','W0','W1']);
for(const [arm,stats]of Object.entries(sums)){
  const baseline=stats.old.request+stats.old.reply;
  for(const [mode,r]of Object.entries(stats)){
    const n=r.request+r.reply;
    console.log(arm,mode,n,(100*(n/baseline-1)).toFixed(2)+'%',r.calls,r.rows,r.extra,r.previews);
  }
}
assert.equal(Object.values(sums).reduce((n,s)=>n+s.old.calls,0),129);
assert.equal(Object.values(sums).reduce((n,s)=>n+s.old.rows,0),3923);
