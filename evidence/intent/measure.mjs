// Run from the language tree. The tokenizer is a QA tool, never a compiler dependency.
// node evidence/intent/measure.mjs ../qa/node_modules/js-tiktoken > work.json
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {base,digest,read,toolchain} from '../../tests/architecture-build.mjs';
import {ROOT,overlay} from '../../tests/util.mjs';
import {instantiate} from '../../wl.mjs';

const qa=resolve(process.argv[2]??join(ROOT,'../qa/node_modules/js-tiktoken'));
const {version}=JSON.parse(readFileSync(join(qa,'package.json')));
const {getEncoding}=await import(pathToFileURL(join(qa,'dist/index.js')));
const encoding='o200k_base',enc=getEncoding(encoding);
function size(text){
  return {lines:text.trimEnd().split('\n').length,bytes:Buffer.byteLength(text),tokens:enc.encode(text).length};
}
function source(text){
  const [declaration]=text.match(/cinema \{[^}]+\}/);
  return {sha256:digest(text),...size(text),cinema:{declaration,...size(declaration)}};
}
function run(c){
  const p=instantiate(c),frames=[];
  p.init();
  for(let tick=1;tick<=4;tick++){
    p.tick();
    p.view(0,1920,1080);
    frames.push(digest(p.i32));
  }
  return frames;
}
const compiler=await toolchain(),archive=read('compiled');
assert.equal(base,archive.base);
const records={};
for(const name of ['breakwater','lattice','orbits','veil','lantern']){
  const file='examples/'+name+'/main.wl',entry=join(ROOT,file);
  const original=readFileSync(entry,'utf8');
  const first=original.replace(/reflection:1\.0,rayMaterials:true,(?:rayMedia:true,)?/,'reflection:"scene",');
  assert.notEqual(original,first);
  const sample=name==='breakwater'?'examples/breakwater-intent/main.wl':null;
  if(sample)assert.equal(readFileSync(join(ROOT,sample),'utf8'),first);
  const versions={original:source(original),firstEdit:source(first)};
  const builds={};
  for(const release of [false,true]){
    const mode=release?'release':'debug';
    const a=compiler.build(file,release);
    const b=sample?compiler.build(sample,release):
      compiler.build(file,release,{readFile:overlay({[entry]:first})});
    assert.deepEqual(a.info,archive.records[file][mode]);
    assert.deepEqual(a.c.diags.json(),[]);
    assert.deepEqual(b.c.diags.json(),[]);
    assert.ok(a.c.proof.ok&&b.c.proof.ok);
    assert.equal(a.c.wgsl,b.c.wgsl);
    assert.deepEqual(a.c.meta,b.c.meta);
    assert.ok(Buffer.from(a.c.wasm).equals(b.c.wasm));
    assert.ok(a.page===b.page);
    const {source:oldHash,...artifact}=a.info;
    assert.equal(oldHash,versions.original.sha256);
    // The toolchain records the on-disk source. For an in-memory edit,
    // versions.firstEdit above records the source actually passed to check.
    const {source:diskHash,...compact}=b.info;
    assert.equal(diskHash,sample?versions.firstEdit.sha256:oldHash);
    assert.deepEqual(compact,artifact);
    const frames=run(a.c);
    assert.deepEqual(run(b.c),frames);
    const {codeBytes,wasmBytes,memoryBytes,vertices,trianglesLod0,bvhNodes}=a.c.report;
    builds[mode]={artifact,codeBytes,wasmBytes,memoryBytes,vertices,trianglesLod0,bvhNodes,
      cinema:a.c.meta.cinema,verified:true,diagnostics:[],linearMemorySHA256:frames};
  }
  // Both forms compiled and matched on the first replacement above. A
  // subsequent failed replay aborts here instead of fabricating a retry.
  records[name]={file,sample,versions,edits:1,firstEditAccepted:true,repairRounds:0,builds};
}
function total(key){
  const a=Object.values(records).map(o=>o.versions[key]);
  const sum=(items,k)=>items.reduce((n,r)=>n+r[k],0);
  const counts=items=>Object.fromEntries(['lines','bytes','tokens'].map(k=>[k,sum(items,k)]));
  return {...counts(a),cinema:counts(a.map(x=>x.cinema))};
}
console.log(JSON.stringify({base,node:process.version,tokenizer:{name:'js-tiktoken',version,encoding},
  scope:'One deterministic migration of each existing work. No new-work generation, model billing, GPU or elapsed-time measurement.',
  comparison:'All reported artifacts and four CPU linear-memory digests per mode are common to both versions. Old artifact hashes are checked against evidence/architecture/compiled.json.',
  execution:'init, four pairs of tick and view(0,1920,1080). GPU stages compiled only.',
  totals:{original:total('original'),firstEdit:total('firstEdit')},records},null,2));
