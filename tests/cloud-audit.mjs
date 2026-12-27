// Replay the two portable builds. Validate their offline captures and
// recompute channel totals and errors from the recorded optical tests.
// GPU draws and interaction runs are in the corresponding browser tests.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {png} from '../src/image.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT,overlay} from './util.mjs';
import {digest as sha} from './scatter-beam.mjs';
import {displayed} from './ray-linear.mjs';

const read=p=>readFileSync(join(ROOT,p));
const evidence=p=>read('evidence/cloud-rays/'+p);
const load=p=>JSON.parse(evidence(p+'.json'));
const full=320*180*3;
const hash=h=>assert.match(h,/^[0-9a-f]{64}$/);
const distinct=arr=>{
  arr.forEach(hash);
  assert.equal(new Set(arr).size,arr.length);
};
const lines=b=>b.toString().trimEnd().split('\n').length;
function checks(key,name,n){
  const {digest,rows}=load(key);
  assert.equal(sha(read('tests/'+name+'.browser.test.mjs')),digest);
  assert.equal(rows.length,n);
  return rows;
}
function publication(key,path,count,actions){
  const page=load(key+'/pages'),src=read(path);
  const c=compile(join(ROOT,path),{portable:true,release:true,verify:validate});
  assert.ok(c.proof.ok&&c.meta.cinema.rayCloud&&c.meta.cinema.rayMaterials);
  assert.equal(c.meta.cloud.count,count);
  const html=webPage(c);
  assert.equal(sha(html),page.htmlSHA256);
  assert.deepEqual([sha(src),src.length],[page.sourceSHA256,page.sourceBytes]);
  const img=evidence(key+'/preview.png'),shot=png(img);
  assert.equal(sha(img),page.previewSHA256);
  assert.equal(sha(shot.rgba),page.before);
  assert.deepEqual([page.width,page.height,shot.width,shot.height],[1280,720,1280,720]);
  assert.ok(page.release&&page.hidden&&page.local&&page.offline);
  assert.deepEqual(page.interactions.map(a=>a.action),actions);
  for(const a of page.interactions){
    assert.equal(a.undo,({ArrowRight:'ArrowLeft',ArrowLeft:'ArrowRight'})[a.action]??a.action);
    assert.ok(a.changed>100&&a.changed<=shot.width*shot.height&&a.residual===0);
    assert.equal(a.restored,page.before);
  }
  distinct([page.before,...page.interactions.map(r=>r.after)]);
  return {page,src,wasm:c.wasm.length,htmlBytes:Buffer.byteLength(html)};
}

// The captured maximum-error pixel is an independently checkable witness
// for both the radiance difference and the dithered reference display code.
function linear(r){
  hash(r.hash);
  assert.equal(r.n,full);
  assert.ok(r.max<.012&&r.codes<=1&&r.displayMean<.002&&r.hdrMax<.002&&r.hdrMean<.0005);
  assert.ok(r.mean>=0&&r.mean<=r.max&&r.hdrMean>=0&&r.hdrMean<=r.hdrMax);
  if(r.hdrMax===0)return;
  const w=r.where;
  assert.ok(w.x>=0&&w.x<320&&w.y>=0&&w.y<180&&w.k>=0&&w.k<3);
  assert.equal(r.hdrMax,Math.abs(w.radiance-w.ref));
  assert.equal(w.q,displayed(w.x,w.y,w.ref));
  assert.ok(Math.abs(w.q-w.code)<=r.codes);
}
function summary(rows){
  const n=rows.reduce((s,r)=>s+r.n,0);
  return {rows:rows.length,n,max:Math.max(...rows.map(r=>r.hdrMax??r.max)),
    mean:rows.reduce((s,r)=>s+(r.hdrMean??r.mean)*r.n,0)/n,codes:Math.max(...rows.map(r=>r.codes))};
}

const source=load('probe/source'),draft=load('probe/author');
assert.equal(source.file,'acceptance/07/mirror-cloud.wl');
const program=publication('probe',source.file,257,['ArrowRight','ArrowLeft','Space','KeyC','KeyB','KeyD']);
assert.equal(program.page.wasmFileBytes,program.wasm);
assert.equal(source.releaseWasm,program.wasm);
assert.equal(source.debugWasm,compile(join(ROOT,source.file),{portable:true}).wasm.length);
assert.deepEqual([source.sha256,source.htmlBytes,source.htmlSHA256],
  [program.page.sourceSHA256,program.htmlBytes,program.page.htmlSHA256]);
