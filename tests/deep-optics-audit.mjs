// Offline replay of the deep-medium publication and optical evidence.
// The three browser tests record the original pixels and comparisons.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {compile} from './archive-optics.mjs';
import {png} from '../src/image.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT} from './util.mjs';
import {displayed} from './ray-linear.mjs';

const read=f=>readFileSync(join(ROOT,f));
const record=f=>read('evidence/deep/refs/'+f);
const load=key=>JSON.parse(record(key+'.json'));
const sha=b=>createHash('sha256').update(b).digest('hex');
const hash=s=>assert.match(s,/^[0-9a-f]{64}$/);
const distinct=arr=>{
  arr.forEach(hash);
  assert.equal(new Set(arr).size,arr.length);
};
const full=320*180*3,crop=112*64*3,spot=14*16*3;
const black=n=>sha(new Float32Array(n));
const dark=Buffer.alloc(320*180*4);
for(let i=3;i<dark.length;i+=4)dark[i]=255;
const blackDisplay=sha(dark);

function publication(){
  const source=load('source'),p=load('pages');
  assert.equal(source.file,'acceptance/07/mirror-deep.wl');
  const wl=read(source.file);
  assert.deepEqual([source.sha256,source.lines,source.bytes,source.o200k_base],
    [sha(wl),wl.toString().trimEnd().split('\n').length,wl.length,1697]);
  const inputs=['acceptance/07/mirror-environment.wl','acceptance/07/mirror-particle-table.wl',
    'tests/ray-linear.mjs','tests/compute-harness.mjs','tests/browser.mjs'];
  assert.deepEqual(source.inputs,Object.fromEntries(inputs.map(f=>[f,sha(read(f))])));
  for(const release of [false,true]){
    const c=compile(join(ROOT,source.file),{portable:true,release,verify:validate});
    assert.ok(c.proof.ok&&c.meta.rayDeep&&c.meta.rayMedia);
    assert.ok(c.meta.materials.some(m=>m.medium==='deep'&&m.mask));
    assert.deepEqual(c.diags.json(),[]);
    const id=release?'release':'debug';
    assert.equal(sha(c.wasm),source[id+'SHA256']);
    assert.equal(c.wasm.length,source[id+'Wasm']);
    if(release){
      const html=webPage(c);
      assert.equal(sha(html),source.htmlSHA256);
      assert.equal(Buffer.byteLength(html),source.htmlBytes);
    }
  }
  assert.deepEqual([p.sourceSHA256,p.sourceBytes,p.htmlSHA256,p.wasmFileBytes],
    [sha(wl),wl.length,source.htmlSHA256,source.releaseWasm]);
  const preview=record('preview.png'),image=png(preview);
  assert.ok(p.local&&p.offline&&p.hidden&&p.release);
  assert.equal(p.adapter.fallback,false);
  assert.deepEqual([p.width,p.height,image.width,image.height,...p.size],[1280,720,1280,720,1280,720]);
  assert.equal(sha(preview),p.previewSHA256);
  assert.equal(sha(image.rgba),p.before);
  const actions=['ArrowRight','ArrowLeft','ArrowUp','ArrowDown','Space','KeyF','KeyD','Digit2','Digit3','Digit4'];
  assert.deepEqual(p.interactions.map(r=>r.action),actions);
  distinct([p.before,...p.interactions.map(r=>r.after)]);
  distinct([p.previewSHA256,...p.interactions.map(r=>r.pngSHA256)]);
  for(const r of p.interactions){
    assert.equal(r.undo,r.action.startsWith('Digit')?'Digit1':'KeyR');
    assert.ok(r.changed>100&&r.changed<=p.width*p.height&&r.residual===0);
    assert.equal(r.restored,p.before);
  }
  return {page:p.htmlSHA256,releaseWasm:p.wasmFileBytes,interactions:actions.length,adapter:p.adapter};
}

function rows(name,script,n,passed,failed=0){
  const r=load(name),file='tests/deep-'+script+'.browser.test.mjs';
  assert.deepEqual([r.file,r.digest,r.rows.length,r.passed,r.failed],[file,sha(read(file)),n,passed,failed]);
  return r.rows;
}
const signature=r=>[r.hdr,r.hash??r.display];
function same(...list){
  for(const item of list.slice(1))assert.deepEqual(signature(item),signature(list[0]));
}
function different(...list){
  distinct(list.map(r=>r.hdr));
  distinct(list.map(r=>r.hash??r.display));
}

