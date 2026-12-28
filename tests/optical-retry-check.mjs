// The holdout scans all HDR words and records a small, equally spaced
// subsample of recovered pixels for an independent exit-plane solve.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {trial,evidence} from './optical-retry.mjs';
import {buildOpticalProgram} from './optical-programs.mjs';
import {frame,diff,stats} from './grazing-replay.mjs';
import {openPages,digest} from './scatter-beam.mjs';
import {witnesses} from './triptych-reference.mjs';

const [mode='--audit',dir=evidence]=process.argv.slice(2);
assert.ok(['--run','--audit'].includes(mode));
const jobs=[[320,[0,1,7,20,37,56,73,87]],[640,[0,17,63]],[1920,[0,20]]];
function bounds(w){
  const a=new Float16Array(capture.hdr.buffer,capture.hdr.byteOffset,capture.hdr.length/2);
  const h=w*9/16,scale=2*13.996*Math.tan(.05)/h;
  let count=0,black=0,peak=0,min=Infinity;
  for(let y=0;y<h;y++){
    const py=(h/2-y-.5)*scale;
    if(py<.4||py>.66)continue;
    for(let x=0;x<w;x++){
      const i=4*(y*w+x);
      if(!Number.isFinite(a[i]+a[i+1]+a[i+2]))throw Error('nonfinite');
      if(a[i]+a[i+1]+a[i+2]===0)black++;
      min=Math.min(min,a[i+2]);peak=Math.max(peak,a[i+2]);count++;
    }
  }
  const name=Object.keys(wl.prog.meta.state).find(k=>k.endsWith('.seconds')||k==='seconds');
  return {count,black,min,peak,seconds:wl.state(name)};
}
function rgb(pixels){
  const a=new Float16Array(capture.hdr.buffer,capture.hdr.byteOffset,capture.hdr.length/2);
  return pixels.map(i=>[a[i*4],a[i*4+1],a[i*4+2]]);
}
await trial(async(solve,patch)=>{
  const file=join(dir,'fold-retry.json');
  const builds={original:buildOpticalProgram('triptych','current'),
    retry:solve('triptych','current'),inline:solve('triptych','inline'),general:solve('triptych','general')};
  const info=Object.fromEntries(Object.entries(builds).map(([k,v])=>[k,v.info]));
  const pages=Object.fromEntries(Object.entries(builds).map(([k,v])=>[k,v.page]));
  const header={patch,jobs,info,probe:digest(bounds.toString()+rgb.toString()+frame.toString())};
  if(mode==='--run'){
    const frames=[];
    for(const [w,times] of jobs){
      await openPages(w,pages,async open=>{
        const rows=times.map(t=>({w,t}));
        async function take(p,id,row,prev){
          if(row.t>prev)await p.ev('wl.step('+(row.t-prev)+')');
          row[id]=await p.ev('('+frame+')(0,'+w+')',90000);
        }
        await open('original',a=>open('retry',async b=>{
          let last=0;
          for(const row of rows){
            await take(a,'original',row,last);
            await take(b,'retry',row,last);
            last=row.t;
            row.baseline=await a.ev('('+bounds+')('+w+')');
            row.candidate=await b.ev('('+bounds+')('+w+')');
            const delta=await diff([a,b],'hdr');
            row.change=stats(delta,'hdr',w);
            row.overwrites=delta.filter(([,x])=>x!==0).length;
            const indices=delta.filter(([i,old])=>{
              const py=(w*9/32-Math.floor(i/(4*w))-.5)*2*13.996*Math.tan(.05)/(w*9/16);
              return !old&&i%4===2&&py>=.4&&py<=.66;
            }).map(([i])=>i>>2);
            assert.equal(indices.length,row.baseline.black-row.candidate.black);
            assert.ok(indices.length>=32);
            const ids=Array.from({length:32},(_,i)=>indices[Math.floor((i+.5)*indices.length/32)]);
            const before=await a.ev('('+rgb+')('+JSON.stringify(ids)+')');
            const values=await b.ev('('+rgb+')('+JSON.stringify(ids)+')');
            row.examples=values.map((v,i)=>[ids[i]%w,Math.floor(ids[i]/w),v,before[i]]);
          }
        }));
        for(const id of ['inline','general'])await open(id,async p=>{
          let last=0;
          for(const row of rows){await take(p,id,row,last);last=row.t;}
        });
        frames.push(...rows);
      });
    }
    writeFileSync(file,JSON.stringify({header,frames})+'\n',{flag:'wx'});
  }
  const result=JSON.parse(readFileSync(file));
  assert.deepEqual(result.header,header);
  const {frames}=result;
  assert.deepEqual(frames.map(f=>[f.w,f.t]),jobs.flatMap(([w,ts])=>ts.map(t=>[w,t])));
  let tested=0,missing=0;
  const errors=[],multiple=[];
  for(const f of frames){
    const {w,t,baseline:a,candidate:b,original,retry}=f;
    assert.deepEqual(f.inline,retry);
    assert.deepEqual(f.general,retry);
    for(const k of ['state','ticks','adapter','faces','bytes','wasm'])assert.deepEqual(retry[k],original[k]);
    assert.equal(retry.ticks,t);
    assert.equal(retry.faces,40);
    assert.ok(!retry.adapter.fallback);
    assert.equal(a.count,b.count);
    assert.equal(a.seconds,b.seconds);
    assert.ok(Math.abs(b.seconds-t/60)<1e-5);
    assert.equal(f.overwrites,0);
    assert.ok(b.black<a.black&&f.change.changed>0);
    assert.ok(a.count>0&&a.black<=a.count&&b.black>=0&&b.black<=a.count);
    for(const shot of [original,retry])for(const k of ['hdr','rgba'])
      assert.match(shot[k],/^[a-f0-9]{64}$/);
    assert.notEqual(original.hdr,retry.hdr);
    assert.equal(new Set(f.examples.map(([x,y])=>y*w+x)).size,32);
    for(const [x,y,observed,old] of f.examples){
      assert.deepEqual(old,[0,0,0]);
      assert.ok(observed.length===3&&observed.every(v=>Number.isFinite(v)&&v>0));
      const py=(w*9/32-y-.5)*2*13.996*Math.tan(.05)/(w*9/16);
      assert.ok(Number.isInteger(x)&&x>=0&&x<w&&Number.isInteger(y)&&py>=.4&&py<=.66);
      const paths=witnesses(x,y,w,b.seconds);
      tested++;
      if(!paths.length){missing++;continue;}
      if(paths.length>1){
        const blue=paths.reduce((sum,p)=>sum+p.rgb[2],0);
        multiple.push({w,t,x,y,paths:paths.length,observed:observed[2],blue,shortfall:1-observed[2]/blue});
      }
      const relative=Math.min(...paths.map(p=>Math.max(...p.rgb.map((r,i)=>Math.abs(observed[i]-r)/r))));
      errors.push({w,t,x,y,relative});
    }
  }
  errors.sort((a,b)=>a.relative-b.relative);
  assert.equal(frames[0].baseline.count,10880);
  assert.equal(frames[0].candidate.black,0);
  const report={frames:frames.map(f=>[f.w,f.t,f.baseline.black,f.candidate.black,f.overwrites]),
    tested,missing,multiple,median:errors[Math.floor(errors.length*.5)].relative,p95:errors[Math.floor(errors.length*.95)].relative,
    worst:errors.at(-1)};
  console.log(JSON.stringify(report));
  assert.equal(tested,416);
  assert.equal(missing,0);
  assert.ok(report.worst.relative<.002);
  assert.ok(multiple.some(p=>p.paths>=3&&p.shortfall>.50));
  for(const a of frames.filter(f=>f.t===0&&f.w===1920)){
    const saved=JSON.parse(readFileSync(join(evidence,'retry-triptych.json')));
    assert.deepEqual(a.original,saved.shots[0].original);
    assert.deepEqual(a.retry,saved.shots[0].retry);
  }
});
