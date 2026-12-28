// Recompute the receiver bands without sampling from a GPU error mask.
// Run both the historical sequence and a second width with disjoint times.
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {Worker} from 'node:worker_threads';
import {archive,editions} from './editions.mjs';
import {frames} from './bands.mjs';
import {compare} from './reference.mjs';
import {digest,openPages} from '../scatter-beam.mjs';
import {frame} from '../grazing-replay.mjs';

const [mode='--audit',dir=archive]=process.argv.slice(2);
assert.ok(['--run','--audit','--reference'].includes(mode));
const ids=['original','trial','guided','general','full'];
const file=join(dir,'quality.json');
const probes=[[896,137],[860,401],[480,149],[464,170]];

async function truth(){
  const results=[];
  await Promise.all([0,1].map(parity=>new Promise((resolve,reject)=>{
    const workerData=frames.flatMap((_,i)=>i%2===parity?[i]:[]);
    const worker=new Worker(new URL('./bands.mjs',import.meta.url),{workerData});
    worker.on('message',({i,rgb,stats})=>{results[i]={rgb,stats};});
    worker.once('error',reject);
    worker.once('exit',status=>status?reject(new Error('reference worker '+status)):resolve());
  })));
  assert.equal(results.length,frames.length);
  return results;
}

async function read(w,range,pts,transfer){
  const {hdr}=capture;
  const a=new Float16Array(hdr.buffer,hdr.byteOffset,hdr.byteLength/2);
  let black=0,peak=0;
  for(let i=0;i<a.length;i+=4){
    const m=Math.max(a[i],a[i+1],a[i+2]);
    if(!Number.isFinite(m)||Math.min(a[i],a[i+1],a[i+2])<0)throw Error('invalid HDR');
    if(m===0)black++;
    peak=Math.max(peak,m);
  }
  const values=pts.map(([x,y])=>{
    const i=4*(y*w+x);
    return [a[i],a[i+1],a[i+2]];
  });
  const out=new Uint8Array(range.length*w*8);
  for(const [j,y] of range.entries())out.set(hdr.subarray(y*w*8,(y+1)*w*8),j*w*8);
  let b='';
  if(transfer)for(let i=0;i<out.length;i+=8192)b+=String.fromCharCode(...out.subarray(i,i+8192));
  return {black,peak,values,seconds:wl.state('main.seconds'),band:await sha(out),data:btoa(b),
    pruned:wl.world.cinema.stats.rayPrunedNodes??0};
}
async function collect(pages){
  const rows=Object.fromEntries(ids.map(id=>[id,[]]));
  for(const w of new Set(frames.map(r=>r.w))){
    await openPages(w,pages,async open=>{
      for(const id of ids)await open(id,async p=>{
        let last=0;
        const transfer=['original','trial','guided'].includes(id);
        for(const {t,range} of frames.filter(r=>r.w===w)){
          if(t>last)assert.ok(!await p.ev('wl.step('+(t-last)+')'));
          last=t;
          const f=await p.ev('('+frame+')(0,'+w+')',120000);
          const args=[w,range,w===960?probes:[],transfer];
          const {data,...rest}=await p.ev('('+read+')(...'+JSON.stringify(args)+')',60000);
          const row={...f,...rest};
          if(transfer){
            row.buffer=Buffer.from(data,'base64');
            assert.equal(digest(row.buffer),row.band);
          }
          rows[id].push(row);
        }
        console.log(id,w,'captured');
      });
    });
  }
  return rows;
}
function totals(rows,width){
  const sum={};
  for(const [i,row] of rows.entries())if(frames[i].w===width){
    for(const key of ['black','n','zeros','lost','falseLit','bad','over','abs'])
      sum[key]=(sum[key]??0)+(key==='black'?row.black:row.errors[key]);
  }
  return sum;
}

await editions(ids,async ({info,pages})=>{
  const src=name=>digest(readFileSync(new URL(name,import.meta.url)));
  const header={info,frames,probes,reader:digest(frame.toString()+read.toString()),
    reference:['bands.mjs','reference.mjs','../fold-flux-reference.mjs','../triptych-reference.mjs'].map(src)};
  if(mode==='--run'){
    mkdirSync(dir,{recursive:true});
    assert.ok(!existsSync(file));
    const [refs,rows]=await Promise.all([truth(),collect(pages)]);
    for(const id of ids)for(const [i,row] of rows[id].entries())if(row.buffer){
      const {w,range}=frames[i];
      row.errors=compare(refs[i].rgb,row.buffer,w,range);
      delete row.buffer;
    }
    writeFileSync(file,JSON.stringify({header,refs:refs.map(x=>x.stats),rows})+'\n',{flag:'wx'});
  }
  const data=JSON.parse(readFileSync(file));
  assert.deepEqual(data.header,header);
  const {refs,rows}=data;
  if(mode==='--reference')assert.deepEqual(refs,(await truth()).map(x=>x.stats));
  assert.deepEqual(Object.keys(rows),ids);
  for(const id of ids){
    assert.equal(rows[id].length,frames.length);
    for(const [i,row] of rows[id].entries()){
      const {w,range,seconds,t}=frames[i],r=refs[i];
      assert.ok(!row.adapter.fallback&&row.bytes>0&&row.wasm>0&&row.peak>0);
      assert.equal(r.count,w*range.length);
      assert.deepEqual(row.adapter,rows.original[0].adapter);
      assert.deepEqual([row.ticks,row.seconds,row.faces,row.state],[t,seconds,40,rows.original[i].state]);
      for(const k of [row.hdr,row.rgba,row.band,r.digest])assert.match(k,/^[a-f0-9]{64}$/);
      if(id==='general'||id==='full'){
        for(const k of ['hdr','rgba','band','black','peak','values'])
          assert.deepEqual(row[k],rows.guided[i][k],id+' '+w+'/'+t+' '+k);
      }else{
        assert.equal(row.errors.n,r.count-r.unresolved);
        for(const k of ['zeros','lost','falseLit','bad','over','dup','rare','side']){
          const n=row.errors[k];
          assert.ok(Number.isInteger(n)&&n>=0&&n<=row.errors.n);
          assert.equal(row.errors.samples[k]?.length??0,Math.min(3,n));
        }
      }
      if(id==='guided')assert.ok(row.pruned>0);
      if(id==='full')assert.equal(row.pruned,0);
    }
  }
  for(const w of [960,640]){
    const seq=['original','trial','guided'].map(id=>totals(rows[id],w));
    console.log(JSON.stringify({w,original:seq[0],trial:seq[1],guided:seq[2]}));
    for(const k of ['zeros','lost','bad','abs'])assert.ok(seq[2][k]<seq[1][k]&&seq[1][k]<seq[0][k],k);
    assert.ok(seq[2].over<seq[0].over&&seq[2].falseLit<seq[0].falseLit);
  }
  assert.ok(Math.abs(rows.guided[0].values[0][2]-2.0769)<.021);
  assert.ok(Math.abs(rows.guided[3].values[1][1]-.580)<.006);
});
