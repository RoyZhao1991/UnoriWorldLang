// Create a separate workspace per implementation. Never replace a trial.
import {fileURLToPath} from 'node:url';
import {dirname,join,resolve,relative} from 'node:path';
import {readFileSync,writeFileSync,mkdirSync,copyFileSync,existsSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const dir=dirname(fileURLToPath(import.meta.url)),root=resolve(dir,'../../..');
const frozen=JSON.parse(readFileSync(join(root,'evidence/optimization-24h/trials/manifest.json')));
const [id,lang,base]=process.argv.slice(2);
const record=frozen.records.find(t=>t.name.startsWith(id+'-'));
assert.ok(record&&['world','three'].includes(lang)&&base);
const path=resolve(base,id,lang);
assert.ok(!existsSync(path),'the requested workspace already exists');
function put(src,local){
  const key=relative(root,src);
  assert.equal(createHash('sha256').update(readFileSync(src)).digest('hex'),frozen.sha256[key]);
  copyFileSync(src,join(path,local));
}
mkdirSync(join(path,'work'),{recursive:true});
put(join(dir,'PROTOCOL.md'),'PROTOCOL.md');
put(join(dir,'briefs',record.name+'.md'),'BRIEF.md');
for(const name of readdirSync(join(root,frozen.input[lang])))put(join(root,frozen.input[lang],name),'work/'+name);
copyFileSync(join(dir,'stamp.mjs'),join(path,'stamp.mjs'));
writeFileSync(join(path,'trial.json'),JSON.stringify({task:record.name,lang,base:frozen.base,prepared:new Date().toISOString()}));
console.log(path);