// The maximum-error channel carries both the HDR value and the dithered
// display reference. Recheck that witness for every nonzero discrepancy.
function linear(r,n,priorFailure=false){
  assert.equal(r.n,n);
  signature(r).forEach(hash);
  assert.ok(r.mean>=0&&r.mean<=r.max&&r.hdrMean>=0&&r.hdrMean<=r.hdrMax);
  assert.ok(Number.isInteger(r.codes)&&r.codes>=0&&r.displayMean>=0);
  if(!priorFailure)assert.ok(r.max<.012&&r.codes<=1&&r.displayMean<.002&&r.hdrMax<.002&&r.hdrMean<.0005);
  if(!r.hdrMax){
    assert.equal(r.hdr,black(n));
    assert.equal(r.max,0);
    return;
  }
  const {x,y,k,q,ref,code,radiance}=r.where;
  assert.ok([x,y,k,q,code].every(Number.isInteger)&&k>=0&&k<3);
  if(n===spot)assert.ok(x>=153&&x<167&&y>=82&&y<98);
  else assert.ok(x>=0&&x<320&&y>=0&&y<180);
  assert.equal(Math.abs(radiance-ref),r.hdrMax);
  assert.equal(displayed(x,y,ref),q);
  assert.ok(Math.abs(code-q)<=r.codes);
}
function summary(rows){
  const n=rows.reduce((s,r)=>s+r.n,0);
  return {rows:rows.length,n,max:Math.max(...rows.map(r=>r.hdrMax??r.max)),
    mean:rows.reduce((s,r)=>s+(r.hdrMean??r.mean)*r.n,0)/n,codes:Math.max(...rows.map(r=>r.codes))};
}

const optics=rows('checks','optics',26,2);
optics.forEach(r=>linear(r,full));
assert.deepEqual(optics.map(r=>r.kind),[
  'opening','shift','return','flat','nested','plate','glint','back-lamps','ties-even','ties-half','overlap',
  'spot','sun','sun-glint','phase','negative','foam','membrane','no-foam','zero-loss','zero-loss-holes',
  'dark-crest','crest','reset','sampled','sampled-sun'
]);
const view=Object.fromEntries(optics.map(r=>[r.kind,r]));
same(view.opening,view.return,view.reset);
different(view.opening,view.shift,view.flat);
assert.deepEqual(optics.slice(3,11).map(r=>[r.first,r.second]),
  [[.5,.5],[.5,0],[0,0],[0,1],[1,0],[.125,.875],[.375,.625],[.25,.75]]);
same(view.flat,view.nested,view['ties-half']);
same(view.glint,view['ties-even']);
same(view['back-lamps'],view.sampled);
same(view.sun,view['sampled-sun']);
different(view.glint,view.spot,view['sun-glint'],view.plate,view.overlap,view['back-lamps']);
assert.deepEqual([view.sun,view.phase,view.negative].map(r=>r.asymmetry),[.125,0,-.125]);
different(view.sun,view.phase,view.negative,view.foam,view.membrane);
same(view.negative,view['no-foam']);
for(const r of [view.foam,view.membrane]){
  const nl=1/Math.sqrt(17),diffuse=.64*nl+.09-(r.thick?.46*.64*nl:0);
  assert.ok(r.foam&&r.lights===2&&Math.abs(r.where.ref-.81*diffuse*[1.8,1.65,1.45][r.where.k])<1e-12);
}
same(view['zero-loss'],view['dark-crest']);
assert.deepEqual(signature(view['zero-loss']),[black(full),blackDisplay]);
different(view['zero-loss'],view['zero-loss-holes'],view.crest);

