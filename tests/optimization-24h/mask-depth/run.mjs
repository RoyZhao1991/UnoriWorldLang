import {resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {collect} from './suite.mjs';
import {verify} from './audit.mjs';

const [option,...paths]=process.argv.slice(2);
const root=new URL('../../../',import.meta.url);
const directory=path=>pathToFileURL(resolve(path)+sep);
if(option==='--replay'){
  if(paths.length<2||paths.length>3)throw Error('expected --replay RELEASE_TREE CURRENT_TREE [CANDIDATE_TREE]');
  const [release,current,patched=root]=paths.map(directory);
  const rows=[];
  for(const [mode,compiler,host] of [
    ['release',release,release], ['current',current,current],
    ['patched',patched,patched], ['legacy',current,patched],
  ])for(const packed of [false,true]){
    rows.push(...await collect(mode,compiler,host,packed));
  }
  verify(rows);
  for(const row of rows)console.log(JSON.stringify(row));
}else{
  if((option&&option!=='--release')||paths.length)throw Error('expected --release or no argument');
  const packed=option==='--release';
  const rows=await collect('patched',root,root,packed);
  console.log(JSON.stringify(verify(rows,[packed],false)));
}
