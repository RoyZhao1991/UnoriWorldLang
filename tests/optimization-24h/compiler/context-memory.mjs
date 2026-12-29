// Retained live data after GC. Separate Node processes prevent one strategy's
// caches and compilation feedback from warming up the other strategy.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {readFileSync,writeFileSync} from 'node:fs';
import {editSession} from '../../../src/edit-session.mjs';
import {defaultRead} from '../../../src/compile.mjs';
import {ROOT} from '../../util.mjs';
const tasks=[
  ['gauge','main.speed'],['signal-gain','main.trim'],['light-lab','main.angle'],
  ['orbit-domains/world','main.swing'],['shore-power','main.voltage'],
  ['form-order','main.lift'],['skerry','main.body'],['nightport','main.here']
];
const file=dir=>join(ROOT,'examples',dir,'main.wl');
const parse=()=>{global.gc();global.gc();return process.memoryUsage();};

if(process.argv[2]==='--child'){
  const [,name,flag]=process.argv.slice(2);
  const contextCache=flag==='true',query=tasks.find(t=>t[0]===name)[1];
  let units=0,readCount=0;
  const observe=f=>p=>{
    const data=f(p);
    readCount++; units+=data.byteLength??data.length;
    return data;
  };
  const create=()=>editSession(file(name),{semantic:true,contextCache,readFile:observe(defaultRead),
    readImage:observe(readFileSync),readAsset:observe(readFileSync)});
  const read=session=>{
    units=readCount=0;
    const d=session({context:query});
    assert.ok(d.context.ok,query+' '+JSON.stringify(d.context).slice(0,120));
    return {hit:!!d.incremental.contextReused,n:d.incremental.cachedChars};
  };
  function warm(){
    const session=create();
    for(let i=0;i<8;i++)read(session);
  }
  warm();
  const before=parse();
  const group=Array.from({length:4},create);
  const fill=()=>group.map(read);
  for(const d of fill())assert.equal(d.hit,false);
  const first=parse();
  const again=fill();
  for(const d of again)assert.equal(d.hit,contextCache&&units<=2_000_000&&readCount<=128);
  const repeat=parse();
  for(let i=0;i<10;i++)fill();
  const held=parse();
  for(const s of group)assert.deepEqual(s({}).errors,[]);
  const cleared=parse();
  for(const d of fill())assert.equal(d.hit,false);
  console.log(JSON.stringify({name,contextCache,chars:again[0].n,sessions:group.length,
    readCount,units,hit:again[0].hit,before,first,repeat,held,cleared}));
}else{
  const utc=new Date().toISOString(),results=[];
  for(const [name]of tasks){
    const pair=[false,true].map(flag=>JSON.parse(execFileSync(process.execPath,[
      '--expose-gc',fileURLToPath(import.meta.url),'--child',name,String(flag)],{encoding:'utf8'})));
    results.push(pair);
    const kib=v=>v.heapUsed+v.arrayBuffers;
    const delta=k=>pair.map(p=>Math.round((kib(p[k])-kib(p.before))/p.sessions/1024));
    console.log(name,pair[0].chars,delta('first'),delta('repeat'),delta('held'),delta('cleared'));
  }
  if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify({utc,node:process.version,results})+'\n',{flag:'wx'});
}
