import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {read} from './pack.mjs';
const logs=resolve(process.env.WL_GLYPH_LOGS??fileURLToPath(new URL('../../../evidence/optimization-24h/glyph/',import.meta.url)));
const digest=file=>createHash('sha256').update(readFileSync(new URL(file,import.meta.url))).digest('hex');
const median=a=>{
  const sorted=a.slice().sort((x,y)=>x-y);
  return Number(((sorted[a.length>>1]+sorted[(a.length-1)>>1])/2).toFixed(3));
};
const live=read(join(logs,'history','faces.json.gz'));
const fontSet=read(join(logs,'history','quality.json.gz')).meta.fonts;
const surface=read(join(logs,'face','faces.json.gz'));
const scene=read(join(logs,'face','scene.json.gz'));
assert.equal(live.wasm,surface.wasm);
assert.deepEqual(live.differences??[],[]);
const stats=[];
for(const [name,trial] of [['history',live],['face',surface],['scene',scene]]){
  assert.equal(trial.source,digest(name==='scene'?'scene.wl':'faces.wl'));
  if(name!=='history')assert.deepEqual(trial.fonts,fontSet);
  assert.deepEqual(trial.differences??[],[]);
  for(const width of [1920,3840]){
    const runs=trial.runs.filter(r=>r.width===width);
    assert.equal(runs.length,name==='history'?2:3);
    const base=runs.find(r=>(r.mode??r.id)==='base');
    const reference=base.rows.map(r=>r.row);
    for(const r of runs){
      const mode=r.mode??r.id;
      const data=r.rows.map(s=>s.row);
      assert.equal(data.length,21);
      assert.deepEqual(data,reference);
      if(name==='face')assert.deepEqual(data,live.runs.find(s=>s.width===r.width&&s.id==='base').rows.map(x=>x.row));
      assert.ok(data.every(s=>s.fontFamily==='"Unori Sans 02"'&&s.fontWeight===(s.chapter==='first'?'500':'550')));
      assert.deepEqual(data[0].box,data[1].box);
      assert.notEqual(data[0].grid,data[1].grid);
      assert.equal(data[0].grid,data[2].grid);
      assert.equal(data[0].grid,data[14].grid);
      assert.equal(data[14].action,'restore');
      assert.equal(data[14].text,data[0].text);
      if(name!=='history'){
        assert.equal(r.types.length,12);
        for(const t of r.types){
          const expected=data[t.i].fontWeight==='500'?'UnoriSans02-B':'UnoriSans02-C';
          assert.ok(t.fonts.length&&t.fonts.every(f=>f.postScriptName===expected&&f.isCustomFont&&f.glyphCount>0));
        }
        assert.equal(r.rows.at(-1).cached,mode==='base'?0:14);
        assert.deepEqual(r.types,base.types);
        assert.ok(r.boot.faces.every(f=>f[2]==='loaded'));
      }
      if(name==='scene'){
        const images=data.filter(x=>x.result);
        assert.equal(images.length,8);
        assert.notEqual(images[0].result.hdr,images[1].result.hdr);
        for(const {result:g} of images){
          assert.equal(g.width,width);
          assert.equal(g.height,width*9/16);
          assert.equal(g.samples,4);
          assert.ok(g.coverage>0);
          assert.match(g.hdr,/^[0-9a-f]{64}$/);assert.match(g.rgba,/^[0-9a-f]{64}$/);
        }
      }
      const cycles=r.rows.filter(s=>['first','second'].includes(s.row.action)&&s.row.text===data[0].text);
      stats.push({name,width,mode,first:+cycles[0].ms.toFixed(2),warm:cycles[0].prefetched,
        returns:cycles.length-1,median:median(cycles.slice(1).map(x=>x.ms)),cached:r.rows.at(-1).cached,
        totalPrep:r.rows.at(-1).prefetched,restore:+r.rows[14].ms.toFixed(2)});
    }
  }
}
console.table(stats);
