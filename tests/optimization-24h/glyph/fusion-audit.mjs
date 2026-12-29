// Keep three references distinct: original language runtime, contemporary
// page generator with conditional face kernels, and candidate on that tree.
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {read} from './pack.mjs';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const prior=resolve(fileURLToPath(new URL('../../../evidence/optimization-24h/glyph/',import.meta.url)));
const dir=resolve(process.env.WL_GLYPH_LOGS??join(prior,'fusion'));
const initial=read(join(prior,'digits/quality.json.gz'));
const original=read(join(dir,'reference.json.gz')),paired=read(join(dir,'quality.json.gz'));
const text=readFileSync(new URL('./mixed.wl',import.meta.url),'utf8');
const studio=read(join(dir,'scene.json.gz')),first=read(join(prior,'face/final/scene.json.gz'));
for(const key of ['wasm','source','fonts']){
  assert.deepEqual(original.meta[key],initial.meta[key]);
  assert.deepEqual(paired.meta[key],initial.meta[key]);
  assert.deepEqual(studio[key],first[key]);
}
assert.deepEqual(original.meta.files.base,initial.meta.files.base);
assert.deepEqual(original.meta.files.next,paired.meta.files.next);
assert.notDeepEqual(original.meta.files.base,paired.meta.files.base);
assert.deepEqual(original.differences,[]);
assert.deepEqual(paired.differences,[]);
assert.equal(original.runs.length,10);
assert.equal(paired.runs.length,10);
for(const r of paired.runs){
  const match=d=>d.runs.find(x=>x.width===r.width&&x.id===r.id&&x.mode===r.mode);
  assert.deepEqual(r.frames,match(initial).frames);
  assert.deepEqual(r.frames,match(original).frames);
  assert.deepEqual(r.info.memory,match(original).info.memory);
  assert.deepEqual(r.info.adapter,match(original).info.adapter);
}
for(const r of studio.runs){
  const ref=first.runs.find(x=>x.mode==='base'&&x.width===r.width);
  assert.deepEqual(r.rows.map(x=>x.row),ref.rows.map(x=>x.row));
  assert.deepEqual(r.types,ref.types);
}
for(const file of ['mixed-proof','mixed-missing']){
  const table=read(join(dir,file+'.json.gz'));
  const covered=file==='mixed-proof';
  assert.deepEqual(table.missing,covered?[]:['光','合']);
  assert.equal(table.labels,covered?'形序温热流度':'形序光热流合');
  const source=covered?text.replace('"光"','"温"').replace('"合"','"度"'):text;
  assert.equal(table.source,createHash('sha256').update(source).digest('hex'));
  assert.equal(table.meta.length,6);
  for(const scene of ['mixed','single']){
    const entries=table.meta.filter(e=>e.scene===scene);
    assert.deepEqual(entries.map(e=>e.id),['base','control','next']);
    assert.equal(new Set(entries.map(e=>e.wasm)).size,1);
    for(const row of entries){
      if(scene==='mixed'&&row.id!=='base'){
        assert.deepEqual(row.routes,[[0,1],null]);assert.match(row.kernel,/^[0-9a-f]{64}$/);
        assert.equal(row.kernel,entries[1].kernel);
      }else{
        assert.equal(row.kernel,null);assert.equal(row.routes,undefined);
      }
      if(scene==='single'){
        assert.equal(row.wasm,paired.meta.wasm);
        const file=row.id==='base'?original.meta.files.base:row.id==='control'?paired.meta.files.base:paired.meta.files.next;
        assert.equal(row.html,file.sha256);
      }
    }
  }
  assert.equal(table.runs.length,8);
  assert.equal(table.actions.length,23);
  assert.deepEqual(table.fonts,paired.meta.fonts);
  const results=[];
  let n=0;const unavailable=new Map();
  for(const width of [1920,3840])for(const id of ['base','control','next','blocked']){
    const run=table.runs.find(r=>r.id===id&&r.width===width);
    const ref=table.runs.find(r=>r.id==='base'&&r.width===width);
    assert.deepEqual(run.rows,ref.rows);
    assert.deepEqual(run.types,ref.types);
    assert.equal(run.info.adapter.fallback,false);assert.deepEqual(run.info.issue,[]);
    assert.equal(run.rows.length,table.actions.length);
    assert.equal(run.info.memory.fieldBytes,2*768**2*16);
    for(const [i,row] of run.rows.entries()){
      assert.equal(row.action,table.actions[i]);assert.equal(row.samples,4);
      assert.equal(row.width,width);assert.equal(row.height,width*9/16);
      assert.ok(row.coverage>0);
      assert.equal(row.draw.dynamic,2*12288);
      assert.equal(row.letters.text,table.labels[row.option]);
      assert.equal(row.letters.face,row.chapter==='first'?'500':'550');
      assert.equal(row.numbers.face,'550');
      for(const key of ['letters','numbers']){
        const fonts=run.types[i][key],name=row[key].face==='500'?'UnoriSans02-B':'UnoriSans02-C';
        assert.ok(fonts.length>0&&fonts.every(f=>f.glyphCount>0));
        const fallback=table.missing.includes(row[key].text);
        assert.equal(fonts.every(f=>f.isCustomFont&&f.postScriptName===name),!fallback,
          key+' '+row[key].text+' '+JSON.stringify(fonts));
        if(fallback){
          const letter=row[key].text;
          if(!unavailable.has(letter))unavailable.set(letter,new Map());
          const names=unavailable.get(letter),weight=row[key].face;
          const actual=fonts.map(x=>x.postScriptName);
          if(names.has(weight))assert.deepEqual(actual,names.get(weight));
          names.set(weight,actual);
        }
      }
      assert.equal(row.numbers.text,String(row.degree));
      assert.equal(row.degree,row.option+24);
      for(const digest of [row.hdr,row.rgba,...[row.letters,row.numbers].flatMap(s=>[s.points,s.profile,s.grid])])
        assert.match(digest,/^[0-9a-f]{64}$/);
      if(id!=='base')n++;
    }
    const [[letterReady,letterHit],[numericReady,numericHit]]=run.stats.at(-1);
    if(id==='blocked')assert.equal(letterReady+numericReady,0);
    results.push({width,id,letterReady,letterHit,numericReady,numericHit});
  }
  assert.deepEqual([...unavailable.keys()].sort(),table.missing.slice().sort());
  for(const weights of unavailable.values())assert.deepEqual([...weights.keys()].sort(),['500','550']);
  const fallback=Object.fromEntries([...unavailable].map(([k,v])=>[k,Object.fromEntries(v)]));
  console.log({file,dynamicComparisons:n,fallback:JSON.stringify(fallback)});
  console.table(results);
}