// These records come from the very same regression script. The first
// fix recovered local glints but still changed the arithmetic on a miss.
const before=rows('before','rebound',8,1,2);
const interim=rows('interim','rebound',8,2,1);
const final=rows('rebound','rebound',8,3);
for(const run of [before,interim,final]){
  assert.deepEqual(run.map(r=>r.kind),['chart','chart','chart','miss','miss','bright','bright','cancellation']);
  assert.deepEqual(run.slice(0,3).map(r=>r.card),[0,1,2]);
  assert.deepEqual(run.slice(3,5).map(r=>[r.bounces,r.samples]),[[1,2],[2,2]]);
  assert.deepEqual(run.slice(5,7).map(r=>[r.card,r.faint,r.strength]),[[2,true,0],[2,true,65536]]);
  for(const r of run.slice(0,7))linear(r,full,r===before[4]);
  different(...run.slice(0,3));
  same(run[0],run[3],before[0]);
  same(run[5],before[5]);
  if(run!==before){
    same(run[5],run[6]);
    assert.deepEqual(run[7],{kind:'cancellation',n:full,changed:0,lost:0,max:0});
  }
}
different(before[3],before[4]);
different(interim[3],interim[4]);
same(final[3],final[4]);
assert.ok(before[4].hdrMax>.012&&before[4].codes===4&&final[4].hdrMax<.0002);
assert.deepEqual(signature(before[6]),[black(full),blackDisplay]);
assert.equal(before[6].where.radiance,0);
assert.ok(before[7].max>0&&before[7].max<=before[6].hdrMax);
assert.deepEqual([before[7].n,before[7].changed,before[7].lost],[full,full,full]);
assert.ok(final[5].hdrMax<1e-7&&final[5].hdr!==black(full));

const environment=rows('environment','environment',35,2);
const modes=['implicit','explicit','plane','disabled','sunlight'];
const probes=environment.filter(r=>r.mode);
assert.deepEqual(probes.map(r=>r.mode),modes.flatMap(m=>Array(m==='sunlight'?1:3).fill(m)));
for(const mode of modes){
  const group=probes.filter(r=>r.mode===mode);
  assert.deepEqual(group.map(r=>r.change),mode==='sunlight'?[{}]:[{}, {gain:.41,azimuth:.89}, {flat:true}]);
  for(const [i,r] of group.entries()){
    for(const frame of [r.mirror,r.direct])signature(frame).forEach(hash);
    assert.notEqual(r.direct.hdr,black(crop));
    if(mode==='disabled'){
      assert.deepEqual(signature(r.mirror),[black(crop),blackDisplay]);
      same(r.direct,probes[i].direct);
    }else{
      assert.notEqual(r.mirror.hdr,black(crop));
      assert.equal(r.n,crop);
      assert.ok(r.mean>=0&&r.mean<=r.max&&r.max<.002&&r.mean<.00055&&r.codes<=2);
    }
  }
  if(mode!=='disabled')distinct(group.map(r=>r.mirror.hdr));
}
distinct([probes[0],probes[3],probes[6]].map(r=>r.mirror.hdr));
const lights=environment.filter(r=>r.kind);
lights.forEach(r=>linear(r,spot));
const table=lights.filter(r=>r.kind==='table');
assert.deepEqual(table.map(r=>r.count),[4096,1,31,32,33,63,64,65,1024,0,4096,4096,4096,4096]);
same(...table.slice(0,9));
assert.equal(table[10].power,0);
same(table[9],table[10]);
assert.equal(table[9].hdr,black(spot));
const point=lights.filter(r=>r.kind==='point'),sun=lights.filter(r=>r.kind==='sun');
for(const group of [[table[0],...table.slice(11)],point,sun]){
  assert.deepEqual(group.map(r=>[r.filter,r.bias]),[[false,.4],[true,.4],[true,-.35],[false,.4]]);
  same(group[0],group[3]);
  different(...group.slice(0,3));
}
for(const [i,r] of [table[0],...table.slice(11)].entries())same(r,point[i]);
const rebound=final.slice(0,7),unfolded=probes.filter(r=>r.mode!=='disabled');
const formula=[...optics,...rebound,...lights];
const stats={optics:summary(optics),rebound:summary(rebound),lights:summary(lights),formula:summary(formula),
  unfolded:summary(unfolded),all:summary([...formula,...unfolded])};
assert.deepEqual(stats,load('stats'));
console.log(JSON.stringify({publication:publication(),stats,miss:[before[4].hdrMax,final[4].hdrMax],
  lost:[before[7].lost,final[7].lost]},null,2));
