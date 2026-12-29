// Private ledgers remain with the evaluator. Export only counts, ranges
// and fingerprints. No inference about system prompts or hidden tokens.
import {readFileSync,writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const [freeze,directory,out]=process.argv.slice(2);
const F=resolve(freeze),L=resolve(directory);
const output=resolve(out);
process.chdir(F); // Diagnostic source paths are relative to the registered host.
const load=p=>import(pathToFileURL(join(F,'trial',p)));
const {tokens,costs,audit}=await load('account.mjs');
const {configuration,text}=await load('host.mjs');
const json=file=>JSON.parse(text(file));
const sha=x=>createHash('sha256').update(x).digest('hex');
const reg=json(join(L,'registered.json'));
const lock=readFileSync(join(F,'trial-lock.json'));
assert.equal(sha(lock),reg.seal);
assert.equal(sha(reg.prompt),reg.promptHash);
const entries=[];
const leading=files=>Object.fromEntries(Object.entries(files).map(([file,s])=>[file,s.replace(/^[\t ]+/gm,'')]));
const count=line=>tokens(line+'\n');
for(const k of reg.order){
  const dir=join(L,k),input=json(dir+'.json'),a=json(join(dir,'audit.json'));
  assert.equal(a.version,reg.version);assert.equal(a.actualModelUsage,null);
  const rows=text(join(dir,'events.ndjson')).trimEnd().split('\n').map(JSON.parse);
  const docs=Object.fromEntries(Object.entries(input.docs).map(([k,p])=>[k,text(p)]));
  const config=await configuration({...input,root:F,docs});
  config.handshake=rows[0].handshake;
  const {result,snapshots}=await audit(config,rows,text(join(dir,'seal.txt')).trim(),F);
  const {wall,...record}=a;
  assert.deepEqual(result,record);
  const tick=text(join(dir,'timeline.ndjson')).trimEnd().split('\n').map(JSON.parse);
  assert.equal(rows.length,tick.length);
  const first=rows.findIndex(r=>r.kind==='snapshot');
  const ms=i=>Date.parse(tick[i].utc)-Date.parse(tick[0].utc);
  assert.equal(ms(first),wall.firstMs);assert.equal(ms(rows.length-1),wall.submitMs);
  const fields={},calls=[];
  let category='open',verb='start',request=count(rows[0].handshake);
  let priorCall=0;
  for(const r of rows){
    if(r.kind==='snapshot')continue;
    if(r.kind==='request'){
      const q=JSON.parse(r.request);
      verb=q.op??'context';
      category=['find','read'].includes(verb)?(q.file?.startsWith('doc/')?'docs':'work'):verb;
      request=count(r.request);priorCall=r.seq;
      continue;
    }
    const reply=count(r.reply),stage=priorCall>first?'repair':'first';
    const tag=category==='work'||category==='docs'?category+'.'+verb:category;
    const row=fields[tag]??={request:0,reply:0,calls:0};
    row.request+=request;row.reply+=reply;row.calls++;
    calls.push({op:tag,stage,request,reply,error:JSON.parse(r.reply).ok===false});
  }
  for(const [k,field] of [['requests','request'],['replies','reply']])
    assert.equal(calls.reduce((sum,r)=>sum+r[field],0),a.traffic[k]);
  assert.equal(calls.length,a.traffic.calls);
  const {full,added,deleted,hunks}=await costs(F,leading(config.base),leading(snapshots.at(-1).files));
  const neutral={full,added,deleted,hunks};
  const gpu=json(join(dir,'review-gpu.json')),cpu=json(join(dir,'review-cpu.json'));
  function stageInfo(stage){
    const rows=gpu.entries.filter(e=>e.stage===stage);
    assert.equal(rows.length,3);
    const sim=cpu.entries.filter(e=>e.stage===stage);
    assert.equal(sim.length,3);
    const auto=rows.every(e=>e.automatic&&e.observed===0&&!e.failed)&&sim.every(e=>e.syntax===true||e.sim===0);
    return {auto,steps:rows.reduce((s,r)=>s+r.steps,0),
      groups:rows.map(e=>({group:e.group,steps:e.steps,output:sha(readFileSync(join(dir,e.result))),
        automatic:e.automatic??false,compileFailure:!!e.failed,sim:e.sim,observed:e.observed,render:e.render}))};
  }
  entries.push({key:k,...a,fields,calls,neutral,first:stageInfo('first'),final:stageInfo('final')});
}
const data={version:reg.version,seal:reg.seal,files:reg.files,order:reg.order,utc:reg.utc,device:reg.device,
  protocol:reg.promptHash,commonInstructionWithPlaceholder:tokens(reg.prompt),entries};
writeFileSync(output,gzipSync(JSON.stringify(data),{level:9}),{flag:'wx'});
console.log(data.version,data.entries.length);
