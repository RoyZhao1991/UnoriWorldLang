import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {compile,checkOnly,createCheckSession} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {simple,root,face,options,linked} from './vector-font.mjs';
import {pack} from './scene-routing/maps.mjs';

test('program font is a single binary snapshot of the supplied view in both builds',()=>{
  const bytes=face('B');
  const storage=Buffer.concat([Buffer.alloc(15),bytes,Buffer.alloc(27)]);
  const slice=new DataView(storage.buffer,storage.byteOffset+15,bytes.length);
  for(const release of [false,true]){
    let reads=0;
    const c=compile(root,{...options(simple,p=>{reads++;assert.match(p,/B\.woff2$/);return slice;}),release});
    assert.equal(reads,1);
    const mod=new WebAssembly.Module(c.wasm);
    const sections=WebAssembly.Module.customSections(mod,'world.font');
    assert.equal(sections.length,1);
    assert.deepEqual(Buffer.from(sections[0]),bytes);
    assert.deepEqual(c.meta.vectorFont,{bytes:bytes.length,format:'woff2',
      id:createHash('sha256').update(bytes).digest('hex')});
    assert.deepEqual(c.report.vectorFonts,[{entry:0,inherited:false,format:'woff2',bytes:bytes.length,
      status:'known',literalCharacters:7,formatted:false,missing:[],uncertain:[]}]);
    const html=webPage(c);
    assert.ok(!html.includes(root)&&!html.includes('data:font/woff2'));
    assert.match(html,/world\.font/);
    const plain=compile(root,{...options(simple.replace('font:"B.woff2"','')),release});
    assert.equal(plain.report.vectorFonts,undefined);
    assert.doesNotMatch(webPage(plain),/world\.font|new FontFace\(/);
    assert.deepEqual(WebAssembly.Module.customSections(new WebAssembly.Module(plain.wasm),'world.font'),[]);
  }
});

test('invalid declarations and a changed font report the source span without stale cache hits',()=>{
  for(const literal of ['7','""','"a.otf"','"/a.woff"','"https://example.org/a.woff2"','"a{2}.woff2"',
    '"a#b.woff2"','"a?b.woff2"','"a\\b.woff2"']){
    let reads=0;
    const d=checkOnly(root,options(simple.replace('"B.woff2"',literal),()=>{reads++;return face('B');}));
    const error=d.json().find(e=>e.code==='E0496');
    assert.equal(error?.line,1,literal);
    assert.equal(error.col,23,literal);
    assert.equal(reads,0);
  }
  let path;
  const braces=checkOnly(root,options(simple.replace('B.woff2','f{{1}}.woff2'),p=>{path=p;return face('B');}));
  assert.deepEqual(braces.errors,[]);
  assert.ok(path.endsWith('f{1}.woff2'));
  const zero=Buffer.alloc(48);
  zero.write('wOF2');zero.writeUInt32BE(zero.length,8);
  assert.equal(checkOnly(root,options(simple,()=>zero)).errors[0].code,'E0496');
  const double=checkOnly(root,options(simple.replace('font:', 'font:3,font:')));
  assert.ok(double.errors.some(e=>e.code==='E0202'));
  for(const data of [Buffer.alloc(48),Buffer.from('wOF2'),face('B').subarray(0,400),null]){
    assert.equal(checkOnly(root,options(simple,()=>data)).errors[0].code,'E0496');
  }
  let data=face('B');
  const session=createCheckSession(root,{...options(simple,()=>data),semantic:true});
  assert.deepEqual(session().errors,[]);
  data=Buffer.alloc(48);
  assert.equal(session().errors[0].code,'E0496');
  data=face('C');
  assert.deepEqual(session().errors,[]);
});

test('coverage includes both branch arms and nested label intervals, ignoring print and runtime values',()=>{
  const source=`program "Glyph" {font:"B.woff2"}
const a:[i32]=["A":0]
const b:[i32]=["A":0,"🦀":1]
on start { print("A"); print("🦀"); print("🎈") }
on view(_a){
  text(vec2(0.0),20.0,vec4(1.0),LEFT,"{a.labels[0]}")
  text(vec2(0.0),20.0,vec4(1.0),LEFT,"{b.labels[1]}")
  text(vec2(0.0),20.0,vec4(1.0),LEFT,if true {"{true?形:序}"} else {"龘{3}"})
}`;
  const [report]=compile(root,options(source)).report.vectorFonts;
  assert.deepEqual(report.missing,['🦀','龘']);
  assert.equal(report.literalCharacters,5);
  assert.equal(report.formatted,true);
});

test('only text reachable from view counts, including helpers shared with texture paint',()=>{
  const source=`use s from "std/stock"
program "Gauge" {font:"B.woff2"}
fn label(){text(vec2(8.0),16.0,vec4(1.0),LEFT,"A")}
fn unused(){text(vec2(0.0),12.0,vec4(1.0),LEFT,"🦀")}
texture Gauge[256,32] nearest {
  label()
  text(vec2(8.0),16.0,vec4(1.0),LEFT,"龘")
}
material Panel {
  surface(f){return Surface{normal:f.normal,albedo:sample2d(Gauge,f.uv).xyz}}
}
world {place s.Panel with Panel at translate(vec3(0.0))}
on view(_a){label();camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}}`;
  const [report]=compile(root,options(source)).report.vectorFonts;
  assert.deepEqual(report.missing,[]);
  assert.equal(report.literalCharacters,1);
});

test('linked entries inherit the root font or override it locally using one read per path',()=>{
  const entries=c=>c.report.vectorFonts.map(x=>[x.entry,x.inherited,x.bytes]);
  const b=face('B').length,c=face('C').length;
  const inherited=linked({second:null});
  assert.equal(inherited.meta.scenes.plan.vectorFont,true);
  assert.deepEqual(entries(inherited),[[0,false,b],[1,true,b]]);
  const childOnly=linked({first:null,release:true});
  assert.equal(childOnly.meta.vectorFont,undefined);
  assert.deepEqual(entries(childOnly),[[1,false,c]]);
  let reads=0;
  const repeated=linked({second:'B',readAsset(){reads++;return face('B');}});
  assert.deepEqual(entries(repeated),[[0,false,b],[1,false,b]]);
  assert.equal(reads,1);
  const alias=linked({second:'other',readAsset:()=>face('B')});
  for(const same of [repeated,alias]){
    assert.ok(Buffer.from(same.wasm).equals(Buffer.from(inherited.wasm)));
    assert.deepEqual([...pack(same,true).pages.keys()],[...pack(inherited,true).pages.keys()]);
  }
  assert.deepEqual(entries(linked()),[[0,false,b],[1,false,c]]);
});
