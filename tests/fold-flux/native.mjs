// Native-resolution stress probe. Keep it separate from the long 320x180
// distribution. A handful of full-resolution frames cannot estimate P99.
import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {openPages,digest} from '../scatter-beam.mjs';
import {frame} from '../grazing-replay.mjs';
import {ROOT} from '../util.mjs';
import {replayFoldArchive} from '../guided-history.mjs';
import {build} from './build.mjs';

async function timings(w){
  const r=wl.renderer,q=r.device.queue,c=wl.world.cinema;
  const canvas=document.querySelector('canvas');
  if(canvas.width!==w||canvas.height!==w*9/16)throw Error('native dimensions');
  await q.onSubmittedWorkDone();
  const rows=[],start=c.stats.frames;
  for(const count of [1,1,1,2]){
    const a=performance.now();
    for(let j=0;j<count;j++){
      if(wl.step(1)||!wl.frame(0)||c.stats.rayTriangles!==40)throw Error('native draw');
    }
    const b=performance.now();
    await q.onSubmittedWorkDone();
    rows.push({n:count,submit:b-a,ms:performance.now()-a,state:wl.hash()});
  }
  if(c.stats.frames-start!==5||wl.renderScale!==1||wl.trap||wl.lost||r.errors.length)
    throw Error('incomplete sequence');
  return {rows,host:wl.world.metrics().geometryHostBytes,first:wl.firstFrameMs,ua:navigator.userAgent};
}
const [mode='--audit',dir=join(ROOT,'evidence/fold-flux'),...widths]=process.argv.slice(2);
replayFoldArchive(import.meta.url,mode,dir);
assert.ok(mode==='--run'||mode==='--audit');
const pages={},info={},compileMs={};
for(const id of ['median','guided']){
  const p=build('triptych',9,id);
  pages[id]=p.page;info[id]=p.info;compileMs[id]=p.compileMs;
}
assert.equal(info.median.source,info.guided.source);
for(const w of widths.length?widths.map(Number):[1920,3840]){
  assert.ok([1920,3840].includes(w));
  const file=join(dir,'native-'+w+'.json');
  const header={w,info,probe:digest(frame.toString()+timings.toString())};
  const schedule=['median','guided','guided','median'];
  if(mode==='--run'){
    assert.ok(!existsSync(file));
    const data={header,compileMs,runs:[],utc:new Date().toISOString()};
    try{
      for(const order of [schedule.slice(0,2),schedule.slice(2)])await openPages(w,pages,async open=>{
        for(const id of order)await open(id,async p=>{
          const measures=await p.ev('('+timings+')('+w+')',120000);
          const capture=await p.ev('('+frame+')(0,'+w+')',90000);
          data.runs.push({id,...measures,capture});
        });
      });
    }finally{writeFileSync(file,JSON.stringify(data)+'\n',{flag:'wx'});}
  }
  const data=JSON.parse(readFileSync(file));
  assert.deepEqual(data.header,header);
  assert.deepEqual(data.runs.map(x=>x.id),schedule);
  const [base]=data.runs;
  assert.ok(!base.capture.adapter.fallback&&base.capture.faces===40&&base.capture.ticks===5);
  for(const k of ['hdr','rgba'])assert.match(base.capture[k],/^[0-9a-f]{64}$/);
  for(const r of data.runs){
    for(const k of ['ua','capture','host'])assert.deepEqual(r[k],base[k]);
    assert.deepEqual(r.rows.map(x=>x.n),[1,1,1,2]);
    assert.deepEqual(r.rows.map(x=>x.state),base.rows.map(x=>x.state));
    assert.equal(r.rows.at(-1).state,r.capture.state);
    assert.ok(r.first>0&&r.rows.every(x=>x.ms>=x.submit&&x.submit>=0&&x.ms>0));
  }
  function result(id){
    const rows=data.runs.filter(r=>r.id===id);
    const latency=rows.flatMap(r=>r.rows.slice(1,3).map(x=>x.ms));
    const pair=rows.map(r=>r.rows.at(-1).ms);
    return {latency,first:rows.map(r=>r.first),fps:4000/(pair[0]+pair[1])};
  }
  const median=result('median'),guided=result('guided');
  console.log(JSON.stringify({w,median,guided,ratio:guided.fps/median.fps,
    host:base.host,gpu:base.capture.bytes,wasm:base.capture.wasm}));
}
