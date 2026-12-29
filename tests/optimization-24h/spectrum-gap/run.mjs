// This experiment is diagnostic. Never aggregate it with uninstrumented
// application benchmarks. The browser requires an explicit record command.
import assert from 'node:assert/strict';
import {readFileSync,existsSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
const legacy=process.env.GAP_ANCHOR==='empty';
const {modes,install,measure}=await import(legacy?'./empty-marker.mjs':'./measure.mjs');
import {validate} from './analysis.mjs';
import {dir,both,gate} from './gate.mjs';
const [action='plan',suite='survey',width='1920',cycles='1',tag=suite]=process.argv.slice(2);
const w=Number(width),n=Number(cycles);
assert.ok(['plan','record','audit'].includes(action));
assert.ok(/^[a-z0-9-]+$/.test(tag)&&[1920,3840].includes(w)&&Number.isSafeInteger(n)&&n>0);
const modesFor={
  smoke:['plain','bounds','calls','early','paired','batch','bracket'],
  survey:['plain','quiet','enabled','hooks','full','bounds','calls','early','paired','batch','bracket'],
  probe:['plain','quiet','enabled','hooks','full','bounds'],
  phases:['bounds','calls','early','paired','batch','bracket'],
  output:['plain','bounds','batch','bracket'],
  fast:['plain','bounds','batch'],
  peers:['plain','bounds','early','batch'],
  cpu:['plain','quiet','enabled','hooks','full','bounds','calls','early','paired','batch','bracket']
};
modesFor.panel=modesFor.survey;
modesFor.recheck=['bounds','bracket','early','paired','batch','calls'];
modesFor.anchors=['bracket'];
modesFor.sides=['plain','bounds','bracket','batch'];
const candidates=['output','fast','peers','panel','sides','anchors','recheck'].includes(suite);
assert.ok(Object.hasOwn(modesFor,suite));
const pair=candidates?await both(w):{ref:await gate(w,'ref')};
const ids=['smoke','cpu'].includes(suite)?['ref']:
  ['peers','panel','sides','anchors','recheck'].includes(suite)?['ref','three','test','babylon']:
  candidates?['ref','test']:['ref','three','babylon'];
const order=[],list=modesFor[suite];
for(let block=0;block<n;block++){
  const forward=[];
  for(const [i,mode] of list.entries()){
    const participants=['panel','recheck'].includes(suite)&&!modesFor.sides.includes(mode)?['ref','three','babylon']:ids;
    const k=i%participants.length;
    for(const key of participants.slice(k).concat(participants.slice(0,k)))forward.push([mode,key]);
  }
  for(const [mode,key] of block%2?forward.toReversed():forward)order.push({block,mode,key});
}
const out=join(dir,'data',tag+'-'+w);
if(action==='record')mkdirSync(out,{recursive:true});
const table=[];
for(const [index,job] of order.entries()){
  const {block,mode,key}=job;
  const cfg=modes[mode],g=pair[key]??pair.ref,id=pair[key]?'world':key;
  const {visit,sequence,hash}=g;
  const insert=cfg.feature?'<script>('+install+')('+JSON.stringify(cfg)+')</script>':'';
  const html=g.pages[id].replace('<head>','<head>'+insert);
  if(insert)assert.notEqual(html,g.pages[id]);
  const header={suite,w,index,block,mode,key,id,cfg,quality:g.digest,
    page:hash(html),reference:hash(g.pages[id]),measure:hash(measure.toString()),inputs:hash(sequence)};
  const dest=join(out,String(index).padStart(3,'0')+'-'+mode+'-'+key+'.json');
  if(action==='plan')continue;
  if(action==='record'&&!existsSync(dest)){
    if(!(Date.now()<Number(process.env.GAP_STOP_MS)-7500))throw Error('Set GAP_STOP_MS using the authorized diagnostic window');
    assert.ok(process.env.GAP_START_MS&&Date.now()>=Number(process.env.GAP_START_MS));
    await visit(w,{[id]:html},id,async(p,setup)=>{
      const begin=new Date().toISOString();
      const invoke='('+measure+')('+JSON.stringify(sequence)+','+g.data.engines[id].work.length+','+JSON.stringify(cfg)+')';
      const row={header,begin,...setup,...await p.ev(invoke,60000),end:new Date().toISOString()};
      validate(row,cfg,g,id,key);
      writeFileSync(dest,JSON.stringify(row)+'\n',{flag:'wx'});
    });
  }
  const row=JSON.parse(readFileSync(dest));
  assert.deepEqual(row.header,header);
  const result=validate(row,cfg,g,id,key);
  const {whole,gap,host,issueExcess,callbackExcess}=result.all;
  console.log(index,mode,key,row.output.alphaMode,'whole/gap/host/issue+/callback+ median us',
    ...[whole,gap,host,issueExcess,callbackExcess].map(x=>x?Math.round(x.median):'-'));
  table.push({job,output:row.output,header:hash(header),record:hash(row),...result});
}
if(action==='plan'){
  console.log('OFFLINE ONLY',suite,w,n,order.length,'visits',pair.ref.digest,pair.test?.digest??'');
}else{
  const data={suite,w,n,table};
  const file=join(out,legacy?'corrected.json':(process.env.GAP_REPORT??'derived.json'));
  if(legacy&&action==='audit'&&!existsSync(file))writeFileSync(file,JSON.stringify(data)+'\n',{flag:'wx'});
  if(action==='record'&&!existsSync(file))writeFileSync(file,JSON.stringify(data)+'\n',{flag:'wx'});
  assert.deepEqual(JSON.parse(readFileSync(file)),JSON.parse(JSON.stringify(data)));
}
