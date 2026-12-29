import assert from 'node:assert/strict';
import {read} from './pack.mjs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const logs=resolve(process.env.WL_GLYPH_LOGS??fileURLToPath(new URL('../../../evidence/optimization-24h/glyph/face/',import.meta.url)));
const median=a=>{
  const sorted=a.slice().sort((x,y)=>x-y);
  return +((sorted[a.length>>1]+sorted[(a.length-1)>>1])/2).toFixed(2);
};
const rows=[];
const candidate=process.env.WL_GLYPH_CANDIDATE;
const single=candidate||process.argv.includes('--standalone');
const folder=candidate?join(logs,candidate):logs;
for(const name of single?['depth']:['depth','depth-face']){
  const clock=read(join(folder,name+'.json.gz'));
  const images=read(join(folder,!single&&name==='depth'?'scan.json.gz':'scene.json.gz'));
  const {idle,runs,meta,rounds,balanced}=clock;
  assert.ok(balanced);
  assert.equal(idle,0);
  assert.equal(runs.length,rounds*24);
  assert.equal(meta.source,images.source);
  assert.equal(meta.wasm,images.wasm);
  assert.deepEqual(meta.fonts,images.fonts);
  for(const r of runs){
    const ref=images.runs.find(a=>a.width===r.width&&a.mode===r.mode);
    assert.equal(ref.html,meta.files[r.mode==='base'?'base':'next']);
    assert.equal(r.times.length,r.depth+3);
    assert.deepEqual(r.state,runs.find(a=>a.width===r.width&&a.depth===r.depth).state);
    assert.equal(r.info.width,r.width);
    assert.equal(r.info.height,r.width*9/16);
    assert.equal(r.info.adapter.fallback,false);
    assert.equal(r.state.at(-1).chapter,r.depth%2?'second':'first');
    assert.equal(r.state.at(-1).text,'序');
    assert.equal(r.state.at(-2).text,'形');
    for(const [i,item] of r.state.entries()){
      if(i<=r.depth){
        const a=ref.rows[i].row;
        for(const k of ['action','chapter','text','state','progress','transitions','clusters','box'])assert.deepEqual(item[k],a[k],k);
      }
      assert.equal(item.draw.triangles,442368);
      assert.ok(r.times[i].submit>0&&r.times[i].done>=r.times[i].submit);
    }
  }
  for(const width of [1920,3840])for(const depth of [0,1,2,6]){
    const line={name,width,depth};
    for(const mode of ['base','next','blocked']){
      const data=runs.filter(r=>r.mode===mode&&r.width===width&&r.depth===depth);
      assert.equal(data.length,rounds);
      for(const x of data){
        const a=runs.filter(r=>r.width===width&&r.depth===depth&&r.round===x.round).map(r=>r.mode);
        assert.equal(a.indexOf('base')<a.indexOf('next'),x.round%2===Number(width===3840));
      }
      line[mode]=median(data.map(r=>r.times.at(-1).submit));
      line[mode+'Max']=Math.max(...data.map(r=>+r.times.at(-1).submit.toFixed(2)));
      if(mode==='next')line.prepared=data.filter(r=>r.times[1].prepared>0).length;
    }
    rows.push(line);
  }
}
console.table(rows);
