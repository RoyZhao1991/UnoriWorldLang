import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createLedger} from '../runtime/ledger.js';
import {annualReference} from '../toolkits/ledger/reference.mjs';

const annual = () => JSON.parse(readFileSync(new URL('../examples/annual/ledger.json',import.meta.url),'utf8'));
const sheet = {
  name:'退货量', key:'id',source:{id:'store',version:1,asOf:'2025-04-01T00:00:00Z'},
  periods:{prior:['2024-02-01','2024-02-29'],jan:['2025-01-01','2025-01-31'],feb:['2025-02-01','2025-02-28']},
  columns:{id:{type:'text'},before:{type:'integer',unit:'件',period:'prior'},
    last:{type:'integer',unit:'件',period:'jan'},now:{type:'integer',unit:'件',period:'feb'}},
  rows:[{id:'东',before:'100',last:'10',now:'9'},{id:'西',before:'20',last:'30',now:'41'}],
  formulas:{annual:{expr:['yoy','now','before'],aggregate:'formula',scale:4},
    sequential:{expr:['periodGrowth','now','last'],aggregate:'formula',scale:4}}
};
test('adjacent monthly, quarterly, weekly and prior-year growth validate periods before computing',()=>{
  const l=createLedger(sheet);
  assert.equal(l.totals().annual,'-58.3333');
  assert.equal(l.totals().sequential,'25');
  assert.equal(l.totals({id:'东'}).sequential,'-10');
  l.update({patch:[{id:'西',last:15}]});
  assert.equal(l.stats.formulas,1);
  assert.equal(l.stats.aggregates,1);
  assert.equal(l.totals().sequential,'100');
  assert.equal(l.totals().annual,'-58.3333');
  const pick = (last,feb) => createLedger({...sheet,periods:{...sheet.periods,jan:last,feb},formulas:{sequential:sheet.formulas.sequential}});
  for (const [a,b] of [
    [['2024-01-01','2024-03-31'],['2024-04-01','2024-06-30']],
    [['2024-12-27','2025-01-02'],['2025-01-03','2025-01-09']]
  ]) assert.equal(pick(a,b).totals().sequential,'25');
  for (const [a,b] of [
    [['2024-01-01','2024-03-31'],['2024-04-02','2024-06-30']],
    [['2024-12-27','2025-01-02'],['2025-01-03','2025-02-09']]
  ]) assert.throws(()=>pick(a,b),{code:'PERIOD'});
  const wrong=structuredClone(sheet);
  wrong.periods.prior=['2023-02-01','2023-02-28'];
  assert.throws(()=>createLedger(wrong),{code:'PERIOD'});
  wrong.periods.prior=['2024-02-01','2024-02-28'];
  assert.throws(()=>createLedger(wrong),{code:'PERIOD'});
  wrong.periods.prior=['2024-02-01','2024-03-01'];
  assert.throws(()=>createLedger(wrong),{code:'PERIOD'});
});

test('empty table transitions invalidate independent aggregate constants, restore rejects delayed responses',()=>{
  const l=createLedger({...sheet,rows:[],formulas:{fixed:{expr:'2.1',aggregate:'formula'}}});
  assert.equal(l.totals().fixed,null);
  l.update({insert:sheet.rows});
  assert.equal(l.totals().fixed,'2.1');
  const token=l.request('read');
  assert.throws(()=>l.receive({...token,sourceId:'other'},{}),{code:'STALE'});
  l.update({rows:[]});
  assert.equal(l.totals().fixed,null);
  assert.throws(()=>l.receive(token,{insert:sheet.rows}),{code:'STALE'});
});

test('every single-column edit matches complete recomputation and leaves unrelated records unchanged',()=>{
  const spec=annual(), l=createLedger(spec);
  const params={rise:'17.8125',firstShare:'40.125',settled:false};
  l.update({params});
  for(const col of ['priorRevenue','priorCost','revenue','baseCost']){
    for (const row of spec.rows) {
      const before=l.rows().filter(r=>r.id!==row.id);
      row[col]=col==='revenue'?'100000001.000001':'123.000005';
      l.update({patch:[{id:row.id,[col]:row[col]}]});
      assert.equal(l.stats.visited,1);
      assert.deepEqual(l.rows().filter(r=>r.id!==row.id),before);
      assert.deepEqual(l.totals(),annualReference(spec.rows,params));
    }
  }
});

test('precision and calendar options are checked even before the first data push',()=>{
  const spec=annual();
  spec.rows=[];
  spec.columns.revenue.unit='元';
  assert.throws(()=>createLedger(spec),{code:'UNIT'});
  spec.columns.revenue.unit='万元';
  spec.periods.budget=['2026-01-01','2026-12-30'];
  assert.throws(()=>createLedger(spec),{code:'PERIOD'});
});
