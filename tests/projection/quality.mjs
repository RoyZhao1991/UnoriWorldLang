// Compare the complete scene to external interval witnesses and full seam
// bands. The reference never reads the shader or a GPU error mask.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {ROOT} from '../util.mjs';
import {digest,openPages} from '../scatter-beam.mjs';
import {frame} from '../grazing-replay.mjs';
import {frames} from '../continuation/bands.mjs';
import {reference,compare} from '../continuation/reference.mjs';
import {editions} from './editions.mjs';

const [dir,cache]=process.argv.slice(2);
const read=name=>JSON.parse(readFileSync(join(ROOT,'evidence',name+'.json')));
const points=[...read('continuation/forward').rows,...read('projection/certificate').points.map(r=>({...r,kind:'hidden'}))];
const bands=frames.filter(r=>r.w===960);
const prior=read('continuation/quality');
const branch=process.env.WL_BRANCHES==='1';
const {info,pages}=branch?await (await import('../branches/build.mjs')).pair():await editions();
const optics=branch?await import('../branches/range.mjs'):null;
const table=optics?.samples();
const buffers=new Map();
for(const [i,{w,seconds,t,range}] of bands.entries()){
  const file=cache&&join(cache,t+'.f32');
  const rgb=file&&existsSync(file)?new Float32Array(Uint8Array.from(readFileSync(file)).buffer):reference(w,seconds,range).rgb;
  assert.equal(digest(rgb),prior.refs[i].digest);
  buffers.set(t,rgb);
}
async function inspect(w,pts,range){
  const {hdr}=capture;
  const a=new Float16Array(hdr.buffer,hdr.byteOffset,hdr.byteLength/2);
  let zeros=0,peak=0,idx=0;
  for(let i=0;i<a.length;i+=4){
    const m=Math.max(a[i],a[i+1],a[i+2]);
    if(!Number.isFinite(m)||Math.min(a[i],a[i+1],a[i+2])<0)throw Error('bad HDR');
    if(!m)zeros++;
    if(m>peak){peak=m;idx=i/4;}
  }
  const rgb=pts.map(([x,y])=>{
    const i=4*(y*w+x);return [a[i],a[i+1],a[i+2]];
  });
  const bytes=new Uint8Array(range.length*w*8);
  for(const [i,y] of range.entries())bytes.set(hdr.subarray(y*w*8,(y+1)*w*8),i*w*8);
  let s='';
  for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return {peak,xy:[idx%w,Math.floor(idx/w)],zeros,rgb,band:await sha(bytes),data:btoa(s)};
}
const rows=[];
for(const w of [1920,3840,960,1280,640,320]){
  const ticks=[...new Set([...points,...bands,{w:3840,t:0},{w:3840,t:13}].filter(r=>r.w===w).map(r=>r.t))].sort((a,b)=>a-b);
  await openPages(w,pages,async open=>{
    for(const k of Object.keys(pages))await open(k,async p=>{
      let last=0;
      for(const t of ticks){
        if(t>last)assert.ok(!await p.ev('wl.step('+(t-last)+')'));
        last=t;
        const f=await p.ev('('+frame+')(0,'+w+')',120000);
        assert.equal(f.ticks,t);
        assert.equal(f.faces,40);
        const pts=points.filter(r=>r.w===w&&r.t===t);
        const range=bands.find(r=>r.w===w&&r.t===t)?.range??[];
        const args=[w,pts.map(r=>[r.x,r.y]),range];
        const {data,rgb,...rest}=await p.ev('('+inspect+')(...'+JSON.stringify(args)+')',90000);
        const row={k,w,t,...f,...rest};
        if(table&&w===1920){
          const sites=table.get(t).map(({x,y})=>[x,y]);
          row.triples=await p.ev('('+optics.gather+')('+JSON.stringify(sites)+')',30000);
        }
        if(range.length){
          const bytes=Buffer.from(data,'base64');
          assert.equal(digest(bytes),rest.band);
          const {samples,...stats}=compare(buffers.get(t),bytes,w,range);
          row.errors=stats;
        }
        row.points=pts.map(({x,y,kind,rgb:expected},i)=>({x,y,kind,expected,rgb:rgb[i]}));
        if(k!=='trace')assert.equal(f.state,rows.find(r=>r.w===w&&r.t===t&&r.k==='trace').state);
        rows.push(row);
      }
      console.log(w,k,ticks.length,rows.filter(r=>r.w===w&&r.k===k).map(r=>r.zeros).join(','));
    });
  });
}
const comparison=table&&Object.keys(pages).map(k=>optics.analyze(table,rows,k));
writeFileSync(join(dir,'quality.json'),JSON.stringify({info,rows,comparison})+'\n');
