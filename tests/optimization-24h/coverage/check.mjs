import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,copyFileSync,cpSync} from 'node:fs';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {gunzipSync,gzipSync} from 'node:zlib';
import {root,dir,repo,load,patch,read,mixed,manifest,sha} from './support.mjs';
import {verifySnapshot,fingerprint} from '../glyph/integrated-source.mjs';

verifySnapshot(root,manifest);
const cwd=join(root,'probe');
cpSync(join(root,'next'),cwd,{recursive:true,errorOnExist:true,force:false});
execFileSync('git',['apply','--check',patch],{cwd});
execFileSync('git',['apply',patch],{cwd});
copyFileSync(join(repo,'tests/typography-flow.test.mjs'),join(cwd,'tests/typography-flow.test.mjs'));
execFileSync(process.execPath,['--test','--test-concurrency=1','tests/typography-flow.test.mjs'],{cwd,stdio:'inherit'});
const {compile}=await load('base/src/compile.mjs');
const {webPage:old}=await load('next/src/web.mjs');
const {webPage:page}=await load('probe/src/web.mjs');
const {packageCoverage}=await load('probe/src/package-coverage.mjs');
const {glyphInspector,scalarCoverage}=await load('probe/runtime/glyphs.js');
const {fontMap}=await load('probe/src/font-map.mjs');
const out={node:process.version,control:manifest.next,probe:fingerprint(cwd),patch:sha(readFileSync(patch)),
  maps:[],pages:[],observations:{},boundaries:{}};

// FontTools is an independent test oracle. The production parser and browser never import it.
const fontsDir=join(root,'base/examples/form-order/fonts');
const oracle=process.argv.includes('--oracle')?JSON.parse(execFileSync(process.env.WL_FONT_PYTHON??
  join(repo,'toolkits/fonts/.venv/bin/python'),[join(dir,'references.py'),fontsDir],
  {maxBuffer:8*1024*1024,env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}})):null;
for(const letter of ['B','C']){
  const name=join(fontsDir,'UnoriSans02-'+letter),metadata=JSON.parse(readFileSync(name+'.json'));
  const bytes=readFileSync(name+'.woff2'),ref=oracle?.[letter];
  const expected=Array.from(metadata.coverage,c=>c.codePointAt(0));
  assert.equal(expected.length,252);
  if(ref)assert.deepEqual(expected,ref.chars);
  const forms=ref?[bytes,Buffer.from(ref.ttf,'base64'),Buffer.from(ref.woff,'base64')]:[bytes];
  for(const raw of forms){
    const wrapped=Buffer.concat([Buffer.alloc(5),raw,Buffer.alloc(9)]);
    const parsed=fontMap(new DataView(wrapped.buffer,wrapped.byteOffset+5,raw.length));
    assert.equal(parsed.status,'known');
    for(const t of parsed.tables){
      const actual=t.ranges.flatMap(([a,b])=>Array.from({length:b-a+1},(_,i)=>a+i));
      assert.deepEqual(actual,expected);
    }
    for(const c of expected)assert.equal(parsed.has(c),true);
    for(const c of ['合','光','🫧'])assert.equal(parsed.has(c.codePointAt(0)),false);
    for(const c of [NaN,1.1,0xd800,-1,0x110000])assert.equal(parsed.has(c),undefined);
    assert.deepEqual(wrapped.subarray(5,-9),raw);
    for(const cut of [0,3,8,24,36,48,100,999])assert.notEqual(fontMap(raw.subarray(0,cut)).status,'known');
    out.maps.push({letter,weight:metadata.weight,format:parsed.format,glyphs:parsed.glyphs,
      scalars:expected.length,oracle:!!oracle,sha256:sha(raw)});
  }
}

// Minimal, inert table data used solely to exercise the index reader. It
// deliberately lacks outlines and is never installed, loaded or rendered.
const u16=(...args)=>{const x=Buffer.alloc(2*args.length);args.forEach((a,i)=>x.writeUInt16BE(a&65535,i*2));return x;};
const u32=(...args)=>{const x=Buffer.alloc(4*args.length);args.forEach((a,i)=>x.writeUInt32BE(a,i*4));return x;};
const concat=(...args)=>Buffer.concat(args);
const seq=(a,b,g)=>concat(u16(12,0),u32(28,0,1,a,b,g));
const bmp=concat(u16(4,38,0,4,4,1,0,67,65535,0,65,65535,2,1,4,0,1,0,3));
function sfnt(...tables){
  let p=4+8*tables.length;
  const entries=tables.map(t=>{
    const result=concat(u16(3,t.readUInt16BE(0)===4?1:10),u32(p));
    p+=t.length;return result;
  });
  const cmap=concat(u16(0,tables.length),...entries,...tables);
  return concat(u32(65536),u16(2,32,1,0),Buffer.from('maxp'),u32(0,44,6),Buffer.from('cmap'),
    u32(0,52,cmap.length),u32(0x5000),u16(20,0),cmap);
}
const two=sfnt(bmp,seq(0x20000,0x20002,0)),combined=fontMap(two);
assert.equal(combined.status,'known');
assert.equal(combined.has(0x20000),false);assert.equal(combined.has(0x20001),true);
assert.equal(combined.has(65),undefined);
const b=fontMap(sfnt(bmp));
assert.deepEqual([64,65,66,67,68].map(n=>b.has(n)),[false,true,false,true,false]);
assert.equal(fontMap(sfnt(seq(68,65,1))).status,'unknown');
assert.equal(fontMap(sfnt(seq(68,77,17))).status,'unknown');
assert.equal(fontMap(sfnt(u16(99))).status,'unsupported');
assert.equal(fontMap(Buffer.from('ttcf')).status,'unsupported');
assert.equal(fontMap(null).status,'unknown');
const narrow=sfnt(seq(65,65,1)),wide=sfnt(seq(66,66,1));

