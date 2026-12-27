// node toolkits/ledger/audit.mjs [--bench] [path/to/ledger.json [7 10 20 ...]]
import {readFileSync} from 'node:fs';
import {cpus} from 'node:os';
import {annualReference} from './reference.mjs';
import {createLedger} from '../../runtime/ledger.js';

const [file,...rates] = process.argv.slice(2).filter(x => x !== '--bench');
const spec = JSON.parse(readFileSync(file || new URL('../../examples/annual/ledger.json',import.meta.url),'utf8'));
const ledger = createLedger(spec);
const audit = {fixture:spec,rounding:'half-even per row, per half-year, in fen',tolerance:0,scenarios:[]};
function check(where) {
  const rows = spec.rows.filter(row=>Object.entries(where).every(([k,v])=>row[k]===v));
  const expected = annualReference(rows,ledger.params);
  const actual = ledger.totals(where);
  const differences = Object.keys(expected).filter(k => actual[k] !== expected[k]);
  if (differences.length) process.exitCode = 1;
  audit.scenarios.push({where,params:ledger.params,expected,actual,differences});
}
for (const rise of ['0',...rates.length ? rates : ['7','10','20']]) {
  for (const settled of [false,true]) {
    ledger.update({params:{rise,settled}});
    check({});
    for (const region of new Set(spec.rows.map(r=>r.region))) check({region});
    for (const row of spec.rows) check({id:row.id});
  }
}
if (process.argv.includes('--bench')) {
  const measure = f => {
    const start = performance.now();
    f();
    return performance.now() - start;
  };
  const summary = values => {
    values.sort((a,b)=>a-b);
    const at = p => +values[Math.ceil(p*values.length)-1].toFixed(4);
    return {median:at(.5),p95:at(.95)};
  };
  audit.benchmark = {device:cpus()[0].model,arch:process.arch,node:process.version,
    samples:21,warmup:5,unit:'ms',tables:[]};
  for (const size of [4,256,4096]) {
    const rows = Array.from({length:size},(_,i)=>({...spec.rows[i%spec.rows.length],id:String(i)}));
    const source = {...spec,rows};
    const active = createLedger(source), patch = [], rebuild = [];
    for (let i=-5;i<21;i++) {
      rows[0].baseCost = String(500+i);
      const t1 = measure(()=>active.update({patch:[{id:'0',baseCost:rows[0].baseCost}]}));
      let fresh;
      const t2 = measure(()=>{fresh=createLedger(source);});
      if (JSON.stringify(active.totals()) !== JSON.stringify(fresh.totals())) throw Error('Differential mismatch');
      if (i>=0) {patch.push(t1);rebuild.push(t2);}
    }
    audit.benchmark.tables.push({size,patch:summary(patch),rebuild:summary(rebuild),work:active.stats});
  }
}
console.log(JSON.stringify(audit,null,2));
