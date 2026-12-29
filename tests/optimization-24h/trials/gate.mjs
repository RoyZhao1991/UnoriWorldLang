// Replay evidence without a GPU. Keep all counterexamples in the compressed
// source records and list the first failure and number per independent check.
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {manifest,logs} from './records.mjs';
import {drafts,sha,verifyExtra} from './replay.mjs';
import {reference,schedule,verifyState} from './oracle.mjs';
import {common,extra} from './visual-checks.mjs';

const [dir,mode]=process.argv.slice(2);
const preview=mode==='--preview';
assert.ok(dir,'evidence directory required');
const all=drafts(logs()),results=[],comparisons=[];
for(const {name} of manifest.records){
  const id=name.slice(0,2),keys=schedule(id),expected=keys.map(reference(id));
  const pair={};
  let three;
  for(const draft of all.filter(t=>t.id===id)){
    const {side,stage,sourceSHA256,submitted}=draft;
    const key=[id,side,stage].join('-'),file=join(dir,key+'.json.gz');
    if(preview&&!existsSync(file))continue;
    const bytes=readFileSync(file),record=JSON.parse(gunzipSync(bytes));
    for(const [k,v] of Object.entries({id,side,stage,sourceSHA256,submitted,base:manifest.base}))assert.equal(record[k],v);
    const {device,frames,diagnostics}=record;
    const errors={};
    function check(name,index,fn){
      try{fn();}catch(e){
        if(!errors[name])errors[name]={step:index+1,message:e.message,count:0};
        errors[name].count++;
      }
    }
    const failure=diagnostics?.find(d=>d.severity==='error');
    if(failure)errors.compile={step:0,message:failure.message,count:1};
    else{
      assert.ok(!device.adapter.isFallbackAdapter&&device.adapter.vendor);
      assert.deepEqual(record.errors,[]);
      if(!preview)assert.equal(frames.length,keys.length);
      for(const [i,v] of frames.entries()){
        const r=expected[i];
        check('state',i,()=>verifyState(v.state,r));
        check('extra',i,()=>verifyExtra(id,v.state,v.extra,r,side));
        check('display',i,()=>common(id,v,i,keys[i]));
        check('drawing',i,()=>extra(id,v,side,r));
      }
      if(side==='three')three=frames;else pair[stage]=frames;
    }
    const item={key,submitted,sha256:sha(bytes),device:device??null,count:frames.length,errors};
    results.push(item);
    console.log(key,frames.length,Object.keys(errors).length?errors:'ok');
  }
  if(!three)continue;
  for(const [stage,world] of Object.entries(pair)){
    const comparison={id,stage,count:0};
    for(const [i,v] of world.entries()){
      const b=three[i];if(!b)break;
      comparison.count++;
      for(const field of ['state','hdr','rgba','canvasFormat','hdrFormat','coverage','peak']){
        if(JSON.stringify(v[field])===JSON.stringify(b[field]))continue;
        const entry=comparison[field]??={different:0,first:i+1};
        entry.different++;
      }
    }
    comparisons.push(comparison);console.log('  paired',comparison);
  }
}
if(!preview){
  const file=join(dir,'visual.json'),report={results,comparisons};
  if(mode==='--record')writeFileSync(file,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  else assert.deepEqual(report,JSON.parse(readFileSync(file)));
}
