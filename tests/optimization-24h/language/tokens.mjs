import {archive,base,sha,paths,source,declarations,stripped,candidate} from './source.mjs';
import {createRequire} from 'node:module';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const out=join(archive,'tokens.json'),write=process.argv.includes('--record');
const tokenizer=createRequire(import.meta.url)('js-tiktoken').getEncoding('o200k_base');
const tokens=s=>tokenizer.encode(s).length;
const corpus=write?paths().map(path=>({path})):JSON.parse(readFileSync(out)).files;
const files=[],seen=new Set();
for(const {path,original} of corpus){
  const s=source(path,original),ast=declarations(path,s),alt=stripped(s,ast);
  const digest=sha(s),kind=/^\/\/ Generated\b/i.test(s)?'generated':seen.has(digest)?'duplicate':'sample';
  seen.add(digest);
  const before=tokens(s),after=s===alt?before:tokens(alt);
  files.push({path,kind,original:digest,bytes:Buffer.byteLength(s),before,after,edits:ast.filter(candidate).length});
}
const data={base,encoding:'o200k_base',files};
if(write)writeFileSync(out,JSON.stringify(data,null,2)+'\n');
else assert.deepEqual(data,JSON.parse(readFileSync(out)));
for(const k of ['all','sample','generated','duplicate']){
  const f=files.filter(e=>k==='all'||e.kind===k);
  console.log(k,f.length,Object.fromEntries(['bytes','before','after','edits'].map(key=>[key,f.reduce((s,x)=>s+x[key],0)])));
}
