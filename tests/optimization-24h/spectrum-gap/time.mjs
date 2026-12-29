// Rotate the four starting positions, mirror each block and reverse the
// single-vs-batch order. No observations, pass recorders or texture reads
// on timing pages. All original queue waits and input samples are retained.
import {cpus,totalmem,release,loadavg} from 'node:os';
import {join,resolve} from 'node:path';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';
import {load,compareResources,widths} from './changed.mjs';
const [action,path]=process.argv.slice(2);
assert.ok(['quality','record','audit','check'].includes(action));
const dir=resolve(path),variants=['ref','test'],ids=['ref','three','test','babylon'];
process.env.WL_PROFILE_CADENCE='64';
process.argv.splice(2,100,'library');
const host={model:cpus()[0].model,cores:cpus().length,totalmem:totalmem(),kernel:release(),node:process.version};
const gates=new Map();
for(const w of widths){
  const set={};gates.set(w,set);
  for(const variant of variants){
    const get=f=>load(dir,variant,f);
    const {quality,sequence}=await get('mesh-relief/verify');
    const {hash}=await get('mesh-relief/build');
    const {masked}=await get('relief-cold/coverage');
    const {resolved}=await get('relief-cold/distance');
    const {pagesFor,visit}=await get('relief-schedule/page');
    const {measure,validate,background,cpu}=await get('relief-schedule/run');
    const gate=await quality(w,action==='quality',join(dir,'check-'+variant),'resolved',resolved);
    assert.ok(gate.summary.eligible);
    const {pages,info,probe,output}=pagesFor(w);
    assert.deepEqual(info,gate.data.header.info);
    const header={quality:hash(gate.data),page:output,probe,measure:hash(measure.toString()),
      visit:hash(visit.toString()),frames:hash(gate.data.engines.world.frames)};
    if(set.ref){
      const ref=set.ref;
      for(const id of ['world','three','babylon']){
        const a=ref.gate.data.engines[id],b=gate.data.engines[id];
        assert.deepEqual(a.device,b.device);assert.deepEqual(a.work,b.work);
        assert.deepEqual(a.frames,b.frames);assert.deepEqual(a.traces,b.traces);
        assert.equal(a.work.length,5);
        if(id==='world')compareResources(a.bytes,b.bytes,w);
        else assert.equal(pages[id],ref.pages[id]);
      }
      for(const k of ['measure','visit','probe','frames'])assert.equal(header[k],ref.header[k]);
      assert.deepEqual(sequence,ref.sequence);
    }
    set[variant]={masked,gate,header,sequence,pages,measure,validate,background,cpu,visit};
    console.log('gate',w,variant,header.frames,gate.summary.world.bytes);
  }
}
const blocks=[];
if(action==='record'||action==='audit'){
  for(let round=0;round<ids.length;round++)for(const w of round%2?widths.toReversed():widths){
    const set=gates.get(w),{sequence,cpu,background}=set.ref;
    const forward=ids.slice(round).concat(ids.slice(0,round)),order=forward.concat(forward.toReversed());
    const header={round:round+1,w,sequence,order,variants:Object.fromEntries(variants.map(key=>[key,set[key].header]))};
    const file=join(dir,'joint-'+(round+1)+'-'+w+'.json');
    const unit=key=>[set[key]??set.ref,set[key]?'world':key];
    function check(row,i){
      assert.equal(row.key,order[i]);
      const [v,id]=unit(row.key);
      v.validate(row,id,i<ids.length?0:3,v.gate);
      if(id==='world')assert.equal(row.features.interval,64);
    }
    if(action==='record'){
      assert.ok(!existsSync(file));
      const compileMs={};
      for(const v of round%2?variants.toReversed():variants){
        const start=performance.now(),page=set[v].masked();
        compileMs[v]=performance.now()-start;
        assert.ok(page.length>0);
      }
      const data={header,host,compileMs,utc:new Date().toISOString(),loadavg:loadavg(),background:background(),cpu:cpu(),runs:[]};
      for(const [i,key] of order.entries()){
        if(Date.now()>Number(process.env.WL_EXPIRES_MS))throw Error('Timing deadline reached before recording block');
        const [{pages,visit,measure},id]=unit(key);
        await visit(w,pages,id,async(p,setup)=>{
          const sample=await p.ev('('+measure+')('+JSON.stringify(sequence)+','+(i>=ids.length)+')',120000);
          const row={id,key,...setup,...sample};
          check(row,i);data.runs.push(row);
        });
        console.log(round+1,w,key,i+1);
      }
      Object.assign(data,{end:new Date().toISOString(),cpuEnd:cpu(),backgroundEnd:background()});
      writeFileSync(file,JSON.stringify(data)+'\n',{flag:'wx'});
    }
    const data=JSON.parse(readFileSync(file));
    assert.deepEqual(data.header,header);assert.equal(data.runs.length,order.length);
    assert.ok(Date.parse(data.end)>Date.parse(data.utc));
    if(blocks.length){
      assert.deepEqual(data.host,blocks[0].host);
      assert.ok(Date.parse(data.utc)>=Date.parse(blocks.at(-1).end));
    }
    data.runs.forEach(check);blocks.push(data);
  }
  const {summary}=await load(dir,'ref','relief-schedule/summary');
  for(const v of variants){
    const rows=blocks.map(block=>({...block,compileAndEmitMs:block.compileMs[v],runs:block.runs.filter(row=>row.id!=='world'||row.key===v)}));
    assert.ok(rows.every(row=>row.compileAndEmitMs>0));
    const result=summary(new Map(widths.map(w=>[w,gates.get(w)[v]])),rows);
    console.log(v,JSON.stringify(result));
  }
}
