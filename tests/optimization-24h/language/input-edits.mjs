// Paired, authored transformations. No blind context or model-token claim.
// Each operation receives two matched starting points. Count actual changed
// lines including unchanged text on them, plus the initial migration itself.
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {root,sha,base} from './source.mjs';
import {files,migrate} from './input-source.mjs';
import {compile,defaultRead} from '../../../src/compile.mjs';
import {headless} from '../../../src/contracts.mjs';
import {instantiate} from '../../../wl.mjs';
const out=fileURLToPath(new URL('../../../evidence/optimization-24h/language/input-edits.json',import.meta.url));
const tokenizer=createRequire(import.meta.url)('js-tiktoken').getEncoding('o200k_base');
const tokens=s=>tokenizer.encode(s).length;
const {text,after,path}=migrate(files.find(f=>f.path==='examples/signal-gain/main.wl'));
const file=join(root,path);
const initial=[text,after];
function change(s,from,to){
  assert.equal(s.split(from).length,2,from);
  return s.replace(from,()=>to);
}
function addPort(s,merged,decl,properties){
  const line=s.match(/^input trim:.*$/m)[0];
  s=change(s,line,line+'\n'+decl+(merged?' with '+properties:''));
  if(merged)return s;
  const id=decl.match(/^input (\w+):/)[1],row=s.match(/^  controls:.*$/m)[0];
  return change(s,row,row.slice(0,-2)+',\n    '+id+':'+properties+'},');
}
function addReading(s,content){
  const row='      {id:"adjust",kind:"control",control:"trim"},';
  return change(s,row,row+'\n      '+content+',');
}
const editBounds=s=>change(s,'label:"全频增益",min:-3,max:3','label:"整体补偿",min:-6,max:6');
const task=(id,apply,before=initial)=>({id,before,after:before.map((s,i)=>apply(s,!!i))});
const meter=task('new-caption',(s,merged)=>addReading(s,merged?
  '{id:"readTrim",kind:"metric",path:"values.trim",label:"{values.trim.label}",unit:"{values.trim.unit}"}':
  '{id:"readTrim",kind:"metric",path:"values.trim",label:"全频增益",unit:" dB"}'));
const cases=[
  task('new-clock',(s,merged)=>addReading(addPort(s,merged,'input seconds:f32=0.0','{bind:"elapsed"}'),
    '{id:"progress",kind:"metric",label:"经过时间",path:"values.seconds",unit:"s"}')),
  task('new-live-input',(s,merged)=>{
    s=addPort(s,merged,'input reference:i32=0','{label:"参考电平",min:-3,max:3,unit:" dB"}');
    s=change(s,'output level:i32=0','output level:i32=0\noutput delta:i32=0');
    s=change(s,'level=trim+gain','level=trim+gain\n  delta=level-reference');
    return addReading(s,'{id:"comparison",kind:"control",control:"reference"},\n      {id:"delta",kind:"metric",path:"outputs.delta",label:"差额",unit:" dB"}');
  }),
  task('label-range',editBounds),
  task('label-range-initial',s=>change(editBounds(s),'input trim:i32=0','input trim:i32=1')),
  task('change-keys',s=>change(s,'@keys("ArrowUp","ArrowDown")','@keys("KeyI","KeyK")')),
  task('new-shortcut',s=>{
    s=change(s,'presentation {','on key "KeyN" down {gain=0}\npresentation {');
    return change(s,' 复位。',' 复位。N 清零当前增益。');
  }),
  meter,
  task('rename-with-caption',s=>s.replaceAll('label:"全频增益"','label:"整体补偿"'),meter.after)
];
const tmp=mkdtempSync(join(tmpdir(),'wl-control-cost-'));
function cost(before,after){
  writeFileSync(join(tmp,'before'),before);
  writeFileSync(join(tmp,'after'),after);
  const diff=spawnSync('git',['diff','--no-index','--minimal','--no-color','--no-ext-diff','--unified=0','--text','--','before','after'],
    {cwd:tmp,encoding:'utf8'});
  assert.equal(diff.status,1,diff.stderr);
  const old=before.split(/(?<=\n)/),now=after.split(/(?<=\n)/),ranges=[];
  let inserted='',removed='';
  for(const h of diff.stdout.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)){
    const a=+h[1],b=+h[3],del=+(h[2]??1),add=+(h[4]??1);
    if(del)removed+=old.slice(a-1,a-1+del).join('');
    if(add)inserted+=now.slice(b-1,b-1+add).join('');
    ranges.push({a,b,del,add});
  }
  return {before:tokens(before),full:tokens(after),added:tokens(inserted),deleted:tokens(removed),
    hunks:ranges.length,ranges,from:sha(before),to:sha(after)};
}
function resolved(spec){
  const view=structuredClone(spec);
  const n=view.chapters[0].nodes.find(n=>n.id==='readTrim');
  if(n)for(const key of ['label','unit']){
    const path='values.trim.'+key;
    if(n[key]==='{'+path+'}'){
      assert.equal(view.outputHints[path],view.controls.trim[key]);
      n[key]=view.outputHints[path];delete view.outputHints[path];
    }
  }
  return view;
}
function check([left,right]){
  const [a,b]=[left,right].map(text=>compile(file,{readFile:p=>p===file?text:defaultRead(p)}));
  assert.deepEqual(resolved(a.meta.presentation),resolved(b.meta.presentation));
  assert.equal(a.wgsl,b.wgsl);
  const stories=[a,b].map(headless);
  const keys=['KeyI','ArrowUp','ArrowRight','ArrowDown','KeyK','KeyN','Digit0'];
  const programs=[a,b].map(instantiate);
  for(const p of programs)p.init();
  for(let i=0;i<32;i++){
    const key=keys[i%keys.length];
    for(const p of programs){
      if(Object.hasOwn(p.meta.keys,key)){p.key(key,1);p.key(key,0);}
      p.tick();p.drain();
    }
    assert.equal(programs[0].hash(),programs[1].hash());
    for(const p of stories){
      const send=(op,args)=>assert.equal(p.story.send(op,args).status,'applied');
      if(i===0)send('resume');
      if(i===15)send('pause');
      if(i===18)send('resume');
      if(i%4===0)send('set',{changes:{trim:i%7-3,...(a.meta.presentation.controls.reference?{reference:i%3-1}:{})}});
      p.step(1);
    }
    assert.deepEqual(stories[0].story.api.state(),stories[1].story.api.state());
    const {values,outputs}=stories[0].story.api.state();
    if(values.reference!==undefined)assert.equal(outputs.delta,outputs.level-values.reference);
    if(values.seconds!==undefined)assert.equal(values.seconds,Math.fround(stories[0].story.clock().elapsed));
  }
  return {steps:32,keySteps:32};
}
try{
  const details=cases.map(({id,before,after})=>{
    const [separate,merged]=after.map((s,i)=>cost(before[i],s));
    console.log(id,...[separate,merged].map(v=>[v.full,v.added,v.deleted,v.hunks].join('/')));
    return {id,separate,merged,...check(after)};
  });
  const report={path,base,encoding:'o200k_base',modelTokens:null,independentTrials:false,
    migration:cost(...initial),details};
  if(process.argv.includes('--record'))writeFileSync(out,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  else assert.deepEqual(report,JSON.parse(readFileSync(out)));
}finally{rmSync(tmp,{recursive:true});}
