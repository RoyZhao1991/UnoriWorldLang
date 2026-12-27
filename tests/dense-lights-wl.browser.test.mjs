import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch,diff,stats} from './browser.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {ROOT,overlay} from './util.mjs';

async function setup(t,contact){
  const file=join(ROOT,'acceptance/07/dense-lights.wl');
  const c=compile(file,{portable:true,readFile:overlay({[file]:s=>contact?s:s.replace('contact:1.0','contact:0.0')})});
  const dir=mkdtempSync(join(tmpdir(),'wl-dense-lights-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const html=join(dir,'index.html');
  writeFileSync(html,webPage(c));
  const b=await launch({width:192,height:108,developer:false});t.after(()=>b.close());
  const p=await b.page(pathToFileURL(html).href+'?manual=1&size=192x108');
  await p.ready(30000);
  const set=values=>p.ev('wl.io.write('+JSON.stringify({speed:0,...values})+');wl.step(1);wl.frame(0)');
  const sample=async values=>{await set(values);return p.pixels()};
  const info=()=>p.ev('wl.world.cinema.stats');
  const healthy=async()=>{
    assert.deepEqual([...p.errors(),...await p.ev('wl.renderer.errors')],[]);
    assert.equal(await p.ev('wl.trap'),null);
  };
  return {p,sample,set,info,healthy};
}

test('07.06 real GPU shades all 4096 authored lights and never treats 48 inline slots as the cluster limit',async t=>{
  const {p,sample,info,set,healthy}=await setup(t,false);
  const rows=[];
  await p.settle();
  for(const count of [47,48,49,95,4096]){
    const dense=await sample({count,folded:false,blocker:false}),s=await info();
    assert.equal(s.extraLights,count);
    assert.equal(s.peakCandidates,count);
    assert.equal(s.peakTile,Math.min(48,count));
    assert.equal(s.overflowEntries>0,count>48);
    assert.equal(s.droppedEntries,0);
    assert.ok(stats(dense).std>6);
    const reduced=await sample({folded:true}),delta=diff(dense,reduced);
    rows.push({count,peak:s.peakCandidates,inline:s.peakTile,overflow:s.overflowEntries,delta});
    assert.ok(delta.max<=1,JSON.stringify(rows.at(-1)));
  }
  t.diagnostic(JSON.stringify(rows));
  const staticBins=await info();
  await p.pixels();
  assert.equal((await info()).lightBins,staticBins.lightBins);
  assert.equal((await info()).lightUploads,staticBins.lightUploads);
  await assert.rejects(set({count:4097}),/cinema.lightCount 4097/);
  await assert.rejects(set({count:64,radius:0}),/positive radius/);
  await set({count:0,radius:1});
  assert.equal((await info()).peakCandidates,0);
  await healthy();
});

test('07.06 dense moving lights, visible contact blocker, offscreen source support and replay',async t=>{
  const {p,sample,info,healthy}=await setup(t,true);
  await p.settle();
  const dense=await sample({count:193,blocker:true}),s=await info();
  const folded=await sample({folded:true});
  assert.ok(s.peakCandidates>48&&s.overflowEntries>0&&s.droppedEntries===0);
  assert.ok(diff(dense,folded).max<=1);
  const shifted=await sample({folded:false,offset:.45});
  assert.ok(diff(shifted,dense).meanAbs>0);
  await p.ev('wl.world.snapshot().then(v=>{window.saved=v})');
  const moving=await sample({speed:15});
  assert.ok(diff(shifted,moving).meanAbs>0);
  await p.ev('wl.world.restore(window.saved);wl.frame(0)');
  assert.equal(diff(shifted,await p.pixels()).max,0);
  const dark=await sample({count:0,blocker:false});
  const edge=await sample({count:129,shift:2.5,radius:3.4});
  const compact=await sample({folded:true});
  const outside=await sample({folded:false,shift:12,radius:1.0});
  assert.ok(diff(edge,dark).max>0);
  assert.ok(diff(edge,compact).max<=1);
  assert.equal(diff(outside,dark).max,0);
  assert.equal((await info()).peakCandidates,0);
  t.diagnostic(JSON.stringify({s,edge:diff(edge,dark),moving:diff(shifted,moving),compact:diff(edge,compact)}));
  await healthy();
});

test('07.06 moving shadow is cast by a WL mesh beyond the screen edge',async t=>{
  const {harness}=await import('./compute-harness.mjs');
  const run=await harness(t);
  await run(new URL('../acceptance/07/offscreen-shadow.wl',import.meta.url),async p=>{
    const probe=values=>p.ev(`(async()=>{
      wl.io.write({move:false,...${JSON.stringify(values)}});await wl.step(1);
      const pixels=await wl.pixels(),red=y=>pixels[4*(y*320+160)];
      const s=wl.world.cinema.stats;
      return {center:red(90),top:red(45),tri:s.rayTriangles,draws:wl.stats().views[0].instances};
    })()`);
    const covered=await probe({}),up=await probe({height:.225}),open=await probe({enabled:false}),
      shifted=await probe({enabled:true,height:0,sourceY:.8}),outside=await probe({reach:1});
    t.diagnostic(JSON.stringify({covered,up,open,shifted,outside}));
    assert.equal(covered.tri,12);assert.equal(open.tri,0);
    assert.equal(covered.draws,1);
    assert.ok(covered.center<15&&covered.top>80);
    assert.ok(up.center>80&&up.top<15);
    assert.equal(up.center,open.center);
    assert.ok(shifted.center>80&&outside.center<15);
    assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
  });
});
