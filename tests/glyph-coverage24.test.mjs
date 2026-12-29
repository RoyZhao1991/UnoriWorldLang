import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {fontMap} from '../src/font-map.mjs';
import {packageCoverage} from '../src/package-coverage.mjs';
import {glyphInspector,scalarCoverage} from '../runtime/glyphs.js';

const example=path=>fileURLToPath(new URL('../examples/'+path,import.meta.url));
const bytes=letter=>readFileSync(example('form-order/fonts/UnoriSans02-'+letter+'.woff2'));
const face=(weight,letter)=>({family:'Unori Sans 02',weight,src:'data:font/woff2;base64,'+bytes(letter).toString('base64')});

test('Unori subarrays read actual maps, reject incomplete data and invalid scalars',()=>{
  for(const letter of ['B','C']){
    const raw=bytes(letter);
    const buf=Buffer.concat([Buffer.alloc(17),raw,Buffer.alloc(2)]);
    const m=fontMap(new DataView(buf.buffer,buf.byteOffset+17,raw.length));
    assert.equal(m.status,'known');
    const {coverage}=JSON.parse(readFileSync(example('form-order/fonts/UnoriSans02-'+letter+'.json')));
    for(const c of coverage)assert.equal(m.has(c.codePointAt(0)),true,c);
    for(const c of '光合🫧')assert.equal(m.has(c.codePointAt(0)),false,c);
    for(const n of [-1,0xd800,NaN,1.5,0x110000])assert.equal(m.has(n),undefined);
    for(const end of [0,4,48,raw.length-1])assert.notEqual(fontMap(raw.subarray(0,end)).status,'known');
  }
  assert.equal(fontMap(Buffer.from('ttcf')).status,'unsupported');
  assert.equal(fontMap(null).status,'unknown');
  const tables=[{fmt:4,ranges:[[65,65]]},{fmt:12,ranges:[[0x20001,0x20001]]}];
  assert.equal(scalarCoverage(tables,65),undefined);
  assert.equal(scalarCoverage(tables,0x20001),true);
  assert.equal(scalarCoverage(tables,66),false);
});

test('Preserve selected weight and current binding even for contradictory declared subsets',()=>{
  const fonts=[face(500,'B'),{...face(550,'C'),coverage:'光'},{family:'Extra',coverage:'光'}];
  const data=packageCoverage(fonts);
  assert.deepEqual(data.ids,[0,0,1]);
  assert.doesNotMatch(JSON.stringify(data),/woff|Unori|base64/);
  const inspect=glyphInspector(fonts,data);
  const run={text:'形形光合',id:'words',family:'"Unori Sans 02", Extra',weight:'510',template:'{outputs.option.label}'};
  const [row]=inspect([run]);
  assert.deepEqual([row.faceWeight,row.kind,row.bindings],[550,'binding',['outputs.option.label']]);
  assert.deepEqual(row.glyphs.map(g=>g.status),['mapped','fallback','missing']);
  assert.deepEqual(row.glyphs.slice(0,2).map(g=>g.attempts[0].declared),[false,true]);
  const [again]=inspect([{...run,text:'形',weight:500}]);
  assert.equal(again.faceWeight,500);
  assert.equal(again.glyphs.length,1);
});

test('System fallback, unsupported weights and joined graphemes are never confirmed missing',()=>{
  const inspect=glyphInspector([{family:'Face, One',weight:400,coverage:'A'},
    {family:'Var',weight:'200 900',coverage:'A'}]);
  const run=(text,family='"Face, One"')=>({text,family});
  const [left,right,other,variable]=inspect([run('A'),run('\u0301👩‍💻\ufffd'),run('中','"Face, One", serif'),run('中','Var')]);
  assert.equal(left.glyphs[0].reason,'shaping-dependent');
  assert.deepEqual(right.glyphs.map(g=>g.status),['unknown','replacement']);
  assert.equal(other.glyphs[0].reason,'external-family');
  assert.equal(variable.glyphs[0].status,'unsupported');
});

test('Embed the diagnostic only with bundled fonts, leaving release metadata unchanged',()=>{
  for(const name of ['binary','form-order']){
    const c=compile(example(name+'/main.wl'),{release:true,portable:true,
      assetNotices:[readFileSync(example('form-order/fonts/OFL.txt'),'utf8')]});
    assert.deepEqual(c.diags.json(),[]);
    const before=JSON.stringify(c.meta);
    const html=webPage(c);
    assert.equal(JSON.stringify(c.meta),before);
    assert.equal(html.includes('function glyphInspector('),name==='form-order');
    assert.doesNotMatch(html,/glyphmaps:|glyphimport:|brotliDecompressSync|packageCoverage\(/);
    if(name==='form-order'){
      const value=html.match(/function embeddedGlyphMaps\(\)\{return (.*);\}/)[1];
      assert.deepEqual(JSON.parse(value),packageCoverage(c.meta.presentation.fonts));
    }
  }
});
