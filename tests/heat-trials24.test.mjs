import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from './util.mjs';
import {digest} from './scatter-beam.mjs';
import {sources,buildTrial,sweepTrial} from './heat-trials24.mjs';

test('both bundled Unori faces cover the original and edited labels',()=>{
  const dir=join(ROOT,'examples/heat-contact/fonts');
  for(const [face,weight] of [['B',500],['C',550]]){
    const data=JSON.parse(readFileSync(join(dir,'UnoriSans02-'+face+'.json'),'utf8'));
    assert.equal(data.weight,weight);
    assert.equal(data.postscriptName,'UnoriSans02-'+face);
    assert.equal(digest(readFileSync(join(dir,data.src))),data.woff2Sha256);
    for(const c of new Set(sources('extend').source+sources('reorder').source)){
      if(c>=' ')assert.ok(data.coverage.includes(c)&&data.glyphs[c],face+' '+c);
    }
  }
});

for(const variant of ['original','extend','reorder']){
  test('trial metadata, state matching and independent thermal balance / '+variant,()=>{
    const {source,manual,rows}=sources(variant);
    const a=buildTrial(source),b=buildTrial(manual);
    assert.deepEqual(a.meta.presentation,b.meta.presentation);
    assert.deepEqual(a.wasm,b.wasm);
    const buttons=a.meta.presentation.chapters[0].nodes.find(n=>n.id==='presets').nodes;
    assert.deepEqual(buttons.map(({id,label,changes})=>({id,label,changes})),rows);
    const summary=sweepTrial(a,rows);
    if(variant==='original')assert.deepEqual(sweepTrial(buildTrial(source,false),rows),summary);
  });
}
