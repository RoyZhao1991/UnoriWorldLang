// Offline audit of Headland, the two optical experiments and the glass
// composition test. Rebuild WL and release pages, never launch a browser.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {compile} from './archive-optics.mjs';
import {webPage} from '../src/web.mjs';
import {png} from '../src/image.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT,overlay} from './util.mjs';
import {digest} from './scatter-beam.mjs';
import {displayed} from './ray-linear.mjs';
import {audit as varianceAudit} from './deep-variance-cost.mjs';
import {build as terminalBuild} from './deep-terminal-cost.mjs';
import {plan,summarize} from './mask-cost.mjs';

const read=f=>readFileSync(join(ROOT,f));
const data=name=>JSON.parse(read('evidence/deep/'+name+'.json'));
const art=name=>read('evidence/deep/art/'+name);
const hash=s=>assert.match(s,/^[0-9a-f]{64}$/);
function distinct(list){
  list.forEach(hash);
  assert.equal(new Set(list).size,list.length);
}
function rows(name,test,n){
  const r=data(name);
  assert.deepEqual([r.file,r.digest,r.rows.length],[test,digest(read(test)),n]);
  return r.rows;
}

const switches=['KeyL','KeyF','KeyB','KeyW'];
function publication(){
  const a=data('art/author'),p=data('art/pages');
  const file='examples/breakwater/main.wl',path=join(ROOT,file),source=read(file);
  assert.equal(a.source,file);
  const ids=['direct','first','v2','v3','v4','v5','v6','v7','final','release'];
  assert.deepEqual(a.stages.map(s=>s.id),ids);
  // Token counts were measured on the archived byte streams with o200k_base.
  // Pin the reported counts here without requiring a tokenizer at runtime.
  assert.deepEqual(a.stages.map(s=>s.o200k_base),[3606,3684,3662,3694,3834,4802,4837,4944,4978,4978]);
  distinct(a.stages.slice(0,-1).map(s=>s.sha256));
  let page,wasmBytes;
  for(const s of a.stages){
    const b=['final','release'].includes(s.id)?source:art(s.id+'.wl');
    assert.deepEqual([s.sha256,s.bytes,s.lines],[digest(b),b.length,b.toString().trimEnd().split('\n').length]);
    const c=compile(path,{readFile:overlay({[path]:b.toString()}),portable:true,release:s.id==='release',verify:validate});
    assert.ok(c.proof.ok);
    assert.deepEqual(c.diags.json().map(d=>d.code),s.id==='first'?['W0310']:[]);
    const m=c.meta;
    assert.equal(!!m.rayDeep,s.id!=='direct');
    if(s.id!=='release')continue;
    assert.ok(m.rayMedia&&m.rayGradients&&m.cinema.rayEnvironment&&m.cinema.reflection===1);
    const water=m.materials.findIndex(t=>t.name==='Water'&&t.medium==='deep');
    assert.ok(water>=0&&m.rayDeform.displaced.includes(water));
    assert.deepEqual(Object.keys(m.keys).sort(),[...switches,'KeyH','KeyR','KeyC','Space'].sort());
    assert.ok(b.includes('place Sea with Water at translate(vec3(0.0))'));
    page=digest(webPage(c));
    wasmBytes=c.wasm.length;
  }
  const {note,...history}=a.author;
  assert.ok(note.length>0);
  assert.deepEqual(history,{directFirstCompile:true,mirrorFirstCompile:true,mirrorFirstRender:false,
    sourceCompileRepairs:0,renderRepairs:1,visualRevisions:6,browserTestRepairs:0,exportCheckRepairs:0});
  const last=a.stages.at(-1);
  assert.deepEqual(a.publish,{mode:'release',sourceSHA256:last.sha256,htmlSHA256:page,
    wasmBytes,proof:true,lines:last.lines,bytes:last.bytes,tokens:last.o200k_base});
  const preview=art('preview.png'),image=png(preview);
  assert.deepEqual([p.label,p.width,p.height,image.width,image.height],['岬灯',1280,720,1280,720]);
  assert.ok(p.local&&p.offline&&p.hidden&&p.release&&p.dynamic);
  assert.deepEqual([p.sourceSHA256,p.sourceBytes,p.htmlSHA256,p.previewSHA256,p.before],
    [last.sha256,last.bytes,page,digest(preview),digest(image.rgba)]);
  const actions=[...switches,'KeyH','drag','wheel'];
  assert.deepEqual(p.interactions.map(i=>i.action),actions);
  assert.deepEqual(p.interactions.map(i=>i.undo),[...switches,'KeyH','KeyC','reset']);
  distinct([p.before,...p.interactions.map(i=>i.after),p.motion.hash]);
  for(const i of [...p.interactions,p.motion])
    assert.ok(Number.isInteger(i.changed)&&i.changed>100&&i.changed<=p.width*p.height);
  for(const i of p.interactions)assert.deepEqual([i.restored,i.residual],[p.before,0]);
  return {page,wasmBytes,preview:p.previewSHA256,stages:ids.length,actions:actions.length};
}

