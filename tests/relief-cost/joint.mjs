// Same measurement and validation functions as the old baseline in all
// cells of the two-factor experiment. No frame or sample is filtered.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {cpus,loadavg,release,totalmem} from 'node:os';
import {ROOT} from '../util.mjs';
import {hash} from '../mesh-relief/build.mjs';
import {sequence} from '../mesh-relief/verify.mjs';
import {candidate} from './candidate.mjs';
import {report} from './report.mjs';

const [action='audit',group='factorial',folder]=process.argv.slice(2);
assert.ok(['factorial','repeat'].includes(group));
const repeat=group==='repeat',prefix=repeat?'repeat':'joint';
assert.ok(['record','audit','check'].includes(action));
const out=folder?resolve(folder):join(ROOT,'evidence/relief-cost');
const save=(file,data)=>writeFileSync(join(out,file),JSON.stringify(data)+'\n',{flag:'wx'});
const read=file=>JSON.parse(readFileSync(join(out,file)));
const widths=[1920,3840],variants=repeat?['base','original','certified']:['base','fused','telemetry','both'];
const ids=repeat?['three','certified','babylon','original','base']:['base','three','telemetry','both','babylon','fused'];
const gates=Object.fromEntries(widths.map(w=>[w,{}]));
const cleanup=[];
process.argv.splice(2,100,'library');
function cadence(v){
  process.env.WL_PROFILE_CADENCE=v==='telemetry'||v==='both'||v==='certified'?'64':'1';
}
try{
  for(const variant of variants){
    const c=candidate(variant);
    cleanup.push(c.clean);
    const load=file=>import(pathToFileURL(join(c.src,'tests',file+'.mjs')));
    const {quality}=await load('mesh-relief/verify');
    const {resolved}=await load('relief-cold/distance');
    const {pagesFor,visit}=await load('relief-schedule/page');
    const {measure,validate,background,cpu}=await load('relief-schedule/run');
    const dir=variant==='original'?join(ROOT,'evidence/relief-schedule'):variant==='base'?join(ROOT,'evidence/relief-pass/shadows-bloom-cinema'):join(out,variant);
    cadence(variant);
    for(const w of widths){
      const gate=await quality(w,false,dir,'resolved',resolved);
      assert.ok(gate.summary.eligible);
      const {pages,info,probe,output}=pagesFor(w);
      assert.deepEqual(info,gate.data.header.info);
      const ref=gates[w].base;
      const previous=JSON.parse(readFileSync(join(ROOT,'evidence/relief-pass/shadows-bloom-cinema','round-1-'+w+'.json')));
      assert.equal(previous.header.measure,hash(measure.toString()));
      assert.equal(previous.header.visit,hash(visit.toString()));
      if(!ref)assert.equal(previous.header.page,output);
      const fused=variant==='fused'||variant==='both'||variant==='certified';
      const engines=gate.data.engines;
      for(const id of ['world','babylon','three']){
        assert.equal(hash(engines[id].frames),previous.header.frames);
        if(variant==='original'){
          const initial=JSON.parse(readFileSync(join(dir,'round-1-'+w+'.json')));
          assert.equal(initial.header.page,output);
          assert.equal(initial.header.measure,hash(measure.toString()));
          assert.equal(engines[id].work.length,id==='world'?20:5);
          if(id==='world')continue;
        }
        if(!ref)continue;
        const base=ref.gate.data.engines[id];
        if(id!=='world')assert.equal(pages[id],ref.pages[id]);
        assert.deepEqual(engines[id].frames,base.frames);
        assert.deepEqual(engines[id].work,base.work.filter((_,i)=>!(id==='world'&&fused&&i===2)));
      }
      const header={quality:hash(gate.data),page:output,probe,measure:hash(measure.toString()),
        visit:hash(visit.toString()),frames:previous.header.frames};
      gates[w][variant]={gate,pages,visit,measure,validate,background,cpu,header};
    }
    console.log('verified',variant);
  }
  const blocks=[];
  if(action!=='check'){
    for(let round=0;round<3;round++)for(const w of round%2?widths.toReversed():widths){
      const set=gates[w],{cpu,background}=set.base;
      const forward=ids.slice(round*2).concat(ids.slice(0,round*2)),order=forward.concat(forward.toReversed());
      const header={w,round:round+1,order,sequence,variants:Object.fromEntries(variants.map(k=>[k,set[k].header]))};
      const file=prefix+'-'+(round+1)+'-'+w+'.json';
      function check(row,i){
        assert.equal(row.key,order[i]);
        const current=variants.includes(row.key)?row.key:'base';
        const id=variants.includes(row.key)?'world':row.key;
        cadence(current);
        set[current].validate(row,id,i<ids.length?0:3,set[current].gate);
        if(id==='world')assert.equal(row.features.interval,Number(process.env.WL_PROFILE_CADENCE));
      }
      if(action==='record'){
        assert.ok(!existsSync(join(out,file)));
        const host={model:cpus()[0].model,cores:cpus().length,totalmem:totalmem(),kernel:release(),node:process.version};
        const d={header,host,utc:new Date().toISOString(),loadavg:loadavg(),background:background(),cpu:cpu(),runs:[]};
        for(const [i,key] of order.entries()){
          const current=variants.includes(key)?key:'base';
          const id=variants.includes(key)?'world':key;
          cadence(current);
          const {pages,visit,measure}=set[current];
          await visit(w,pages,id,async(p,setup)=>{
            const samples=await p.ev('('+measure+')('+JSON.stringify(sequence)+','+(i>=ids.length)+')',120000);
            const row={id,key,...setup,...samples};
            check(row,i);
            d.runs.push(row);
          });
          console.log(round+1,w,key,i+1);
        }
        Object.assign(d,{end:new Date().toISOString(),cpuEnd:cpu(),backgroundEnd:background()});
        save(file,d);
      }
      const d=read(file);
      assert.deepEqual(d.header,header);assert.equal(d.runs.length,order.length);
      assert.ok(Date.parse(d.end)>Date.parse(d.utc));
      if(blocks.length){
        assert.deepEqual(d.host,blocks[0].host);
        assert.ok(Date.parse(d.utc)>=Date.parse(blocks.at(-1).end));
      }
      d.runs.forEach(check);
      blocks.push(d);
    }
    const summary=report(gates,blocks,repeat);
    const file=repeat?'repeat-summary.json':'summary.json';
    if(action==='record')save(file,summary);
    assert.deepEqual(read(file),summary);
  }
}finally{for(const done of cleanup)done();}
