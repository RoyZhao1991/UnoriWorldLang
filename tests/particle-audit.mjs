// Rebuild the WL pages, check the captured optical comparisons and
// reconstruct the exact terminal soak file from the previous journals.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {compile} from './archive-optics.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT,overlay} from './util.mjs';
import {digest as sha} from './scatter-beam.mjs';
import {auditSoak,offsets} from './budget-wl-soak-audit.mjs';
import {beforeContact,priorParticle,wordBuild,wordSummary} from './light-words-cost.mjs';

const read=name=>readFileSync(join(ROOT,name));
const load=name=>JSON.parse(read('evidence/particle/'+name+'.json'));
const files=load('exports'),pages=load('pages'),author=load('author');
assert.deepEqual(pages.map(p=>p.label),['鳞光','镜中散射','镜中灯表']);
assert.deepEqual(pages.map(p=>p.interactions.length),[4,5,3]);
assert.equal(Object.keys(files).length,6);
for(const page of pages){
  const prefix='WorldLang_'+page.label,source=files[prefix+'.wl'].source;
  const current=compile(join(ROOT,source),{release:true,portable:true,verify:validate});
  const c=current.meta.rayLightWords?priorParticle(beforeContact(current)):current;
  assert.ok(c.proof.ok&&c.meta.rayParticle&&page.local&&page.hidden&&page.offline&&page.release);
  assert.deepEqual([page.width,page.height],[1280,720]);
  for(const [ext,b] of [['wl',read(source)],['html',Buffer.from(webPage(c))]]){
    assert.deepEqual(files[prefix+'.'+ext],{source,bytes:b.length,sha256:sha(b)});
    if(ext==='html')assert.equal(sha(b),page.htmlSHA256);
  }
  for(const r of page.interactions){
    assert.equal(page.before,r.restored);
    assert.notEqual(page.before,r.after);
    assert.ok(r.changed>100&&r.residual===0);
  }
}
assert.equal(pages[2].downloaded,0);
assert.ok(pages[2].ticked);
assert.equal(sha(read('evidence/particle/preview.png')),pages[0].previewSHA256);
assert.equal(pages[0].previewSHA256,author.evidence[0].captures[0].sha256);
assert.deepEqual(author.stages.map(a=>a.id),['p1','m1','m2','final','release']);
for(const a of author.stages){
  const b=read(['final','release'].includes(a.id)?author.source:'evidence/particle/'+a.id+'.wl');
  assert.deepEqual([sha(b),b.length],[a.sha256,a.bytes]);
  const entry=join(ROOT,author.source);
  const c=compile(entry,{readFile:overlay({[entry]:b.toString()}),portable:true,release:a.id==='release',verify:validate});
  assert.ok(c.proof.ok);
  assert.equal(c.wasm.length,a.wasmFileBytes);
  const page=author.evidence.find(p=>p.id===a.id);
  if(page)assert.equal(sha(webPage(c)),page.htmlSHA256);
}

