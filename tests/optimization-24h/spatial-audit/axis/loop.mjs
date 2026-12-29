import {harness} from './laws.mjs';
const begin=harness.indexOf('on tick('),end=harness.indexOf('on view');
export const series=harness.slice(0,begin)+`state phase:i32=0
on tick(dt){
 phase=(phase+1)&255
 var kinds=0
 var axes=0
 var statuses=0
 var patch=0.0
 for i in 0..64{
  let move=vec3(f32((i+phase)&255)*0.0009765625)
  let a=geo.Box{lo:lowA+move,hi:highA+move}
  let b=geo.Box{lo:lowB+move,hi:highB+move}
  let r=geo.relate(a,b)
  kinds+=r.kind
  axes+=r.axis
  statuses+=r.status
  patch+=r.area
 }
 kind=kinds
 axis=axes
 status=statuses
 areaBits=bits(patch)
}
`+harness.slice(end);