const program=(name,release,source)=>{
  const path=join(root,'base/examples',name,'main.wl');
  const opts={portable:true,release};
  if(name==='form-order')opts.assetNotices=[readFileSync(join(root,'base/examples',name,'fonts/OFL.txt'),'utf8')];
  if(source)opts.readFile=p=>p===path?source:readFileSync(p,'utf8');
  const c=compile(path,opts);
  assert.deepEqual(c.diags.json(),[]);
  const raw=sha(c.wasm),payload=sha(JSON.stringify(c.meta));
  const control=old(c),candidate=page(c);
  assert.equal(sha(c.wasm),raw);assert.equal(sha(JSON.stringify(c.meta)),payload);
  assert.equal(page(c),candidate);
  const fonts=c.meta.presentation?.fonts;
  if(!fonts?.length)assert.equal(sha(candidate),sha(control),name);
  if(fonts?.length){
    assert.ok(candidate.includes('function embeddedGlyphMaps()'),name);
    assert.ok(candidate.includes('function glyphInspector('),name);
    assert.ok(!candidate.includes('glyphmaps:')&&!candidate.includes('glyphimport:'),name);
    assert.ok(!candidate.includes('packageCoverage(')&&!candidate.includes('brotliDecompressSync'));
    const xml=candidate.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
    execFileSync(process.execPath,['--check','--input-type=module'],{input:xml});
    const packed=JSON.parse(candidate.match(/function embeddedGlyphMaps\(\)\{return (.*);\}/)[1]);
    assert.deepEqual(packed,packageCoverage(fonts));
    assert.deepEqual(packed.ids,[0,0]);
    assert.equal(packed.maps.length,1);assert.equal(packed.maps[0].status,'known');
    assert.equal(scalarCoverage(packed.maps[0].tables,'形'.codePointAt(0)),true);
    assert.equal(scalarCoverage(packed.maps[0].tables,'光'.codePointAt(0)),false);
  }
  out.pages.push({name,release,source:source&&sha(source),fonts:fonts?.length??0,
    before:Buffer.byteLength(control),after:Buffer.byteLength(candidate),
    extra:Buffer.byteLength(candidate)-Buffer.byteLength(control),wasm:raw,control:sha(control),candidate:sha(candidate)});
  return c;
};
for(const release of [false,true]){
  for(const name of ['binary','annual','beijing','callout','letter-laws','heat-paths','photon-type','optical-route','form-order'])program(name,release);
}
const before=read('../glyph/mixed.wl').toString();
for(const negative of [false,true]){
  const src=negative?before:before.replace('"光"','"温"').replace('"合"','"度"');
  const c=program('form-order',false,src);
  const fonts=c.meta.presentation.fonts,inspect=glyphInspector(fonts,packageCoverage(fonts));
  const file=negative?'mixed-missing':'mixed-proof';
  const data=JSON.parse(gunzipSync(mixed(file)));
  assert.equal(sha(src),data.source);
  const seen=new Map();
  for(const run of data.runs)for(const [i,row] of run.rows.entries())for(const key of ['letters','numbers']){
    const {text,face}=row[key],actual=run.types[i][key];
    const [report]=inspect([{text,family:'"Unori Sans 02"',weight:face,id:key,template:
      key==='letters'?'{outputs.option.label}':'{outputs.degree}'}]);
    assert.equal(report.kind,'binding');assert.equal(report.weight,Number(face));
    assert.equal(report.faceWeight,Number(face));assert.equal(report.bindings.length,1);
    assert.ok(report.glyphs.length>0&&actual.length>0);
    for(const g of report.glyphs){
      const ok=actual.every(f=>f.isCustomFont&&f.postScriptName==='UnoriSans02-'+(face==='500'?'B':'C'));
      assert.equal(g.status,ok?'mapped':'missing');
      seen.set(g.status,1+(seen.get(g.status)??0));
    }
  }
  assert.equal(seen.get('missing')??0,negative?72:0);
  out.observations[file]=Object.fromEntries(seen);
}
const font=(family,weight,coverage)=>({family,weight,coverage});
const run=(text,family='Primary',weight=400)=>({text,family,weight});
const inspect=glyphInspector([font('Primary',400,'A'),font('Primary',700,'B'),font('Fallback',400,'BC'),
  font('Face, Comma',400,'A'),font('D',400,'A'),font('D',400,'B'),font('Variable','200 900','AB')]);