const checks=load('checks');
for(const {file,digest} of Object.values(checks))assert.equal(sha(read(file)),digest);
const art=Object.assign({},...checks.art.rows);
assert.equal(author.checks.sha256,checks.art.digest);
for(const [key,v] of Object.entries(art))assert.deepEqual(v,author.checks[key]);
assert.equal(art.peak,0);
assert.ok(art.checked===12960&&art.error<.001&&art.shadow.checked===5760&&art.shadow.error<.001);
const scatter=checks.scatter.rows,table=checks.table.rows;
const channels=rows=>rows.reduce((sum,a)=>sum+a.n,0);
function reference(rows){
  for(const r of rows){
    assert.match(r.hash,/^[0-9a-f]{64}$/);
    assert.ok(r.n>0&&r.codes<=1&&r.hdrMax<.002&&r.hdrMean<.0005&&r.displayMean<.002);
  }
  return {cases:rows.length,channels:channels(rows),hdrMax:Math.max(...rows.map(r=>r.hdrMax)),
    hdrMean:rows.reduce((s,a)=>s+a.hdrMean*a.n,0)/channels(rows),codes:Math.max(...rows.map(r=>r.codes))};
}
const direct=reference(scatter.filter(r=>r.hdrMax!==undefined));
assert.deepEqual([scatter.length,channels(scatter),direct.cases,direct.channels],[31,160704,28,134784]);
const sky=scatter.filter(r=>r.sky),grid=scatter.find(r=>r.field);
assert.deepEqual(sky.map(r=>r.direct),[false,true]);
for(const r of sky)assert.ok(r.n===10368&&r.max<.0015&&r.residual<.0004);
assert.deepEqual(sky[0].plus,sky[1].plus);
assert.deepEqual(sky[0].minus,sky[1].minus);
assert.ok(grid.n===5184&&grid.max<.002&&grid.mean<.0005&&grid.codes<=1&&grid.peak>.12);
assert.equal(table.length,20);
const lamps=reference(table.slice(0,19));
assert.deepEqual(table.slice(0,9).map(a=>a.count),[1,31,32,33,63,64,65,1024,4096]);
const h=table.map(r=>r.hash);
for(const i of [1,2,3,4,5,6,7,8,16])assert.equal(h[i],h[0]);
assert.equal(h[9],h[10]);assert.equal(h[9],h[14]);assert.equal(h[13],h[15]);
assert.equal(new Set([h[0],h[9],h[11],h[12],h[13]]).size,5);
assert.ok(table[17].opaque&&table[18].blocked&&h[17]!==h[18]);
assert.ok(table[19].closed&&new Set(table[19].hashes).size===4);

const results={};
for(const id of ['sparse-1080','sparse-2160','busy-180','near-1080']){
  const reps=[1,2].map(i=>load(id+'-'+i));
  const [mode,height]=id.split('-');
  assert.deepEqual(reps.map(r=>[r.config.mode,r.config.height,r.config.round]),[[mode,+height,1],[mode,+height,2]]);
  assert.deepEqual(reps[0].info,wordBuild(mode).info);
  results[id]=wordSummary(reps);
}
const logs=['volume/soak','frost/soak-tail','overlap/soak-tail','origin/soak-tail','scatter/soak-tail',
  'beam/soak-tail','storage/soak-tail','masks/soak-tail','particle/soak-tail'];
const lines=logs.map(n=>gunzipSync(read('evidence/'+n+'.ndjson.gz')).toString()).join('').split('\n');
assert.equal(lines.pop(),'');
const data=JSON.parse(lines[0]),points=offsets(data.frames);
assert.equal(lines.length,points.length);
for(let i=1;i<lines.length;i++){
  const row=JSON.parse(lines[i]);
  assert.equal(row.frame,points[i]);
  data.windows.push(...row.windows);
  data.checkpoints.push(row.checkpoint);
}
const {sha256,restored,replayed}=JSON.parse(gunzipSync(read('evidence/particle/soak-end.json.gz')));
Object.assign(data,{restored,replayed});
assert.equal(sha(JSON.stringify(data)),sha256,'reconstructed raw data differ');
assert.equal(data.program,sha(webPage(compile(join(ROOT,'acceptance/10/10.05.wl'),{portable:true}))));
const s=auditSoak(data);
assert.ok(s.full);
assert.deepEqual([s.frames,s.periods,s.checkpoints.length],[6552100,100,201]);
assert.deepEqual([s.medianMs,s.p95Ms,s.p99Ms,s.p999Ms,s.maxMs,s.overBudget],[1.4,3.2,10.7,29.3,293.8,33711]);
for(const key of ['gpuKnownBytes','wasmBytes','geometryHostBytes']){
  assert.equal(s.resources[key].delta,0);
  assert.equal(s.resources[key].peak,s.resources[key].first);
}
const {stalls,checkpoints,...stats}=s;
const soak={sha256,checkpoints:checkpoints.length,stalls:stalls.length,...stats};
console.log(JSON.stringify({direct,lamps,grid,results,soak},null,2));
