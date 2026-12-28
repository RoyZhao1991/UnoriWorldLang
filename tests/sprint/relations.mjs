// Run with node tests/sprint/relations.mjs. To refresh, or recheck the
// tokenizer, prefix NODE_PATH=$(cd ../qa/node_modules && pwd) and pass
// --record or --tokens. Ordinary replay uses the token counts only after
// checking the exact source bytes. No graphics device or browser required.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {ROOT} from '../util.mjs';
import {compile} from '../../src/compile.mjs';
import {explainNetwork} from '../../src/network.mjs';
import {instantiate} from '../../wl.mjs';
import {ports} from '../../runtime/ports.js';
import {validate} from '../../verify/index.mjs';

const args=process.argv.slice(2);
assert.ok(args.every(a=>['--record','--tokens'].includes(a)));
const record=args.includes('--record'),tokens=record||args.includes('--tokens');
const target=join(ROOT,'evidence/sprint/relations.json');
const saved=record?null:JSON.parse(readFileSync(target,'utf8'));
const read=path=>readFileSync(join(ROOT,path));
const sha=data=>createHash('sha256').update(data).digest('hex');
const eq=assert.deepStrictEqual;

function sizes(){
  const encoding='o200k_base';
  const codec=tokens?createRequire(import.meta.url)('js-tiktoken').getEncoding(encoding):null;
  const files=['main','packed'].map((name,i)=>{
    const path='tests/retain-circuit/'+name+'.wl',bytes=read(path),text=bytes.toString('utf8');
    const sha256=sha(bytes);
    if(!codec)eq(saved.sizes.files[i].sha256,sha256,'source changed; remeasure with --tokens');
    const count=codec?codec.encode(text).length:saved.sizes.files[i].tokens;
    assert.ok(Number.isSafeInteger(count)&&count>0);
    return {path,sha256,bytes:bytes.length,lines:text.split('\n').length-Number(text.endsWith('\n')),tokens:count};
  });
  return {encoding,scope:'whole UTF-8 file, including whitespace and final newline',files};
}

// Rectangular contact at zero yaw: x spans [-38,26] and [-30,40] mm,
// z spans [-15,15] and [-18,18] mm. Solve the two temperature *rises*
// above ambient directly by determinants, in binary64. No clipping or
// sparse elimination from the implementation enters either reference.
function thermal([hot,cold],u){
  const patch=u.raised?0:56*30*1e-6;
  const exposedA=2*(64*20+64*30+20*30)*1e-6-patch;
  const exposedB=2*(70*14+70*36+14*36)*1e-6-patch;
  const automatic=patch/(.010/6+.0009+.007/180);
  const g=u.closed?0:automatic,power=u.off?0:18;
  const a=2.8*60+22*exposedA+g,b=8*60+22*exposedB+g;
  const p=(hot-24)*2.8*60+power,q=(cold-24)*8*60;
  const det=a*b-g*g,x=(b*p+g*q)/det,y=(a*q+g*p)/det;
  return {state:[24+x,24+y],outputs:{hot:24+x,cold:24+y,area:patch*1e4,power,
    flow:g*(x-y),automatic,conductance:g,priority:u.closed?3:1}};
}

// Both boxes have unit face area, both capacitors are 1 F, no shunts.
// Their sum is conserved and the difference decays by 1/(1+2G/32).
function electric([source,sink],u){
  if(u.resetState)[source,sink]=[5,1];
  const area=u.offset[0]===1?1:0;
  if(area&&u.density===-1&&!u.replace)return {status:9,state:[source,sink]};
  const automatic=area*Math.max(0,u.density);
  const gain=u.replace?u.contact:automatic*u.localScale;
  const priority=u.replace?3:u.localScale!==1?2:1;
  const sum=source+sink,diff=(source-sink)/(1+2*gain/32);
  return {state:[(sum+diff)/2,(sum-diff)/2],outputs:{
    amps:gain*diff,gain,automatic,normal:area,priority,area,kind:3*area}};
}