// The author's first builds predate runtime integration. Only the WL
// source size and token count are comparable with the final build.
for(const a of [draft,source])assert.deepEqual([a.lines,a.bytes,a.o200k_base],[lines(program.src),program.src.length,1108]);
const rows=checks('probe/checks','ray-cloud',31);
const probes=rows.filter(r=>r.hdrMax!==undefined);
assert.equal(probes.length,21);
probes.forEach(linear);
const grouped={
  points:probes.filter(r=>r.additive!==undefined&&!r.sheet),
  sheet:probes.filter(r=>r.sheet),folded:probes.filter(r=>r.bounces===2),
  single:probes.filter(r=>r.bounces===1),mesh:probes.filter(r=>r.mesh),seam:probes.filter(r=>r.seam),
  unfoldedPoints:rows.filter(r=>r.unfolded&&!r.mesh),unfoldedMesh:rows.filter(r=>r.unfolded&&r.mesh)
};
const groups=Object.fromEntries(Object.entries(grouped).map(([k,v])=>[k,summary(v)]));
assert.deepEqual(groups,load('probe/stats'));
for(const additive of [false,true]){
  const a=grouped.points.filter(r=>r.additive===additive);
  assert.equal(a.length,6);
  assert.deepEqual(a[0],a[5]);
  assert.deepEqual(a.slice(0,5).map(r=>[r.move??0,+!!r.swap,+!!r.wide,+!!r.back]),
    [[0,0,0,0],[1,0,0,0],[1,1,0,0],[1,1,1,0],[1,1,1,1]]);
  for(const key of ['hash','hdr'])distinct(a.slice(0,5).map(r=>r[key]));
  assert.deepEqual(rows.find(r=>r.additive===additive&&r.stats).stats,{count:257,downloaded:0,dispatches:30});
}
assert.notEqual(grouped.points[0].hash,grouped.points[6].hash);
for(const r of [...grouped.unfoldedPoints,...grouped.unfoldedMesh]){
  assert.ok(r.n>140000&&r.n<=full&&r.signal>1000&&r.max<.04&&r.mean<.0015&&r.codes<=5);
  if(!r.mesh)assert.equal(r.n,full);
}
assert.deepEqual(grouped.sheet.map(r=>r.additive),[false,true]);
assert.deepEqual(grouped.folded.map(r=>r.sign),[1,-1]);
assert.deepEqual(grouped.mesh.map(r=>r.wide),[false,true]);
assert.equal(grouped.single[0].hdrMax,0);
distinct([...grouped.sheet,...grouped.folded,...grouped.mesh,...grouped.single].map(r=>r.hash));
const selection=rows.find(r=>r.selected);
assert.equal(selection.n,72);
distinct([selection.selected,selection.unselected]);
const release=rows.find(r=>r.release);
assert.equal(release.hashes.length,6);
distinct(release.hashes);
assert.equal(release.hashes[0],grouped.points[0].hash);

const seam=load('probe/prior-seam');
assert.ok(seam.seam&&!seam.flip&&seam.n===full&&seam.codes===28&&seam.hdrMax>.12);
assert.equal(seam.hdrMax,Math.abs(seam.where.radiance-seam.where.ref));
assert.equal(seam.where.ref,.5*.875*(.25+.75/Math.sqrt(5)));
assert.ok(Math.abs(seam.where.radiance-1.5*seam.where.ref)<.001);
assert.deepEqual(grouped.seam.map(r=>r.flip),[false,true]);
assert.equal(grouped.seam[0].hash,grouped.seam[1].hash);
assert.notEqual(grouped.seam[0].hash,seam.hash);

const author=load('art/author');
assert.equal(author.source,'examples/orbits/main.wl');
const art=publication('art',author.source,4096,['KeyP','KeyB','KeyC','KeyD','KeyH']);
assert.ok(art.page.dynamic&&art.page.motion.changed>100);
distinct([art.page.before,art.page.motion.hash]);
assert.deepEqual(author.stages.map(a=>a.id),['first','p2','final','release']);
for(const [i,a] of author.stages.entries()){
  const bytes=i<2?evidence('art/'+a.id+'.wl'):art.src;
  assert.deepEqual([sha(bytes),bytes.length,lines(bytes)],[a.sha256,a.bytes,a.lines]);
  if(i<2){
    const path=join(ROOT,author.source);
    assert.ok(compile(path,{portable:true,verify:validate,readFile:overlay({[path]:bytes.toString()})}).proof.ok);
  }
}
const pub=author.publish;
assert.ok(pub.proof&&pub.mode==='release');
assert.deepEqual([pub.sourceSHA256,pub.htmlSHA256,pub.wasmBytes,pub.lines,pub.bytes,pub.tokens],
  [art.page.sourceSHA256,art.page.htmlSHA256,art.wasm,lines(art.src),art.src.length,author.stages.at(-1).o200k_base]);
const [{metric,stats,initial,first},{changes,turned,animated},{hashes,resumed}]=checks('art/checks','orbits',3);
assert.deepEqual(stats,{faces:3972,points:4096,downloaded:0});
assert.equal(metric.channels+3*metric.margin,full);
assert.ok(metric.channels>170000&&metric.lit>5000&&metric.blocked>1000&&metric.near>1000);
assert.ok(metric.mean<.0001&&metric.relative<.001&&metric.max<.025);
assert.deepEqual(changes.map(r=>r.code),['KeyP','KeyB','KeyD']);
for(const r of changes)assert.ok(r.pctOver16>10&&r.max>16&&r.meanAbs>0);
assert.equal(hashes[0],initial);
assert.equal(hashes.length,5);
distinct([initial,first,turned,animated]);
distinct([...hashes,resumed]);

