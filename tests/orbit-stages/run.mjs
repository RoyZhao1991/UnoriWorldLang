import assert from 'node:assert/strict';
import {mkdirSync,existsSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from '../util.mjs';
import {ids,fixture,visit,hash} from './build.mjs';
import {orders,audit,report} from './audit.mjs';

const [mode='--audit',dir=join(ROOT,'evidence/orbit-stages'),...widths]=process.argv.slice(2);
assert.ok(['--verify','--probe','--audit'].includes(mode));
for(const w of widths.length?widths.map(Number):[1920,3840]){
  assert.ok([1920,3840].includes(w));
  const f=await fixture(w);
  const path=kind=>join(dir,kind+'-'+w+'.json');
  const load=kind=>JSON.parse(readFileSync(path(kind)));
  const write=(kind,record)=>writeFileSync(path(kind),JSON.stringify(record)+'\n',{flag:'wx'});
  const collect=async(check,order)=>{
    const runs=[];
    for(const id of order){
      const r=await visit(f,id,check);
      runs.push(r);
      console.log(new Date().toISOString(),w,id,runs.length,order.length);
    }
    return {utc:new Date().toISOString(),header:f.header,runs};
  };
  if(mode==='--verify'){
    mkdirSync(dir,{recursive:true});assert.ok(!existsSync(path('quality')));
    const q=await collect(true,ids);
    audit(f,q);
    write('quality',q);
  }
  const quality=load('quality');
  audit(f,quality);
  if(mode==='--verify')continue;
  if(mode==='--probe')assert.ok(!existsSync(path('stages')));
  const data=mode==='--probe'?{...await collect(false,orders.flat()),quality:hash(quality)}:load('stages');
  const summary=report(f,data,quality);
  if(mode==='--probe')write('stages',data);
  console.log(JSON.stringify(summary));
}
