// Audit a recorded differential run, including comparisons known to fail.
// Use browser.mjs for a new run. It exits nonzero on any pixel difference.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {cases} from './fixtures.mjs';
const dir=new URL('../../../evidence/optimization-24h/static-lists/',import.meta.url);
const read=name=>readFileSync(new URL(name,dir));
const unpack=name=>gunzipSync(read(name+'.gz')).toString();
const records=name=>unpack(name+'.jsonl').trim().split('\n').map(x=>JSON.parse(x));
const digest=x=>createHash('sha256').update(x).digest('hex');
const sha=x=>assert.match(x,/^[0-9a-f]{64}$/);
const expected=JSON.parse(read('state.json')).tests;
const works=Array.from(cases());
const whole=records('whole'),tiles=records('tiles');
const seen=new Map();
function report(r,tile){
  const {name,count,size:[w,h],order,checks}=r;
  const t=name==='thermal-history';
  const code=works.find(c=>c.name===name&&c.count===count);
  assert.ok(code&&(!tile||t));
  const prior=expected.filter(row=>row.name===name&&row.count===count);
  assert.equal(prior.length,2);
  for(const row of prior){
    assert.equal(row.flat,digest(code.flat));
    assert.equal(row.rows,digest(code.rows));
  }
  const key=[name,count,w].join('/');
  assert.ok([1920,3840].includes(w)&&h*16===w*9);
  assert.equal(seen.has(key),tile);
  assert.deepEqual(order,tile?[0,1]:[0,1,1,0]);
  assert.equal(checks.length,t?7:5);
  const marks={key,steps:checks.length,all:0,ab:0,aa:0,bb:0,mismatches:0,peak:0,area:0};
  for(const [step,{state,image,story,pages}] of checks.entries()){
    sha(story);
    assert.match(state,/^[0-9a-f]{1,8}$/);
    if(t){
      sha(image.hdr);sha(image.rgba);
      assert.equal(image.hdrFormat,'rg11b10ufloat');
      assert.equal(image.canvasFormat,'bgra8unorm');
      assert.ok(image.peak>0&&image.coverage===w*h);
      assert.equal(image.samples,4);
      assert.deepEqual(image.extent,[w,h]);
    }else assert.equal(image,undefined);
    if(tile){
      const a=seen.get(key)[step];
      assert.deepEqual({state,image,story},{state:a.state,image:a.image,story:a.story});
    }
    assert.equal(pages.length,order.length);
    for(const p of pages){
      sha(p.sha);
      assert.equal(p.sha!==pages[0].sha,!!p.diff);
      if(!p.diff)continue;
      const {peak,n,left,right,top,bottom}=p.diff;
      assert.ok([peak,n,left,right,top,bottom].every(Number.isInteger));
      assert.ok(peak>0&&peak<=255&&left>=0&&right<w&&top>=0&&bottom<h);
      assert.ok(left<=right&&top<=bottom&&n>0&&n<=(right-left+1)*(bottom-top+1));
      marks.mismatches++;marks.peak=Math.max(marks.peak,peak);marks.area=Math.max(marks.area,n);
    }
    marks.all+=Number(!pages.some(p=>p.diff));
    const eq=(i,j)=>Number(pages[i].sha===pages[j].sha);
    marks.ab+=eq(0,1);
    if(!tile){marks.aa+=eq(0,3);marks.bb+=eq(1,2);marks.ab+=eq(3,2);}
  }
  if(!tile)seen.set(key,checks);
  else{delete marks.aa;delete marks.bb;}
  return marks;
}
assert.equal(whole.length,8);
assert.equal(tiles.length,4);
const summary=whole.map(x=>report(x,false));
const strip=tiles.map(x=>report(x,true));
assert.equal(new Set(strip.map(x=>x.key)).size,4);
for(const {name,count} of works){
  const key=name+'/'+count+'/';
  assert.deepEqual(seen.get(key+1920).map(x=>x.state),seen.get(key+3840).map(x=>x.state));
}
const old=JSON.parse(unpack('diagnostic.json'));
for(const id of ['074444','074526']){
  assert.equal(old[id].screenshotDiff.length,4);
  for(const line of old[id].screenshotDiff)sha(line.split("'")[1]);
}
assert.match(old['074725'].error,/did not answer/);
console.table(summary);
console.table(strip);
const total=k=>summary.reduce((n,r)=>n+r[k],0);
const result=Object.fromEntries(['steps','all','ab','aa','bb','mismatches'].map(k=>[k,total(k)]));
console.log(result);
// 4 failed pairs at 1080p, 2 + 1 at 4K. Both B visits count separately.
assert.deepEqual(result,{steps:48,all:43,ab:89,aa:46,bb:47,mismatches:7});
console.log('Archive verified. Recorded whole-page equality FAILED.');
