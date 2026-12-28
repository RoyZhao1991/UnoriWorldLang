// Controlled error injection only. No model sampling or cost extrapolation.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {ROOT} from '../../tests/util.mjs';
import {repair} from '../../src/repair.mjs';
const qa=resolve(process.argv[2]??join(ROOT,'../qa/node_modules/js-tiktoken'));
const {version}=JSON.parse(readFileSync(join(qa,'package.json')));
const {getEncoding}=await import(pathToFileURL(join(qa,'dist/index.js')));
const encoding='o200k_base',enc=getEncoding(encoding);
const size=s=>({sha:createHash('sha256').update(s).digest('hex'),lines:s.trimEnd().split('\n').length,
  bytes:Buffer.byteLength(s),tokens:enc.encode(s).length});
const rows=[];
for(const id of ['examples/focusing/main.wl','acceptance/07/mirror-fold.wl','acceptance/07/mirror-scatter.wl']){
  const temp=mkdtempSync(join(tmpdir(),'wl-typing-'));
  try{
    const entry=join(temp,'main.wl'),out=join(temp,'out.wl');
    const source=readFileSync(join(ROOT,id),'utf8');
    const input=source.replace(/(reflectionLayers|rayMediumDepth|raySunPaths|rayScatterSteps):(\d+)\b/g,'$1:$2.0');
    writeFileSync(entry,input);
    const result=repair(entry,out);
    assert.equal(result.status,'written');
    const actual=readFileSync(out,'utf8');
    assert.equal(actual,source);
    rows.push({id,changes:result.count,input:size(input),output:size(actual)});
  }finally{rmSync(temp,{recursive:true,force:true});}
}
console.log(JSON.stringify({version,encoding,rows},null,2));