function status(text,family,weight){return inspect([run(text,family,weight)])[0].glyphs.map(g=>g.status);}
assert.deepEqual(status('AB'),['mapped','missing']);
assert.deepEqual(status('AB','Primary',600),['missing','mapped']);
assert.deepEqual(status('AB','"Face, Comma", Fallback'),['mapped','fallback']);
assert.deepEqual(status('AB','Primary, system-ui'),['mapped','unknown']);
assert.deepEqual(status('AB','Variable'),['unsupported','unsupported']);
assert.deepEqual(status('AB','D'),['unknown','unknown']);
assert.deepEqual(status('Ａ','Primary'),['missing']);
assert.deepEqual(status('\ufffd','System'),['replacement']);
const clusters=['e\u0301','👨‍👧‍👧','क्','🇨🇳','✈️'];
for(const str of clusters){
  assert.deepEqual(status(str),['unknown']);
  const [head,...rest]=Array.from(str);
  const split=inspect([run(head),run(rest.join(''))]);
  assert.deepEqual(split.flatMap(x=>x.glyphs.map(g=>g.status)),['unknown']);
}
out.boundaries.shaping=clusters.length;out.boundaries.split=clusters.length;
assert.deepEqual(status('é'),['unknown']);
assert.equal(inspect([{...run('a'),transform:'uppercase'}])[0].glyphs[0].status,'unknown');
const changed=inspect([{...run('B'),template:'{values.code}'}])[0];
assert.equal(changed.kind,'binding');assert.deepEqual(changed.bindings,['values.code']);
assert.equal(changed.glyphs[0].status,'missing');
assert.equal(changed.glyphs[0].attempts[0].source,'declared');

// A declared subset is retained as evidence, but cannot overrule a contradictory cmap.
const src=raw=>'data:font/ttf;base64,'+raw.toString('base64');
const faces=[
  {family:'Sparse',coverage:'B',src:src(narrow)},
  {family:'Next',src:src(wide)},
  {family:'Collection',src:src(Buffer.from('ttcf'))},
  {family:'Empty',src:src(Buffer.alloc(0))},
  {family:'Ambiguous',src:src(two)}
];
const encoded=packageCoverage(faces);
const readFace=glyphInspector(faces,encoded);
const inspectFace=(family,text='AB')=>readFace([{family,weight:400,text}])[0].glyphs;
const sparse=inspectFace('Sparse');
assert.deepEqual(sparse.map(x=>x.status),['mapped','missing']);
assert.deepEqual(sparse.map(x=>x.attempts[0].declared),[false,true]);
assert.deepEqual(inspectFace('Sparse, Next').map(x=>x.status),['mapped','fallback']);
assert.deepEqual(inspectFace('Sparse, Collection').map(x=>x.status),['mapped','unsupported']);
assert.equal(inspectFace('Empty')[0].status,'unknown');
assert.equal(inspectFace('Ambiguous')[0].status,'unknown');
const long='A'.repeat(65536)+'B'+'A'.repeat(65536);
assert.deepEqual(inspectFace('Sparse',long).map(g=>g.c+g.status),['Amapped','Bmissing']);
out.boundaries.long=long.length;
const blocks=Array.from({length:4096},(_,i)=>({id:i,text:i===2049?'B':'A',family:'Sparse',template:i%2?'{values.live}':'A'}));
const groups=readFace(blocks);
assert.deepEqual(groups.filter(g=>g.glyphs[0].status==='missing').map(g=>[g.run,g.kind,g.bindings]),[[2049,'binding',['values.live']]]);
out.boundaries.runs=blocks.length;
// A valid but expensive map must decline without guessing missing characters.
const n=8193,many=Buffer.alloc(16+12*n);
many.writeUInt16BE(12);many.writeUInt32BE(many.length,4);many.writeUInt32BE(n,12);
for(let i=0;i<n;i++){
  const p=16+12*i;
  many.writeUInt32BE(2*i+65,p);many.writeUInt32BE(2*i+65,p+4);many.writeUInt32BE(1,p+8);
}
assert.deepEqual(packageCoverage([{src:src(sfnt(many))}]).maps,[{status:'unknown',reason:'inspection-budget'}]);
writeFileSync(join(root,'checks.json.gz'),gzipSync(JSON.stringify(out),{level:9}),{flag:'wx'});
console.log(out.observations,out.boundaries,out.maps.length,'file checks',out.pages.length,'packaging checks');
