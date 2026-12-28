// Replay unmodified author programs. The three artifacts share no frame
// buffers or runtime state. Include pause, resume and changes while paused.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync,writeFileSync} from 'node:fs';
import {buildOpticalProgram} from './optical-programs.mjs';
import {press} from './resident-rays.mjs';
import {frame} from './grazing-replay.mjs';
import {openPages} from './scatter-beam.mjs';
import {ROOT} from './util.mjs';

const [mode='--audit',dir=join(ROOT,'evidence/differentials'),...which]=process.argv.slice(2);
assert.ok(['--run','--audit'].includes(mode));
const versions=['inline','general','current'];
const pause=[0,7,13,17,'Space',-5];
const steps={
  triptych:[...pause,'KeyR','Space',8,14,'KeyR',19],
  nacre:[...pause,'KeyC','KeyC','KeyW','KeyW','Space',9],
  disk:[0,'KeyD','KeyF','KeyV','KeyS','Digit1','Digit2','Digit3','Digit0','KeyP','KeyH','KeyS']
};
function range(){
  const a=new Float16Array(capture.hdr.buffer,capture.hdr.byteOffset,capture.hdr.length/2);
  let lit=0,peak=0;
  for(let i=0;i<a.length;i+=4){
    const m=Math.max(a[i],a[i+1],a[i+2]);
    if(!Number.isFinite(a[i]+a[i+1]+a[i+2]))throw Error('invalid radiance');
    if(m>0)lit++;peak=Math.max(peak,m);
  }
  return {lit,peak};
}
for(const work of which.length?which:Object.keys(steps)){
  const width=work==='disk'?320:1920;
  const info={},pages={},file=join(dir,'replay-'+work+'.json');
  for(const id of versions){
    const b=buildOpticalProgram(work,id);
    info[id]=b.info;pages[id]=b.page;
  }
  assert.deepEqual(info.general.deps,info.current.deps);
  const header={work,width,steps:steps[work],info};
  if(mode==='--run'){
    const rows={};
    await openPages(width,pages,async open=>{
      for(const id of versions)await open(id,async p=>{
        const frames=rows[id]=[];
        for(const s of steps[work]){
          if(typeof s==='string')await press(p,s);
          if(s<0)await p.ev('wl.step('+(-s)+')');
          const n=typeof s==='number'&&s>0?s:0;
          const capture=await p.ev('('+frame+')('+n+','+width+')',90000);
          frames.push({...capture,...await p.ev('('+range+')()')});
        }
      });
    });
    writeFileSync(file,JSON.stringify({header,rows})+'\n',{flag:'wx'});
  }
  const data=JSON.parse(readFileSync(file));
  assert.deepEqual(data.header,header);
  assert.deepEqual(Object.keys(data.rows),versions);
  const r=data.rows.current;
  for(const id of versions)assert.deepEqual(data.rows[id],r,work+' '+id);
  assert.equal(r.length,steps[work].length);
  let ticks=0;
  for(const [i,s] of steps[work].entries()){
    ticks+=typeof s==='string'?1:Math.abs(s);
    const f=r[i];
    assert.equal(f.ticks,ticks);
    assert.ok(!f.adapter.fallback&&f.lit>0&&f.peak>0&&f.bytes>0&&f.wasm>0);
    const stop=work==='disk'&&['Digit1','Digit2','Digit3'].includes(s);
    assert.equal(f.faces,work==='triptych'?40:stop?18:16);
    for(const k of ['hdr','rgba'])assert.match(f[k],/^[0-9a-f]{64}$/);
  }
  for(const k of ['hdr','rgba']){
    const values=r.map(f=>f[k]);
    assert.equal(new Set(values.slice(0,4)).size,4);
    if(work==='disk'){
      assert.equal(values[0],values.at(-1));
      assert.equal(values[4],values[8]);
    }else{
      for(const i of [4,5])assert.equal(values[i],values[3]);
      if(work==='triptych'){
        assert.equal(values[6],values[3]);
        assert.notEqual(values[7],values[3]);
      }else{
        for(const i of [7,9])assert.equal(values[i],values[3]);
        for(const i of [6,8])assert.notEqual(values[i],values[3]);
      }
      assert.notEqual(values[3],values.at(-1));
    }
  }
  console.log(JSON.stringify({work,width,ticks,states:r.length,variants:versions.length,
    distinct:new Set(r.map(f=>f.hdr)).size,peak:Math.max(...r.map(f=>f.peak))}));
}
