// Source cost only. Run count and repairs describe one authoring task,
// not optimizer experiments, hidden reasoning, or aggregate reliability.
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {ROOT} from '../../tests/util.mjs';
const dir=resolve(process.argv[2]??join(ROOT,'../qa/node_modules/js-tiktoken'));
const {version}=JSON.parse(readFileSync(join(dir,'package.json')));
const {getEncoding}=await import(pathToFileURL(join(dir,'dist/index.js')));
const encoding='o200k_base',enc=getEncoding(encoding);
const rows=['mirror-fold','mirror-disk'].map(name=>{
  const path='acceptance/07/'+name+'.wl',source=readFileSync(join(ROOT,path),'utf8');
  const program=source.split('\n').filter(l=>!l.trimStart().startsWith('//')).join('\n');
  return {path,source:createHash('sha256').update(source).digest('hex'),lines:source.trimEnd().split('\n').length,
    bytes:Buffer.byteLength(source),tokens:enc.encode(source).length,withoutCommentLines:enc.encode(program).length};
});
console.log(JSON.stringify({version,encoding,rows},null,2));
