// CPU edit loop only. Both sides reread the same imports. Alternate which
// policy checks the next small, valid change first within each block.
import {join} from 'node:path';
import {cpus,arch,release,platform} from 'node:os';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {ROOT} from '../../util.mjs';
import {defaultRead,createCheckSession} from '../../../src/compile.mjs';

const programs=[
  ['orbit-domains/world','swing:f32=0.48','swing:f32=0.49'],
  ['form-order','lastLift:f32=1.6','lastLift:f32=1.7'],
  ['signal-gain'],['heat-contact'],['equation-field']
];
const path=process.argv[2],pairs=Number(process.argv[3]??12);
assert.ok(path&&Number.isSafeInteger(pairs)&&pairs>0&&pairs%2===0);
const data={start:new Date().toISOString(),machine:[platform(),arch(),release(),cpus()[0].model,process.version],programs:[]};
for(const [dir,before,after] of programs){
  const main=join(ROOT,'examples',dir,'main.wl');
  const source=readFileSync(main,'utf8');
  const changes=before?[source,source.replace(before,after)]:
    [source,source+'\nfn added_probe(n:f32)->f32{return n*0.125}\n'];
  assert.notEqual(...changes);
  let text=source;
  const runners=[false,true].map(semantic=>createCheckSession(main,{semantic,readFile:p=>p===main?text:defaultRead(p)}));
  const program={dir,edit:before?[before,after]:'add helper',source:createHash('sha256').update(source).digest('hex'),rounds:[]};
  const step=(first,record)=>{
    const time=[],runs=[];
    for(const i of [first,1-first]){
      const start=performance.now();
      const d=runners[i]();
      time[i]=performance.now()-start;
      runs[i]=d;
    }
    assert.deepEqual(runs[0].list,runs[1].list);
    assert.equal(runs[1].errors.length,0);
    const {reused,checked}=runs[1].incremental.semantic;
    if(record)program.rounds.push({first,edited:text!==source,lexicalMs:time[0],semanticMs:time[1],reused,checked});
  };
  for(let r=0;r<8+pairs*2;r++){
    text=changes[r%2];
    step(((r>>1)^r)&1,r>=8);
  }
  data.programs.push(program);
  const median=values=>values.sort((a,b)=>a-b).slice(values.length/2-1,values.length/2+1).reduce((a,b)=>a+b)/2;
  const ms=k=>median(program.rounds.map(a=>a[k])).toFixed(3);
  console.log(dir,ms('lexicalMs'),ms('semanticMs'),median(program.rounds.map(r=>r.lexicalMs/r.semanticMs)).toFixed(3),
    program.rounds.filter(r=>r.semanticMs<r.lexicalMs).length+'/'+program.rounds.length);
}
data.end=new Date().toISOString();
writeFileSync(path,JSON.stringify(data,null,2)+'\n',{flag:'wx'});
