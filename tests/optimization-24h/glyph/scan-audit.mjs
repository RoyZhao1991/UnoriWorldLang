import assert from 'node:assert/strict';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {read} from './pack.mjs';
const logs=resolve(process.env.WL_GLYPH_LOGS??fileURLToPath(new URL('../../../evidence/optimization-24h/glyph/face/',import.meta.url)));
const standalone=process.argv.includes('--standalone');
const original=read(join(logs,'scene.json.gz'));
const candidate=process.env.WL_GLYPH_CANDIDATE;
const folder=candidate?join(logs,candidate):logs;
const single=standalone||candidate;
const report=read(join(folder,single?'scene.json.gz':'scan.json.gz'));
const summary=[];
const traces=single?(process.argv.includes('--trace')?['scene','trace']:['scene']):['trace','trace-line','trace-fuse','trace-scan','scan'];
for(const file of traces){
  const check=read(join(folder,file+'.json.gz'));
  assert.equal(check.source,original.source);
  assert.equal(check.wasm,original.wasm);
  assert.deepEqual(check.fonts,original.fonts);
  assert.equal(check.runs.length,6);
  assert.deepEqual(check.differences??[],[]);
  for(const a of check.runs){
    const align=original.runs.find(r=>r.width===a.width&&r.mode===(standalone?'base':a.mode));
    assert.equal(a.rows.length,21);
    assert.equal(a.types.length,12);
    for(const item of a.types){
      const font=a.rows[item.i].row.chapter==='first'?'UnoriSans02-B':'UnoriSans02-C';
      assert.ok(item.fonts.length>0&&item.fonts.every(f=>f.isCustomFont&&f.glyphCount>0&&f.postScriptName===font));
    }
    assert.equal(a.rows.filter(s=>s.row.result).length,8);
    assert.deepEqual(a.types,align.types);
    assert.deepEqual(a.rows.map(s=>s.row),align.rows.map(s=>s.row));
    if(file.startsWith('trace')){
      for(const i of [8,11]){
        const sample=a.rows[i];
        if(['native','final'].includes(candidate)&&a.mode!=='base'){
          const passes=sample.trace.filter(([n])=>n==='module').map(([,t,axis,enabled,bytes])=>[axis,enabled,bytes]);
          assert.deepEqual(passes,[[0,true,6291456],[1,true,6291456]]);
        }
        const events=Object.fromEntries(sample.trace.map(([k,t,x])=>[k+(k==='axis'?x:''),t]));
        const ms=(a,b)=>+(events[a]-events[b]).toFixed(2);
        const bands=ms('contour','raster'),contour=ms('profiled','contour'),pair=ms('paired','pair');
        assert.ok(bands>0&&contour>0&&pair>0);
        summary.push({file,width:a.width,mode:a.mode,i,bands,contour,pair,ms:+sample.ms.toFixed(2)});
      }
    }
  }
}
console.table(summary);
const median=a=>{
  const sorted=a.slice().sort((x,y)=>x-y);
  return +((sorted[a.length>>1]+sorted[(a.length-1)>>1])/2).toFixed(2);
};
const q=(a,p)=>+a.slice().sort((x,y)=>x-y)[Math.ceil(p*a.length)-1].toFixed(2);
const rows=[];
const names=single?(process.argv.includes('--idle')?['idle','repeat']:['repeat']):['time','direct','idle','repeat'];
for(const filename of names){
  const clock=read(join(folder,filename+'.json.gz'));
  const {idle,runs,meta,rounds}=clock;
  assert.equal(idle,['time','idle'].includes(filename)?220:0);
  const balanced=['idle','repeat'].includes(filename);
  if(balanced)assert.ok(clock.balanced);
  assert.equal(runs.length,rounds*6);
  assert.equal(meta.source,original.source);
  assert.equal(meta.wasm,original.wasm);
  assert.deepEqual(meta.fonts,original.fonts);
  for(const r of runs){
    if(balanced){
      const seq=runs.filter(s=>s.width===r.width&&s.round===r.round).map(s=>s.mode);
      assert.equal(seq.indexOf('base')<seq.indexOf('next'),r.round%2===Number(r.width===3840));
    }
    const ref=report.runs.find(a=>a.width===r.width&&a.mode===r.mode);
    assert.equal(ref.html,meta.files[r.mode==='base'?'base':'next']);
    assert.equal(r.times.length,21);
    assert.deepEqual(r.state,runs.find(a=>a.width===r.width).state);
    assert.equal(r.info.width,r.width);
    assert.equal(r.info.height,r.width*9/16);
    assert.equal(r.info.adapter.fallback,false);
    for(const [i,item] of r.state.entries()){
      const a=ref.rows[i].row;
      for(const k of ['action','chapter','text','state','progress','transitions','clusters','box'])assert.deepEqual(item[k],a[k],k);
      if(a.result)assert.deepEqual(item.draw,a.result.draw);
      assert.ok(r.times[i].submit>0&&r.times[i].done>=r.times[i].submit);
    }
  }
  for(const width of [1920,3840])for(const mode of ['base','next','blocked']){
    const batch=runs.filter(r=>r.mode===mode&&r.width===width);
    assert.equal(batch.length,rounds);
    const step=i=>median(batch.map(r=>r.times[i].submit));
    const all=batch.flatMap(r=>r.times.slice(1).filter((_,k)=>k!==6));
    const back=batch.flatMap(r=>r.times.filter((_,k)=>[2,3,4,5,6,15,16,17,18,19,20].includes(k)).map(t=>t.submit));
    rows.push({filename,idle,width,mode,rounds,prepared:batch.filter(r=>r.times[1].prepared).length,
      first:step(1),back:median(back),restore:step(14),new1:step(8),new2:step(11),other1:step(9),other2:step(12),
      p95:q(all.map(a=>a.submit),.95),p99:q(all.map(a=>a.submit),.99),done95:q(all.map(a=>a.done),.95),
      done99:q(all.map(a=>a.done),.99),cold:median(batch.map(r=>r.info.navigationMs)),
      backing:median(batch.map(r=>r.heap.backingStorageSize/1048576))});
  }
}
console.table(rows);
