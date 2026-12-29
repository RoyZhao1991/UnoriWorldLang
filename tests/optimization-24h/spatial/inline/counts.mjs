// Structural diagnostic only. Record the original size() result at its
// return point. Check full products before comparing traversal counts.
import assert from 'node:assert/strict';
import {cpSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {workloads} from './cases.mjs';
import {sha} from '../harness.mjs';
import {mem} from '../../../util.mjs';
const labels=new RegExp(process.env.SELECT??'^(skerry|form-order|afterheat-active|orbit-domains/world|no-helper|rail-5|spectrum-512|electric-8|electric-10)$');
function withCounters(original){
  let source=original;
  function change(target,body){
    assert.equal(source.split(target).length,2,target);
    source=source.replace(target,()=>body);
  }
  change("eachExpr(list, () => n++); return n;",`
  eachExpr(list, () => n++);
  if (globalThis.work) {
    const meter = globalThis.work;
    meter.sizeRequests++;
    meter.visits += n;
    if (!globalThis.seen.has(list)) {
      globalThis.seen.add(list);
      meter.distinctBodies++;
      meter.distinctVisits += n;
    }
  }
  return n;`);
  change('  const callers = new Map();',`
  globalThis.seen = new WeakSet();
  globalThis.work = {sizeRequests:0,visits:0,distinctBodies:0,distinctVisits:0};
  globalThis.metrics.push(globalThis.work);
  const callers = new Map();`);
  change('  m.funcs.forEach(visit);',`
  m.funcs.forEach(visit);
  globalThis.work = null;
  globalThis.seen = null;`);
  change('  const imp = new Set(); let more = true;',`
  const diag = globalThis.metrics.at(-1);
  diag.purity = {functions:m.funcs.length, edges:0, firstVisit:0, reach:0, fixpoint:0};
  for (const f of m.funcs) eachS(f.body, s => {
    diag.purity.firstVisit++;
    if (s.o === 'call') diag.purity.edges++;
  });
  const imp = new Set(); let more = true;`);
  change('const reach = (f, seen) => { eachS(f.body, s => {', 'const reach = (f, seen) => { eachS(f.body, s => { diag.purity.reach++;');
  change('if (!imp.has(f)) eachS(f.body, s => {', 'if (!imp.has(f)) eachS(f.body, s => { diag.purity.fixpoint++;');
  return source;
}
if(process.argv[2]==='--worker'){
  const {compile,defaultRead}=await import(pathToFileURL(resolve(process.argv[3],'src/compile.mjs')));
  const out=[];
  for(const {label,program} of workloads()){
    if(!labels.test(label))continue;
    globalThis.metrics=[];
    const file=program.file??mem;
    const c=compile(file,{readFile:p=>p===file?program.text:defaultRead(p)});
    assert.deepEqual(c.diags.json(),[]);
    out.push({label,source:sha(program.text),wasm:sha(c.wasm),wgsl:sha(c.wgsl),ir:c.ir.stats,passes:globalThis.metrics});
  }
  console.log(JSON.stringify(out));
}else{
  const root=mkdtempSync(resolve(tmpdir(),'wl-inline-counts-'));
  const out={utc:new Date(),node:process.version,cases:[],variants:[]};
  try{
    cpSync('hold',root,{recursive:true});
    for(const base of ['hold','tip-measured','reuse']){
      const code=readFileSync(base+'/src/opt.mjs','utf8');
      out.variants.push({base,sha:sha(code)});
      writeFileSync(resolve(root,'src/opt.mjs'),withCounters(code));
      const child=spawnSync(process.execPath,[fileURLToPath(import.meta.url),'--worker',root],{encoding:'utf8'});
      assert.equal(child.status,0,child.stderr?.slice(-1500));
      const rows=JSON.parse(child.stdout);
      if(!out.cases.length)out.cases=rows.map(({passes,...item})=>({...item,metrics:[]}));
      assert.equal(rows.length,out.cases.length);
      for(const [i,{passes,...item}] of rows.entries()){
        const {metrics,...reference}=out.cases[i];
        assert.deepEqual(item,reference);
        if(metrics.length)assert.deepEqual(passes.map(p=>p.purity),metrics[0].map(p=>p.purity));
        metrics.push(passes);
      }
    }
    for(const {label,metrics} of out.cases)console.error(label,metrics.map(p=>p.map(v=>v.visits).join('+')).join(' / '));
    console.log(JSON.stringify(out));
  }finally{rmSync(root,{recursive:true,force:true});}
}
