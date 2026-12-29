import {line} from './main-roles/tests/optimization-24h/spatial/cases.mjs';
// No per-tick host mutation. One and the same WL program at each period.
// Policy and material changes can censor the original pair interactions.
export function periodic(n,heat=false){
  return line(n,{heat}).replace(/^  body .*\n/m,'')
    .replace('state signWord',`input period:i32=1
input cycleRule:bool=false
state rem:i32=0
state shift:f32=0.0
state signWord`)
    .replace('let slide=if churn&&signWord<0.0 {0.5} else {dz}',`if rem<=0{
    rem=period
    shift=0.5-shift
  }
  rem=rem-1
  let slide=shift`)
    .replace('let command=r.Choice{mode:mode,value:boost}',`let command=if cycleRule&&signWord>0.0 {r.disable()} else {r.Choice{mode:mode,value:boost}}`);
}
export function periodicCases(){
 return [false,true].map(heat=>({label:'period-'+(heat?'heat':'electric')+'-6',
   program:{text:periodic(6,heat)},n:6,
   modes:[1,2,4,16,256].map(period=>({period,cycleRule:true,churn:true}))}));
}
