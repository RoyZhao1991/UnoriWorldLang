// Full-frame screening, independent of the historical blue interior crop.
// Keep linear zero runs and witnesses, no video. Only a fixed subset is
// read numerically in both editions for checking the recovered power.
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {digest,openPages} from '../scatter-beam.mjs';
import {frame} from '../grazing-replay.mjs';
import {stage,archive} from './stage.mjs';

const [mode='--audit',dir=archive]=process.argv.slice(2);
assert.ok(['--run','--audit','--build'].includes(mode));
const file=join(dir,'frames.json'),width=960,height=540;
const schedule=[0,15,30,60,90,120,180,240,300,360];
const ids=['original','trial','general','ribbon'];
const probes=[[480,149],[490,147],[128,139],[896,137],[10,140],[100,153],[464,170],[10,170],[860,401]];
function inspect(w,h,pts){
  const {hdr,rgba}=capture;
  const a=new Float16Array(hdr.buffer,hdr.byteOffset,hdr.byteLength/2);
  if(a.length!==w*h*4||rgba.byteLength!==w*h*4)throw Error('unexpected capture');
  let black=0,dim=0,low=Infinity,high=0;
  const spans=[];
  let start=-1;
  for(let i=0;i<w*h;i++){
    const k=i*4;
    const mx=Math.max(a[k],a[k+1],a[k+2]);
    if(!Number.isFinite(mx)||Math.min(a[k],a[k+1],a[k+2])<0)throw Error('invalid radiance');
    low=Math.min(low,mx);high=Math.max(high,mx);
    if(mx<.05)dim++;
    if(mx===0){
      black++;
      if(start<0)start=i;
    }else if(start>=0){spans.push(start,i);start=-1;}
  }
  if(start>=0)spans.push(start,w*h);
  const rgb=pts.map(([x,y])=>{
    const i=4*(y*w+x);
    return [a[i],a[i+1],a[i+2]];
  });
  return {spans,black,dim,low,high,rgb,seconds:wl.state('main.seconds')};
}
function png(w,h){
  const c=document.createElement('canvas');
  c.width=w;c.height=h;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(capture.rgba),w,h),0,0);
  return c.toDataURL().split(',')[1];
}
await stage(async(edition,patch)=>{
  const pages={},info={};
  if(mode!=='--audit')mkdirSync(dir,{recursive:true});
  for(const id of ids){
    const program=edition(id);
    info[id]=program.info;pages[id]=program.page;
    if(id!=='ribbon')assert.equal(info[id].source,info.original.source);
    if(mode==='--build'&&['ribbon','trial'].includes(id)){
      const b=edition(id,true);
      writeFileSync(join(dir,id+'.html'),b.page,{flag:'wx'});
    }
  }
  if(mode==='--build')return;
  const header={width,height,info,schedule,probes,patch,script:digest(frame.toString()+inspect.toString())};
  if(mode==='--run'){
    assert.ok(!existsSync(file),'use a fresh directory');
    const rows={};
    await openPages(width,pages,async open=>{
      for(const id of ids)await open(id,async p=>{
        const series=rows[id]=[];
        let last=0;
        for(const t of schedule){
          if(t!==last)assert.ok(!await p.ev('wl.step('+(t-last)+')'));
          last=t;
          const f=await p.ev('('+frame+')(0,'+width+')',90000);
          const r=await p.ev('('+inspect+')(...'+JSON.stringify([width,height,probes])+')',60000);
          series.push({...f,...r});
          if((!t||t===60)&&id!=='general'){
            const image=await p.ev('('+png+')('+width+','+height+')');
            writeFileSync(join(dir,id+'-'+t+'.png'),Buffer.from(image,'base64'),{flag:'wx'});
          }
        }
        console.log(id,series.map(r=>r.black).join(' '));
      });
    });
    writeFileSync(file,JSON.stringify({header,rows})+'\n',{flag:'wx'});
  }
  const data=JSON.parse(readFileSync(file));
  assert.deepEqual(data.header,header);
  assert.deepEqual(Object.keys(data.rows),ids);
  let tick=0,seconds=0;
  for(const [i,t] of schedule.entries()){
    for(;tick<t;tick++)seconds=Math.fround(seconds+Math.fround(1/60));
    for(const id of ids){
      const series=data.rows[id],r=series[i],old=data.rows.original[i];
      assert.equal(series.length,schedule.length);
      assert.ok(!r.adapter.fallback&&r.bytes>0&&r.wasm>0);
      assert.deepEqual(r.adapter,data.rows.original[0].adapter);
      assert.equal(r.ticks,t);assert.equal(r.seconds,seconds);assert.equal(r.state,old.state);
      assert.equal(r.faces,id==='ribbon'?16:40);
      for(const k of ['hdr','rgba'])assert.match(r[k],/^[a-f0-9]{64}$/);
      assert.ok(r.high>0&&r.low>=0&&r.dim>=r.black&&r.dim<=width*height);
      let end=-1,black=0;
      for(let j=0;j<r.spans.length;j+=2){
        const lo=r.spans[j],hi=r.spans[j+1];
        assert.ok(Number.isInteger(lo)&&Number.isInteger(hi)&&lo>end&&lo<hi&&hi<=width*height);
        black+=hi-lo;end=hi;
      }
      assert.equal(black,r.black);
      assert.equal(r.rgb.length,probes.length);
      assert.ok(r.rgb.every(c=>c.length===3&&c.every(x=>Number.isFinite(x)&&x>=0)));
      if(id==='general')for(const k of ['hdr','rgba','rgb','spans','low','high','dim'])
        assert.deepEqual(r[k],data.rows.trial[i][k],k+' at '+t);
      if(id==='ribbon')assert.ok(r.low>.05&&r.dim===0);
    }
  }
  for(const id of ids)console.log(JSON.stringify({id,black:data.rows[id].reduce((s,f)=>s+f.black,0),
    dim:data.rows[id].reduce((s,f)=>s+f.dim,0),minimum:Math.min(...data.rows[id].map(f=>f.low))}));
});
