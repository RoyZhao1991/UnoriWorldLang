// Recover Worker time with the two contexts' performance.timeOrigin values.
// The host and worker clocks may be coarsened. Never mix these measurements
// into the unmodified timing pages.
import {read} from '../glyph/pack.mjs';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const dir=resolve(process.argv[2]??fileURLToPath(new URL('../../../evidence/optimization-24h/contour/prime/',import.meta.url)));
const t=read(join(dir,'transit.json.gz')),prev=read(join(dir,'stages.json.gz'));
assert.equal(t.transit,true);
assert.equal(t.runs.length,8*t.rounds);
const round=n=>+n.toFixed(2);
const all=[];
for(const {width,mode,i,idle,events,started,states}of t.runs){
  const reference=prev.runs.find(r=>r.width===width&&r.mode===mode&&r.idle===idle);
  assert.deepEqual(states,reference.states);
  assert.equal(t.pages[mode].sha,prev.pages[mode].sha);
  const at=name=>events.find(([k])=>k===name)?.[1];
  const find=(list,name)=>list.find(([k])=>k===name);
  const job=find(events,'package');
  assert.ok(at('send')>=at('worker'));
  const order=k=>events.findIndex(([key])=>key===k);
  assert.ok(order('begin')>=0);
  assert.equal(order('send')<order('begin'),mode==='next');
  const item={width,mode,idle,i,hit:started[1][0],slack:round(at('second')-at('send'))};
  if(!job){
    assert.equal(item.hit,0);
    all.push(item);
    continue;
  }
  const [,,offset,steps]=job;
  const event=name=>steps.find(([k,,axis])=>(k==='axis'?k+axis:k)===name)?.[1]+offset;
  const phases=['launch','receive','assign','contour','crossings','axis0','axis1','resample','profiled','reply'];
  let last=at('send');
  for(const key of phases){
    const stamp=event(key);
    assert.ok(Number.isFinite(stamp),key);
    if(key!=='launch')assert.ok(stamp>=last-0.25,key);
    item[key]=round(stamp-last);
    last=stamp;
  }
  item.deliver=round(at('arrive')-last);
  item.elapsed=round(at('arrive')-at('send'));
  assert.ok(item.deliver>=-.25);
  if(item.hit)assert.ok(at('arrive')<=at('second'));
  all.push(item);
}
const keys=['slack','launch','receive','assign','contour','crossings','axis0','axis1','resample','profiled','reply','deliver','elapsed'];
const median=xs=>{
  const a=xs.sort((a,b)=>a-b);
  if(a.length)return round((a[(a.length-1)>>1]+a[a.length>>1])/2);
};
if(process.argv.includes('--all'))console.table(all);
const table=[];
for(const mode of ['base','next'])for(const idle of [0,220]){
  const batch=all.filter(r=>r.mode===mode&&r.idle===idle);
  assert.equal(batch.length,t.rounds*2);
  const complete=batch.filter(r=>r.elapsed!==undefined);
  table.push({mode,idle,sent:batch.length,complete:complete.length,hits:batch.filter(r=>r.hit).length,
    ...Object.fromEntries(keys.map(k=>[k,median(complete.map(row=>row[k]))]))});
}
console.table(table);
