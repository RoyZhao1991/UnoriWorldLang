// Freeze both existing works and apply each extension independently.
// The compiler receives only the resulting ordinary WL program.
import {strict as assert} from 'node:assert';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const file=(name,base)=>fileURLToPath(new URL('../../../examples/'+name+'/'+base+'.wl',import.meta.url));
const work=(name,base='main')=>readFileSync(file(name,base),'utf8');
function replace(s,a,b){
 const t=s.replace(a,b);
 assert.notEqual(t,s);
 return t;
}
const original=work('signal-gain'),indexed=work('signal-gain','rows');
const oldMore=replace(
  replace(
    replace(
      replace(original,'"高频")','"高频","超高频")'),
      'output treble:i32=0','output treble:i32=0\noutput air:i32=0'),
    '  treble=trim+if band==2 {gain} else {0}',
    '  treble=trim+if band==2 {gain} else {0}\n  air=trim+if band==3 {gain} else {0}'),
  '"outputs.treble"}]},','"outputs.treble"},\n        {key:"air",label:"超高频",path:"outputs.air"}]},');
const newMore=replace(indexed,'  treble "高频":0,','  treble "高频":0,\n  air "超高频":0,');

const heat=work('thermal-history'),grouped=work('thermal-history','rows');
const lag=i=>'  lag'+i+' "−'+i+' s":BASE,';
const nine=s=>replace(replace(s,'COUNT:i32=481','COUNT:i32=541'),'过去 8 秒的温度','过去 9 秒的温度');
const oldNine=replace(
  replace(
    replace(nine(heat),'output lag8:vec2=BASE','output lag8:vec2=BASE\noutput lag9:vec2=BASE'),
    '  lag8=ago(8)','  lag8=ago(8)\n  lag9=ago(9)'),
  '          {key:"ago8"',
  '          {key:"ago9",label:"−9 s",hot:"{outputs.lag9.0}",cold:"{outputs.lag9.1}"},\n          {key:"ago8"');
const newNine=replace(grouped,lag(8),lag(8)+'\n'+lag(9));
export const pairs=[
  {name:'signal-gain',flat:original,rows:indexed,extended:[oldMore,newMore],count:3},
  {name:'thermal-history',flat:heat,rows:grouped,extended:[oldNine,newNine],count:8}
];
export function* cases(){
  for(const {name,count,flat,rows,extended} of pairs){
    const path=file(name,'main');
    yield {name,path,flat,rows,count};
    yield {name,path,flat:extended[0],rows:extended[1],count:count+1};
  }
}