const heat={
  path:'examples/afterheat-active/main.wl',hz:60,nodes:['heater','sink'],initial:[24,24],
  reference:'binary64 2x2 determinant in temperature rises; 56 x 30 mm patch or 16 mm gap',
  units:{state:'degC',area:'cm²',gain:'W/K',flow:'W'},solve:thermal,
  inputs:{aspect:1.75,spin:false,offset:0,paused:false,closed:false,raised:false,off:false},
  steps:[
    ['face contact',{},'1111'],
    ['disable seam only',{closed:true},'0001'],
    ['lift sink with seam disabled',{raised:true,closed:true},'1111'],
    ['reseat and release override without power',{off:true},'1111'],
    ['restore power',{},'0001']
  ]
};
const local={localScale:.5},gap={offset:[1.25,0,0]},missing={density:-1};
const circuit={
  path:'tests/retain-circuit/contact.wl',hz:32,nodes:['source','sink'],initial:[5,1],
  reference:'binary64 charge conservation and difference mode; 1 F each, no leakage, unit faces',
  units:{state:'V',area:'square world units',gain:'S',amps:'A'},solve:electric,
  inputs:{offset:[1,0,0],density:2,localScale:1,replace:false,contact:0,resetState:false},
  steps:[
    ['face contact',{},'1111'],
    ['local scale',local,'0001'],
    ['explicit replacement over scale',{...local,replace:true,contact:3},'0001'],
    ['release to local scale',local,'0001'],
    ['remove density while in contact',missing,'1001'],
    ['repeat rejected input',missing,'0000'],
    ['supply explicit gain',{...missing,replace:true,contact:1},'0001'],
    ['restore automatic density',{},'1001'],
    ['separate',gap,'1111'],
    ['unchanged isolated state',gap,'0000'],
    ['reseat, reset then advance',{resetState:true},'1111']
  ]
};

function trace({path,hz,nodes,initial,reference,units,solve,inputs,steps}){
  const c=compile(join(ROOT,path),{portable:true,verify:validate});
  eq(c.diags.json(),[]);assert.ok(c.proof.ok);eq(c.meta.tick,Math.fround(1/hz));
  const [net]=c.report.networks;
  eq(net.retained.clock,'program tick');
  const equations=explainNetwork(net).split('\n');
  const w=instantiate(c);w.init();
  const {api}=ports(w);
  const retained=()=>nodes.map(n=>['hi','lo'].map(word=>
    w.state(net.module+'.$retain$'+net.name+'$'+word+'$'+n)));
  const slots=[...c.report.relationCache,...c.report.solutionCache];
  const cacheOrder=slots.map(s=>s.entry?'solution':s.a+' – '+s.b);
  const counts=()=>slots.map(s=>w.i32[s.base>>2]);
  const published=out=>Object.fromEntries(Object.keys(net.retained.publish).map(k=>[k,out[k]]));
  const maxError={},absTolerance=2e-6;
  function check(key,actual,expected){
    if(['normal','priority','kind'].includes(key)||expected===0)eq(actual,expected,key);
    const error=Math.abs(actual-expected);
    assert.ok(error<=absTolerance,key+': '+actual+' vs '+expected);
    maxError[key]=Math.max(maxError[key]??0,error);
  }
  let previous=initial;
  eq(retained(),initial.map(x=>[x,0]));
  const rows=steps.map(([action,overrides,expectedMisses])=>{
    const input={...inputs,...overrides},before=retained(),prior=published(api.read()),start=counts();
    const expected=solve(previous,input);
    api.write(input);w.tick();
    const out=api.read(),status=out.status??out.code,words=retained();
    eq(status,expected.status??0,action);
    const misses=counts().map((n,i)=>n-start[i]);
    eq(misses,[...expectedMisses].map(Number),action);
    for(const [i,node] of nodes.entries())check(node,words[i][0]+words[i][1],expected.state[i]);
    previous=expected.state;
    const row={action,input,status,misses,retained:words,reference:expected};
    if(status){
      eq(words,before);eq(published(out),prior);
      return {...row,published:null,rejection:net.status[status],preservedOutputs:prior};
    }
    for(const [k,v] of Object.entries(expected.outputs))check(k,out[k],v);
    if('hot' in out){
      eq(out.fault,false);eq(out.angle,0);
      eq([out.hot,out.cold],words.map(([hi])=>hi));
      eq([out['history-record-hot-0'],out['history-record-cold-0']],[out.hot,out.cold]);
    }
    const observed=published(out);
    return {...row,published:observed,...('hot' in out?{area:out.area,power:out.power}:{}),
      selected:['default','inferred','rule','override'][observed.priority]};
  });
  return {path,sha256:sha(read(path)),hz,equations,nodes,retained:'[high, carry] per node',units,
    reference,absTolerance,maxError,cacheOrder,misses:counts(),rows};
}

const report={sizes:sizes(),heat:trace(heat),circuit:trace(circuit)};
if(record)writeFileSync(target,JSON.stringify(report,null,2)+'\n');
else eq(report,saved);
console.log(JSON.stringify({mode:record?'record':tokens?'replay + tokenize':'replay',sizes:report.sizes,
  traces:[report.heat,report.circuit].map(({path,rows,misses,maxError})=>
    ({path,steps:rows.length,rejected:rows.filter(s=>s.status).length,misses,maxError}))},null,2));
