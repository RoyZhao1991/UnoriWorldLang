// Offline audit only. The diagnostic evidence is never accepted as a
// substitute for the exact quality records used by run.mjs measure.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {keys,controls,makePages} from './build.mjs';

const dir=process.argv.slice(2).find(arg=>arg!=='--frames')??fileURLToPath(new URL('./evidence/',import.meta.url));
const pages=new Map();
const files=readdirSync(dir).filter(f=>/^(?:difference|primed|repeat-(?:world|babylon))-\d+\.json$/.test(f));
assert.ok(files.length,'missing frame reports');
for(const file of files.sort()){
  const d=JSON.parse(readFileSync(join(dir,file)));
  const w=d.width,h=w*9/16;
  assert.equal(d.version,'8.30.0');
  assert.deepEqual(d.keys,keys);
  assert.equal(d.frames.length,keys.length);
  const {world:a,babylon:b}=d;
  assert.deepEqual(a.device,b.device);
  assert.deepEqual([a.device.width,a.device.height,a.device.isFallbackAdapter,a.device.packed],[w,h,false,true]);
  const expected=d.mode==='repeat-world'?['world','world']:d.mode==='repeat-babylon'?['babylon','babylon']:['world','babylon'];
  assert.deepEqual(d.engines??['world','babylon'],expected);
  assert.deepEqual(d.prime??[],d.mode==='primed'?['KeyR','KeyR']:[]);
  for(const view of [a,b]){
    assert.equal(view.samples,4);
    assert.ok(view.bytes.complete);
    assert.equal(view.bytes.liveBytes,view.bytes.bufferBytes+view.bytes.textureBytes);
    assert.ok(view.bytes.tileOnlyBytes<=view.bytes.textureBytes);
  }
  if(!pages.has(w))pages.set(w,makePages(w,true).info);
  const current=pages.get(w);
  const changed=Object.keys(current).filter(k=>d.info[k]!==current[k]);
  if(changed.length)console.warn(file,'Historical record, changed build inputs',changed);
  const tick=controls();
  const rows=d.frames.map(({world:a,babylon:b,diff},i)=>{
    assert.deepEqual(a.state,tick(keys[i]));
    assert.deepEqual(a.state,b.state);
    for(const f of [a,b]){
      assert.ok(Number.isFinite(f.peak)&&f.peak>1);
      assert.equal(f.hdrFormat,'rg11b10ufloat');
      assert.equal(f.canvasFormat,d.world.device.format);
      assert.equal(f.coverage,w*h);
    }
    for(const k of ['hdr','rgba']){
      for(const f of [a,b])assert.match(f[k],/^[0-9a-f]{64}$/);
      const {pixels,peak,where,mae,rmse}=diff[k];
      assert.equal(a[k]===b[k],pixels===0);
      assert.ok(Number.isInteger(pixels)&&pixels>=0&&pixels<=w*h);
      assert.ok(0<=mae&&mae<=rmse&&rmse<=peak&&Number.isFinite(peak));
      if(pixels){
        assert.ok(peak>0&&where[0]>=0&&where[0]<w&&where[1]>=0&&where[1]<h);
      }else assert.deepEqual([peak,where],[0,null]);
    }
    return {tick:i+1,hdr:diff.hdr.pixels,maxHDR:diff.hdr.peak,rgba:diff.rgba.pixels,maxByte:diff.rgba.peak};
  });
  console.log(file,expected.join(' vs '));
  if(process.argv.includes('--frames'))console.table(rows);
  for(const k of ['hdr','rgba']){
    const data=d.frames.map(x=>x.diff[k]);
    const pixels=data.reduce((sum,x)=>sum+x.pixels,0);
    const rmse=Math.sqrt(data.reduce((sum,x)=>sum+x.rmse**2,0)/data.length);
    console.log(k,{pixels,first:data[0].pixels,ratio:pixels/(w*h*data.length),max:Math.max(...data.map(x=>x.peak)),rmse});
  }
}
