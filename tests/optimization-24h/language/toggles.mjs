// The existing @keys primitive replaces a specific shape of authored code.
// No production changes. Selection by file below is only for differential tests.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {compile,defaultRead} from '../../../src/compile.mjs';
import {instantiate} from '../../../wl.mjs';
import {archive,root,declarations,source,stripped} from './source.mjs';

function promote(path,s){
  const ds=declarations(path,s),bindings=[],edits=[];
  const handlers=ds.filter(d=>d.k==='on'&&d.name==='key');
  const pause=ds.find(d=>d.k==='universe')?.value?.pauseKey;
  if(ds.some(d=>d.k==='presentation')||!ds.some(d=>d.k==='program'))return;
  for(const d of handlers){
    const stmt=d.body.body[0];
    if(d.sub!=='down'||d.arg===pause||handlers.some(e=>e!==d&&e.arg===d.arg)||d.body.body.length!==1)continue;
    if(stmt.k!=='assign'||stmt.op!=='='||stmt.target.k!=='name'||stmt.e.k!=='un'||stmt.e.op!=='!'||
       stmt.e.a.k!=='name'||stmt.target.name!==stmt.e.a.name)continue;
    const decl=ds.find(z=>z.k==='state'&&!z.port&&z.name===stmt.target.name&&z.e.k==='bool'&&!z.domainAttrs&&!z.pub);
    if(!decl||Object.keys(decl.attrs).length||Object.keys(d.attrs).length)continue;
    const a=s.lastIndexOf('\n',d.sp[1]-1)+1,b=d.body.sp[2];
    if(s.slice(a,d.sp[1]).trim()||s[b]!=='\n'||s.slice(a,b).includes('//'))continue;
    bindings.push({code:d.arg,name:decl.name,start:decl.sp[1],a,b});
  }
  const unique=bindings.filter(x=>!bindings.some(y=>y!==x&&y.name===x.name));
  if(!unique.length)return;
  for(const {code,start,a,b} of unique)edits.push([start,start,'@keys("'+code+'") '],[a,b+1,'']);
  let alt=s;
  for(const [a,b,replacement] of edits.sort((a,b)=>b[0]-a[0]))alt=alt.slice(0,a)+replacement+alt.slice(b);
  declarations(path,alt);
  return {alt,codes:unique.map(b=>b.code)};
}
function compare(path,s,{alt,codes}){
  const file=join(root,path);
  const build=main=>instantiate(compile(file,{portable:true,readFile:p=>p===file?main:defaultRead(p)}));
  const a=build(s),b=build(alt),keys=p=>Object.keys(p.meta.keys).sort();
  assert.deepEqual(keys(a),keys(b));
  assert.deepEqual(a.meta.state,b.meta.state);
  a.init();b.init();assert.equal(a.hash(),b.hash());
  for(let i=0;i<32;i++){
    for(const p of [a,b]){
      const key=codes[i%codes.length];
      p.key(key,1);p.key(key,1);p.tick();p.view((i%4)/4);p.key(key,0);
    }
    assert.equal(a.hash(),b.hash(),path+' step '+i);
    assert.deepEqual(a.drain(),b.drain());
  }
}
const out=join(archive,'toggles.json'),tokenizer=createRequire(import.meta.url)('js-tiktoken').getEncoding('o200k_base');
const targets=['lattice','equation-field','gyre','orbit-domains/world','optical-model','orbits'];
const files=[];
for(const row of JSON.parse(readFileSync(join(archive,'tokens.json'))).files){
  if(row.kind!=='sample')continue;
  const original=source(row.path,row.original),s=stripped(original,declarations(row.path,original));
  const change=promote(row.path,s);
  if(!change)continue;
  const checked=targets.some(t=>row.path==='examples/'+t+'/main.wl');
  if(checked)compare(row.path,s,change);
  files.push({path:row.path,bindings:change.codes.length,before:row.after,after:tokenizer.encode(change.alt).length,steps:checked?32:0});
}
assert.equal(files.filter(r=>r.steps).length,targets.length);
if(process.argv.includes('--record'))writeFileSync(out,JSON.stringify(files,null,2)+'\n');
else assert.deepEqual(files,JSON.parse(readFileSync(out)));
for(const list of [files,files.filter(f=>f.steps)])
  console.log(list.length,...['bindings','before','after','steps'].map(k=>list.reduce((n,f)=>n+f[k],0)));
