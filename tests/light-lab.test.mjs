import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from './util.mjs';
import {catalog} from '../src/catalog.mjs';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';

const path=join(ROOT,'examples/light-lab/main.wl');
test('discover native modeling and typography without shadowing the standard optics module',()=>{
  assert.equal(catalog('std/optics')[0].id,'std/optics');
  assert.equal(catalog('optics')[0].id,'std/optics');
  assert.equal(catalog('标注避让')[0].id,'std/labels');
  assert.ok(catalog('labels.row')[0].exports.some(d=>d.name==='row'));
  for(const term of ['@on_change','光学建模','reserveDigits','flow.keepUnits'])
    assert.equal(join(ROOT,catalog(term)[0].example),path);
});
test('a presentation requests a slab model without manually defining its optical map',()=>{
  const source=readFileSync(path,'utf8');
  assert.doesNotMatch(source,/@equation|\bfn pane|\bfn .*_transmission/);
  const results=[];
  for(const opt of [false,true]){
    const c=compile(path,{opt,portable:true,verify:validate});
    if(opt)assert.ok(c.proof.ok);
    assert.deepEqual(c.diags.json(),[]);
    assert.equal(c.report.opticalModels.length,1);
    assert.equal(c.report.onChange.length,1);
    assert.deepEqual(c.report.onChange[0].inputs,['main.angle']);
    assert.equal(c.report.onChange[0].snapshotBytes,8);
    assert.ok(c.report.onChange[0].writes.includes('main.passed'));
    assert.equal(c.report.opticalModels[0].model,'slab');
    assert.equal(c.report.equations[0].strategy,'affine');
    assert.deepEqual(c.report.presentation.chapters,['beam','distance','power']);
    const p=instantiate(c);p.init();const {api}=ports(p);
    let calls=1;
    const trace=[];
    let priorX=-Infinity;
    for(let angle=0;angle<=60;angle++){
      api.write({angle});p.tick();const a=api.read();
      assert.equal(a.status,0);assert.equal(a.revisions,++calls);
      const i=angle*Math.PI/180,j=Math.asin(Math.sin(i)/1.5);
      const offset=20*Math.tan(j),distance=offset+20*Math.tan(i);
      const reflect=(x,y)=>((x-y)/(x+y))**2;
      const s=reflect(Math.cos(i),1.5*Math.cos(j));
      const t=reflect(1.5*Math.cos(i),Math.cos(j));
      const transmission=((1-s)**2+(1-t)**2)/2;
      assert.ok(Math.abs(a.hit[0]-distance)<.00003);
      assert.ok(Math.abs(a.leave[0]-offset)<.00001);
      assert.ok(Math.abs(a.transmit-transmission)<.000002);
      assert.equal(a.passed,Math.round(1000*transmission));
      assert.equal(a.reflected+a.passed,1000);
      assert.equal(a.landing,Math.round(distance));
      p.view(0,1280,720);
      const {hud}=p.drain();
      const labels=hud.filter(t=>t.text);
      assert.deepEqual(labels.map(t=>t.text),['入射  '+angle+'°','出射面',Math.round(distance)+' mm']);
      for(let j=1;j<labels.length;j++)assert.ok(labels[j].at[1]-labels[j-1].at[1]>=31);
      const spot=hud.filter(t=>t.line)[2].line;
      assert.ok(spot[0]>priorX&&spot[0]<1280&&spot[1]<720);
      priorX=spot[0];
      p.tick();assert.deepEqual(api.read(),a);
      trace.push(a);
    }
    results.push(trace);
  }
  assert.deepEqual(results[0],results[1]);
});
