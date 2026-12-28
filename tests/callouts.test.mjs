import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {compile} from '../src/compile.mjs';
import {webPage,calloutKernel} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT,diagnose,mem,src} from './util.mjs';

const source=readFileSync(join(ROOT,'tests/callouts.wl'),'utf8');

test('callouts resolve typed anchors, group bounds and identity at compile time',()=>{
  const p=compile(mem,{...src(source),portable:true,verify:validate});
  assert.deepEqual(p.diags.json(),[]);
  assert.equal(p.proof.ok,true);
  const s=p.meta.presentation;
  assert.equal(s.hasCallouts,true);
  assert.deepEqual(s.chapters[0].callouts.east,{bounds:'outputs.band',side:'right',gap:8});
  assert.match(webPage(p),/createCallouts/);
  const edits=[
    ['"outputs.point"','"outputs.reading"',/pin.at .*vec2/],
    ['"outputs.point"','[1.1,0.1]',/pin.at .*normalized/],
    ['"outputs.band"','"outputs.point"',/bounds .*vec4/],
    ['"outputs.band"','[0.9,0.0,0.2,0.4]',/bounds .*inside/],
    ['side:"right"','side:"east"',/east.side /],
    ['gap:8','gap:-1',/east.gap /],
    ['gap:8','gap:8,lower:3',/east.lower /],
    ['group:"east"','group:"unknown"',/pin.group .*unknown/],
    ['group:"east"','group:"east",px:4',/pin.px /],
    ['key:"up",chart:"bars"','chart:"bars"',/pin.chart /],
    ['chart:"bars"','chart:"station"',/pin.chart /],
    ['chart:"bars"','chart:"leftOne"',/pin.chart /],
    ['kind:"label",pin','kind:"label",position:[1,2],pin',/pin .*top-level/],
    ['kind:"label",pin','kind:"label",vertical:true,pin',/pin .*top-level/],
    ['id:"leftTwo"',Array.from({length:15},(_,i)=>
      'id:"more'+i+'",kind:"text",pin:{group:"west",at:[0.70,0.54]},text:"m"},{').join('')+'id:"leftTwo"',/pin.group .*16/],
  ];
  for(const [a,b,re] of edits){
    const d=diagnose(source.replace(a,b));
    assert.ok(d.some(x=>x.code==='E0270'&&re.test(x.message)),JSON.stringify(d));
  }
});

test('only the std/labels algorithm is shipped, with a checked standalone ABI',()=>{
  let checked=false;
  const module=new WebAssembly.Module(calloutKernel((before,after)=>{
    checked=true;
    return validate(before,after);
  }));
  assert.ok(checked);
  assert.deepEqual(WebAssembly.Module.imports(module),[]);
  const {layout}=new WebAssembly.Instance(module).exports;
  const run=h=>layout(50,50,50,...Array(13).fill(0),20,10,25,...Array(13).fill(0),3,0,h,8);
  const r=run(100);
  assert.equal(r[16],0);
  // At the unconstrained optimum the offsets sum to zero. Both gaps bind.
  assert.ok(Math.abs(r[0]+r[1]+r[2]-150)<1e-4);
  assert.ok(Math.abs(r[1]-r[0]-23)<1e-4);
  assert.ok(Math.abs(r[2]-r[1]-25.5)<1e-4);
  assert.deepEqual(run(50).slice(16),[1,21]);
});

test('pages without callouts keep the solver, DOM pass and style out of their payload',()=>{
  const plain='presentation {version:1,chapters:[{id:"a",title:"hi",nodes:[{kind:"text",id:"x",text:"示例",flow:{keepUnits:true}}]}]}';
  for(const release of [false,true]){
    const p=compile(mem,{...src(plain),portable:true,release});
    assert.deepEqual(p.diags.json(),[]);
    assert.equal(p.meta.presentation.hasCallouts,undefined);
    assert.doesNotMatch(webPage(p),/callouts:|createCallouts|labelProgram|callout-group|CALLOUT_NO_SPACE/);
  }
});