function headland(){
  const [scene,action,target,play]=rows('art/checks','tests/breakwater.browser.test.mjs',4);
  assert.equal(scene.faces,12906);
  const g=scene.solar;
  const column=160+90/Math.tan(.70/2)*.256*Math.hypot(1,.096)/(1+.096*.061);
  assert.ok(Math.abs(column-g.column)<1e-10&&Math.abs(g.mean-column)<12&&g.peak>5);
  assert.ok(g.strong>80&&g.strong<=320*(174-76)&&g.near<=g.strong&&g.near/g.strong>.7);
  for(const [zone,min,size] of [[scene.foam,500,300*75],[scene.wind,5000,300*75],
    [scene.lighthouse,30,44*36],[action.local,50,99*58]]){
    assert.ok(Number.isInteger(zone.count)&&zone.count>min&&zone.count<=size&&zone.max>.015);
  }
  assert.deepEqual(scene.sky,{count:0,max:0});
  assert.deepEqual(scene.changes.map(c=>c.code),switches);
  for(const c of scene.changes)
    assert.ok(c.meanAbs>0&&c.meanAbs<=c.max&&c.max<=255&&c.pctOver16>0&&c.pctOver16<=100&&c.psnr>0);
  assert.equal(action.poses.length,2);
  assert.equal(play.hashes.length,1+switches.length);
  assert.equal(play.hashes[0],scene.initial);
  distinct([...play.hashes,play.resumed,action.noMirror,action.splash,action.wheel,...action.poses]);
  // The uncovered panel is uniformly blue in the 260x52 linear HDR crop.
  assert.equal(target.samples,(290-30)*(166-114));
  assert.equal(target.bottom,digest(JSON.stringify(Array(target.samples).fill([0,0,2]).flat())));
  distinct([target.wet,target.bottom]);
  return {faces:scene.faces,glints:g.strong,near:g.near,markerSamples:target.samples};
}

function composition(){
  const samples=rows('composition','tests/deep-composition.browser.test.mjs',14);
  const settings=[[0,0],[.5,.25],[.25,.5],[.5,.5],[1,0],[1,.25],[0,1]];
  const black=Buffer.alloc(320*180*4);
  for(let i=3;i<black.length;i+=4)black[i]=255;
  let n=0,max=0,sum=0,codes=0;
  for(const [j,r] of samples.entries()){
    const i=j%settings.length;
    assert.deepEqual([r.closed,r.glass,r.water],[j>=settings.length,...settings[i]]);
    hash(r.hash);
    assert.equal(r.n,320*180*3);
    assert.ok(0<=r.mean&&r.mean<=r.max&&r.max<.012&&0<=r.displayMean&&r.displayMean<.002);
    assert.ok(0<=r.hdrMean&&r.hdrMean<=r.hdrMax&&r.hdrMean<.0005&&r.hdrMax<.002);
    assert.ok(r.codes===0||r.codes===1);
    if(r.water>=r.glass){
      // All transmitted ranks are clear. The chosen colours are exactly
      // representable in RGBA16F, for either a finite or closed filter.
      assert.equal(r.hdrMax,0);
      assert.equal(r.hash,samples[i].hash);
      if(r.water===1)assert.equal(r.hash,digest(black));
    }else{
      const {x,y,k,code,q,ref,radiance}=r.where;
      assert.ok([x,y,k,code,q].every(Number.isInteger)&&x>=0&&x<320&&y>=0&&y<180&&k>=0&&k<3);
      const distance=Math.hypot(1,(x-159.5)/180,(y-89.5)/180);
      const trans=Math.exp(-distance*[.25,.75,1.5][k]);
      const expected=[.75,.5,.375][k]*(1-r.glass+(r.glass-r.water)*trans);
      assert.ok(Math.abs(expected-ref)<1e-12);
      assert.equal(Math.abs(radiance-ref),r.hdrMax);
      assert.equal(displayed(x,y,ref),q);
      assert.ok(Math.abs(code-q)<=r.codes);
    }
    n+=r.n;sum+=r.hdrMean*r.n;
    max=Math.max(max,r.hdrMax);codes=Math.max(codes,r.codes);
  }
  for(const start of [0,7]){
    const hashes=samples.slice(start,start+7).map(r=>r.hash);
    assert.equal(hashes[2],hashes[3]);
    distinct(hashes.filter((_,i)=>i!==3));
  }
  return {rows:samples.length,n,max,mean:sum/n,codes};
}

function experiments(){
  // The two independent ABBA/BAAB recordings use one reference build.
  // Compare every full-frame pair across both experiments at each size.
  const variance=varianceAudit(),{info}=terminalBuild(),result={};
  for(const h of [1080,2160]){
    const baseline=data('variance-'+h+'-1');
    const first=baseline.runs[0],shots=first.shots;
    assert.equal(shots.length,4);
    for(const k of ['rgba','hdr'])distinct(shots.map(s=>s[k]));
    assert.equal(info.source,baseline.info.source);
    assert.equal(info.reference,baseline.info.versions.separate.page);
    distinct([info.reference,info.candidate,baseline.info.versions.grouped.page]);
    const reports=[];
    let pairs=0;
    for(const kind of ['variance','terminal'])for(const round of [1,2]){
      const report=data(kind+'-'+h+'-'+round);
      assert.deepEqual(report.config,plan(h,round));
      assert.deepEqual(report.info,kind==='variance'?baseline.info:info);
      if(kind==='terminal')reports.push(report);
      for(const run of report.runs){
        assert.deepEqual(run.shots,shots);
        pairs+=run.shots.length;
        for(const g of run.groups)for(const key of ['bytes','triangles','adapter','browser'])
          assert.deepEqual(g[key],first.groups[0][key]);
      }
    }
    const {separate,grouped}=summarize(reports,8);
    result[h]={pairs,reference:info.reference,varianceRatio:variance[h].all.ratio,terminalRatio:grouped.fps/separate.fps};
  }
  return result;
}
console.log(JSON.stringify({scene:headland(),composition:composition(),experiments:experiments(),art:publication()},null,2));
