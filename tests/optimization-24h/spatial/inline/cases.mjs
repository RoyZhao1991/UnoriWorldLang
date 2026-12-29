import assert from 'node:assert/strict';
import {example,bus} from '../harness.mjs';
import {line,tilted,drifting} from '../cases.mjs';
const F=Math.fround;
const scalar=x=>x.toFixed(6);
const coefficients=n=>Array.from({length:n},(_,i)=>({
  center:i%32/32,
  width:(i%17+1)*.5,
  weight:(i%13+1)/16
}));

export function spectrum(n){
  const body=coefficients(n).map(({center,width,weight})=>'  y+=contribution(x,'+scalar(center)+','+scalar(width)+','+scalar(weight)+',odd)').join('\n');
  return {text:`input gain:f32=1.0
state phase:f32=0.0
output value:f32=0.0
fn kernel(x:f32,c:f32,w:f32)->f32{
  let z=(x-c)*w
  return 1.0/(1.0+z*z)
}
fn contribution(x:f32,c:f32,w:f32,a:f32,odd:bool)->f32{
  if odd&&c<0.5{return 0.0}
  return a*kernel(x,c,w)
}
fn response(x:f32,odd:bool)->f32{
  var y=0.0
${body}
  return y
}
on tick(_dt){
  phase=if phase>=0.99609375{0.0}else{phase+0.00390625}
  value=response(phase,phase>0.5)*gain
}
on view(_a){camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}}`};
}
export function verifySpectrum(n,w,step){
  const phase=(step%256)/256;
  let expected=0;
  for(const {center,width,weight} of coefficients(n)){
    if(phase>.5&&center<.5)continue;
    const z=F((phase-center)*width);
    const term=F(1/F(1+F(z*z)));
    expected=F(expected+F(weight*term));
  }
  assert.equal(w.f32[w.meta.state['main.value'].addr>>2],expected);
}
export function workloads(){
  const labels=['afterheat-active','charge-relay','form-order','orbit-domains/world','signal-gain','orrery','skerry','letter-laws'];
  const result=labels.map(label=>({label,program:example(label)}));
  if(process.argv.includes('--early')){
    for(const n of [6,8])for(const heat of [false,true])
      result.push({label:(heat?'heat':'electric')+'-'+n,program:{text:line(n,{heat})}});
    result.push({label:'electric-10',program:{text:line(10)}});
    return result;
  }
  result.push({label:'rail-5',program:bus()});
  for(const n of [64,256,512])result.push({label:'spectrum-'+n,program:spectrum(n),bands:n});
  result.push({label:'electric-8',program:{text:line(8)}},
    {label:'heat-8',program:{text:line(8,{heat:true})}},
    {label:'tilt-6',program:{text:tilted(6)}},
    {label:'drift-8',program:{text:drifting(8)}},
    {label:'electric-10',program:{text:line(10)}});
  if(!process.argv.includes('--early')&&!process.argv.includes('--stack')){
    const base=`output value:f32=0.0
on view(_a){camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}}`;
    result.push({label:'no-helper',program:{text:base+'\non tick(_dt){value+=0.03125}'}});
    result.push({label:'one-helper',program:{text:base+'\nfn next_value(q:f32)->f32{return q+0.03125}\non tick(_dt){value=next_value(value)}'}});
    const definitions=Array.from({length:128},(_,i)=>'fn comp'+i+'(q:f32)->f32{return q+'+scalar((i+1)/8192)+'}').join('\n');
    const calls=Array.from({length:128},(_,i)=>'  value=comp'+i+'(value)').join('\n');
    result.push({label:'single-use',program:{text:base+'\n'+definitions+'\non tick(_dt){\n'+calls+'\n}'}});
  }
  return result;
}
