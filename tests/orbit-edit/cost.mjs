import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {here,live,save,worldRoot,revised} from './common.mjs';
const tokenizer=createRequire(import.meta.url)('js-tiktoken').getEncoding('o200k_base');
const root={base:join(here,'base'),first:join(here,'first'),final:live};
const cost=s=>({bytes:Buffer.byteLength(s),lines:s?(s.endsWith('\n')?0:1)+s.split('\n').length-1:0,
  nonblank:s.split('\n').filter(t=>t.trim()).length,tokens:tokenizer.encode(s).length});
function measure(path){
  const bytes=readFileSync(path);
  return {...cost(bytes.toString()),sha256:createHash('sha256').update(bytes).digest('hex')};
}
function delta(a,b){
  const {stdout,status}=spawnSync('git',['diff','--no-index','--no-color','--no-ext-diff','--minimal','--unified=0',a,b],{encoding:'utf8'});
  assert.ok(status===0||status===1);
  let hunk=false;
  const added=[],removed=[];
  for(const line of stdout.split('\n')){
    if(line.startsWith('@@'))hunk=true;
    else if(hunk&&line.startsWith('+'))added.push(line.slice(1)+'\n');
    else if(hunk&&line.startsWith('-'))removed.push(line.slice(1)+'\n');
    else if(hunk&&line.startsWith('\\'))throw Error('unterminated line in '+b);
  }
  return {added:cost(added.join('')),removed:cost(removed.join(''))};
}
const totals=list=>Object.fromEntries(Object.keys(cost('')).map(k=>[k,list.reduce((v,f)=>v+f[k],0)]));
function account(id){
  const paths=Object.fromEntries(Object.entries(root).map(([key,dir])=>[key,join(id==="world"?worldRoot(dir):dir,id)]));
  const files=readdirSync(paths.base).sort(),records={},changed=[];
  for(const path of Object.values(paths))assert.deepEqual(readdirSync(path).sort(),files);
  for(const name of files){
    const f=key=>join(paths[key],name);
    const record=records[name]={base:measure(f('base')),first:measure(f('first')),final:measure(f('final')),...delta(f('base'),f('final'))};
    if(record.added.lines||record.removed.lines)changed.push(name);
  }
  const out={files:files.length,changed};
  for(const key of ['base','first','final','added','removed'])out[key]=totals(Object.values(records).map(r=>r[key]));
  return {...out,netTokens:out.final.tokens-out.base.tokens,records};
}
const world=account('world'),three=account('three');
const result={encoding:'o200k_base',method:'sum per file, git diff --no-index --minimal -U0',world,three,
  savings:{added:1-world.added.tokens/three.added.tokens,net:1-world.netTokens/three.netTokens,full:1-world.final.tokens/three.final.tokens}};
save(revised?'revised-cost':'cost',result);
for(const {records,...v} of [world,three])console.log(v);
console.log(result.savings);
