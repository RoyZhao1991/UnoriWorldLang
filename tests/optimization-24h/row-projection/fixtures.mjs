// Only repository examples. Recording must opt in, and cannot overwrite a baseline.
import {readFileSync,writeFileSync} from 'node:fs';
import {strict as assert} from 'node:assert';

const root=new URL('../../../',import.meta.url);
export function work(name){
  return readFileSync(new URL('examples/'+name+'/main.wl',root),'utf8');
}
export function verify(name,report){
  const target=new URL('evidence/optimization-24h/row-projection/'+name+'.json',root);
  if(process.argv.includes('--record')){
    writeFileSync(target,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
    console.log('Recorded '+name);
    return;
  }
  assert.deepEqual(report,JSON.parse(readFileSync(target,'utf8')));
  console.log('Verified '+name);
}