const intervals=checks('intervals','cloud-intervals',12);
const optics=intervals.filter(r=>!r.trail);
assert.equal(optics.length,11);
const streaks=optics.filter(r=>r.streak!==undefined);
assert.deepEqual(streaks.map(r=>[r.streak,r.wall]),[[14.004,4.004],[-1.496,4.004],[14.004,2.504]]);
assert.equal(streaks[2].hdrMax,0);
distinct(streaks.map(r=>r.hash));
const prior=load('prior-front');
assert.deepEqual(prior.map(r=>r.codes),[130,137,130,1,88,167]);
for(const r of prior){
  assert.equal(r.n,full);
  assert.equal(r.hdrMax,Math.abs(r.where.ref-r.where.radiance));
  hash(r.hash);
}
assert.ok(streaks[0].hdrMax<prior[5].hdrMax);
assert.notEqual(streaks[0].hash,prior[5].hash);
optics.forEach(linear);
const front=checks('front','cloud-front',12);
front.forEach(linear);
for(const [i,mode] of ['alpha','additive','oit'].entries()){
  const a=front.filter(r=>r.front===mode);
  assert.deepEqual(a.map(r=>[r.step,r.gi,r.passes]),[[0,0,6],[1,.3,8],[2,0,6]]);
  assert.equal(new Set(a.map(r=>r.hash)).size,1);
  assert.equal(prior[i].front,mode);
  assert.ok(a[0].hdrMax<prior[i].hdrMax);
  assert.notEqual(a[0].hash,prior[i].hash);
}
const temporal=front.find(r=>r.taa===.5);
assert.equal(temporal.age,1);
assert.ok(temporal.jitter[0]===0&&Math.abs(temporal.jitter[1]+1/6)<1e-9);
const scaled=front.filter(r=>r.scale);
assert.deepEqual(scaled.map(r=>r.scale),[1,.001]);
assert.equal(scaled[0].hash,scaled[1].hash);
assert.equal(prior[3].hash,scaled[0].hash);
assert.ok(scaled[1].hdrMax<prior[4].hdrMax);
const slab=optics.filter(r=>r.path!==undefined&&!r.closed),tank=optics.filter(r=>r.closed);
const branches=',reflectionBounces:2,reflectionBranches:2';
assert.deepEqual(slab.map(r=>r.path),['',',reflectionBounces:2',branches,',rayRoughSamples:2']);
assert.deepEqual(tank.map(r=>r.path),['',branches]);
assert.equal(new Set(slab.slice(0,3).map(r=>r.hash)).size,1);
assert.equal(tank[0].hash,tank[1].hash);
const large=optics.find(r=>r.info),weighted=optics.find(r=>r.oit);
assert.deepEqual(large.info,{count:1048576,drawn:1048576,tree:41943040,downloaded:0});
distinct([weighted.hash,large.hash,tank[0].hash,slab[0].hash,slab[3].hash]);
const trail=intervals.find(r=>r.trail);
assert.ok(trail.tail>.03);
distinct([trail.saved,trail.advanced]);
// These are two hardware captures made before and after moving the
// foreground pass. Do not substitute a current build for the former.
let compared=0;
const throughput={};
for(const name of ['grid-180','grid-720','orbits-1080','orbits-2160']){
  const durations=[[],[]];
  for(const i of [1,2]){
    const file=name+'-'+i+'.json';
    const old=load('prior-cost/'+name+'-'+i);
    const now=JSON.parse(read('evidence/cloud-tree/'+file));
    assert.deepEqual(old.config,now.config);
    assert.equal(old.info.source,now.info.source);
    assert.deepEqual(old.info.shape,now.info.shape);
    assert.notEqual(old.info.versions.tree.page,now.info.versions.tree.page);
    assert.equal(old.runs.length,now.runs.length);
    for(const [j,a] of old.runs.entries()){
      const b=now.runs[j];
      assert.equal(a.key,b.key);
      assert.deepEqual(a.shots,b.shots);
      compared+=a.shots.length;
      assert.equal(a.groups.length,b.groups.length);
      for(const [k,before] of a.groups.entries()){
        const after=b.groups[k];
        for(const key of ['n','browser','adapter','gpu','wasm','triangles','treeBytes','drawn','downloaded'])
          assert.deepEqual(before[key],after[key]);
        if(a.key!=='tree'||before.n!==8)continue;
        for(const [side,group] of [before,after].entries()){
          for(const [sent,done] of group.rows){
            assert.ok(done>=sent&&done>0);
            durations[side].push(done);
          }
        }
      }
    }
  }
  throughput[name]=durations.map(rows=>{
    assert.equal(rows.length,16);
    return Math.round(800000*rows.length/rows.reduce((s,n)=>s+n,0))/100;
  });
}
assert.equal(compared,72);
console.log(JSON.stringify({
  compared,throughput,
  linear:summary([...probes,...optics,...front]),front:summary(front),
  probe:{groups,linear:summary(probes),priorSeam:seam.hdrMax,actions:program.page.interactions.length},
  art:{metric,stats,actions:art.page.interactions.length,motion:art.page.motion.changed},
  intervals:{linear:summary(optics),largest:large.info,trail:trail.tail}
},null,2));
