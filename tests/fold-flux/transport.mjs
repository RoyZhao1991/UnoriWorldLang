// Recompute the interval reference without consulting the renderer. Use
// one immutable set of positions for both budgets and all three solvers.
import assert from 'node:assert/strict';
import {mkdirSync,existsSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from '../util.mjs';
import {replayFoldArchive} from '../guided-history.mjs';
import {frame} from '../grazing-replay.mjs';
import {openPages,digest} from '../scatter-beam.mjs';
import {samples,reference} from '../fold-flux-reference.mjs';
import {build} from './build.mjs';

const [mode='--audit',dir=join(ROOT,'evidence/fold-flux'),...rest]=process.argv.slice(2);
replayFoldArchive(import.meta.url,mode,dir);
assert.ok(['--run','--audit'].includes(mode)&&!rest.length,'transport.mjs --run DIR | --audit [DIR]');
const file=join(dir,'transport.json'),budgets=[9,16],versions=['ring','guided','general'];
const points=samples();
assert.equal(points.length,33);
points.push({w:320,x:289,y:22,t:0,seconds:0,holdout:false});
assert.equal(new Set(points.map(p=>[p.w,p.t,p.x,p.y].join('/'))).size,34);
const refs=points.map(p=>{
  const r=reference(p.x,p.y,p.w,p.seconds);
  assert.ok(r.complete&&r.degree===1&&!r.unresolved.length&&r.roots.length===3);
  assert.ok(r.rgb.every(v=>v>0&&Number.isFinite(v)));
  return {...p,rgb:r.rgb,roots:r.roots.length,separation:r.separation};
});
const widths=[...new Set(points.map(p=>p.w))].sort((a,b)=>a-b);
assert.deepEqual(widths,[320,640,1280,1920]);
const schedule=widths.flatMap(w=>{
  const times=[...new Set(points.filter(p=>p.w===w).map(p=>p.t))].sort((a,b)=>a-b);
  return times.map(t=>({w,t,ids:points.flatMap((p,i)=>p.w===w&&p.t===t?[i]:[])}));
});
const info={},pages={};
for(const n of budgets)for(const v of versions){
  const id=n+'-'+v,b=build('triptych',n,v);
  info[id]=b.info;pages[id]=b.page;
  assert.equal(b.info.source,info[n+'-ring'].source);
}

// Count exactly the historical blue-zero crop, plus full RGB black.
// Hash the raw state as well as retaining actual simulated seconds.
async function inspect(w,points){
  const h=w*9/16,{hdr,rgba}=capture;
  if(hdr.byteLength!==w*h*8||rgba.byteLength!==w*h*4)throw Error('invalid frame dimensions');
  const a=new Float16Array(hdr.buffer,hdr.byteOffset,hdr.byteLength/2);
  const rgb=points.map(({x,y})=>{
    const i=4*(y*w+x);
    return [a[i],a[i+1],a[i+2]];
  });
  let black=0,blueZero=0,peak=0,area=0;
  for(let y=0;y<h;y++){
    const py=(h/2-y-.5)*2*13.996*Math.tan(.05)/h;
    if(py<.4||py>.66)continue;
    area+=w;
    for(let i=y*w*4;i<(y+1)*w*4;i+=4){
      if(!Number.isFinite(a[i]+a[i+1]+a[i+2]))throw Error('non-finite radiance');
      if(a[i+2]===0){
        blueZero++;
        if(a[i]===0&&a[i+1]===0)black++;
      }
      peak=Math.max(peak,a[i+2]);
    }
  }
  const [from,to]=wl.prog.meta.stateRange;
  const raw=await sha(new Uint8Array(wl.prog.mem.buffer,from,to-from));
  return {raw,seconds:wl.state('main.seconds'),rgb,black,blueZero,area,peak};
}

const header={refs,schedule,info,probe:digest(frame.toString()+inspect.toString())};
const sum=v=>v[0]+v[1]+v[2];
function errors(rgb,ids){
  return ids.map((id,i)=>{
    const ref=refs[id].rgb,observed=rgb[i];
    // The total is the sum of the three linear RGB channels before grade.
    const total=sum(observed)/sum(ref)-1;
    return {id,total,channels:ref.map((v,j)=>observed[j]/v-1)};
  });
}
if(mode==='--run'){
  mkdirSync(dir,{recursive:true});
  assert.ok(!existsSync(file),'Use a fresh directory for a new capture');
  const rows=Object.fromEntries(Object.keys(pages).map(id=>[id,[]]));
  try{
    for(const w of widths)await openPages(w,pages,async open=>{
      for(const id in pages)await open(id,async p=>{
        let last=0;
        for(const job of schedule.filter(s=>s.w===w)){
          const {t,ids}=job;
          if(t>last)await p.ev('wl.step('+(t-last)+')');
          last=t;
          const f=await p.ev('('+frame+')(0,'+w+')',120000);
          const coords=ids.map(i=>({x:refs[i].x,y:refs[i].y}));
          const r=await p.ev('('+inspect+')('+w+','+JSON.stringify(coords)+')',60000);
          rows[id].push({w,...f,...r,errors:errors(r.rgb,ids)});
        }
      });
    });
  }finally{
    // Preserve even an interrupted session. An incomplete record fails audit.
    writeFileSync(file,JSON.stringify({header,rows})+'\n',{flag:'wx'});
  }
}
const data=JSON.parse(readFileSync(file,'utf8'));
assert.deepEqual(data.header,header);
assert.deepEqual(Object.keys(data.rows),Object.keys(info));
const base=data.rows['9-guided'];
const failures=[];
function area(w){
  const h=w*9/16;
  let count=0;
  for(let y=0;y<h;y++){
    const py=(h/2-y-.5)*2*13.996*Math.tan(.05)/h;
    if(py>=.4&&py<=.66)count+=w;
  }
  return count;
}
function describe(values){
  const a=values.map(Math.abs);
  return {max:Math.max(...a),mean:a.reduce((s,v)=>s+v,0)/a.length,within1:a.filter(x=>x<=.01).length};
}
for(const n of budgets)for(const v of versions){
  const id=n+'-'+v,rows=data.rows[id],guided=data.rows[n+'-guided'];
  assert.equal(rows.length,schedule.length,id+' incomplete');
  let black=0,blueZero=0,crop=0,differentHDR=0,differentDisplay=0;
  const points=[];
  for(const [i,f] of rows.entries()){
    const {w,t,ids}=schedule[i],label=id+' '+w+' tick '+t;
    assert.deepEqual([f.w,f.ticks,f.faces],[w,t,40],label);
    assert.ok(f.adapter.fallback===false&&f.bytes>0&&f.wasm>0,label);
    assert.deepEqual(f.adapter,base[0].adapter,label);
    for(const k of ['raw','hdr','rgba'])assert.match(f[k],/^[0-9a-f]{64}$/);
    assert.match(f.state,/^[0-9a-f]{1,8}$/);
    for(const k of ['state','raw','seconds'])assert.equal(f[k],base[i][k],label+' '+k);
    for(const j of ids)assert.equal(f.seconds,refs[j].seconds,label);
    assert.equal(f.area,area(w),label);
    assert.ok(Number.isInteger(f.black)&&Number.isInteger(f.blueZero)&&f.black>=0&&
      f.black<=f.blueZero&&f.blueZero<=f.area&&f.peak>0&&Number.isFinite(f.peak),label);
    assert.ok(f.rgb.length===ids.length&&f.rgb.every(c=>c.length===3&&c.every(x=>Number.isFinite(x)&&x>=0)),label);
    assert.deepEqual(f.errors,errors(f.rgb,ids),label);
    if(v==='general')for(const k of ['hdr','rgba','rgb','black','blueZero','peak'])
      assert.deepEqual(f[k],guided[i][k],label+' '+k);
    if(f.hdr!==guided[i].hdr)differentHDR++;
    if(f.rgba!==guided[i].rgba)differentDisplay++;
    black+=f.black;blueZero+=f.blueZero;crop+=f.area;
    points.push(...f.errors);
    if(v!=='ring'){
      if(f.blueZero)failures.push({label,blueZero:f.blueZero});
      for(const e of f.errors)if(Math.abs(e.total)>.01){
        const {x,y}=refs[e.id];
        failures.push({label,x,y,total:e.total,channels:e.channels});
      }
    }
  }
  assert.equal(points.length,34);
  const total=describe(points.map(e=>e.total)),channels=[0,1,2].map(j=>describe(points.map(e=>e.channels[j])));
  console.log(JSON.stringify({id,frames:rows.length,points:points.length,total,channels,
    black,blueZero,crop,differentHDR,differentDisplay}));
}
assert.deepEqual(failures,[],'Transport errors: '+JSON.stringify(failures));
