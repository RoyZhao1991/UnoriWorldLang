import {line,drifting,tilted} from '../cases.mjs';
import {example,bus} from '../harness.mjs';

export function moving(n,heat){
  return drifting(n,{heat}).replace(/=make\(vec3\((\d+\.0)/g,'=make(vec3(phase+$1');
}

export function workloads(){
  const workloads=[];
  function add(label,program,n,modes=[{churn:false},{churn:true}]){
    workloads.push({label,program,n,modes});
  }
  add('afterheat-active',example('afterheat-active'),0,[{spin:false},{spin:true}]);
  add('charge-relay',example('charge-relay'),0,[{}]);
  add('rail-5',bus(),5);
  for(const n of [3,4,5,6,8,10])add('electric-'+n,{text:line(n)},n);
  for(const n of [3,4,6,8])add('heat-'+n,{text:line(n,{heat:true})},n);
  for(const n of [6,8])add('drift-'+n,{text:drifting(n)},n,[{churn:true}]);
  add('tilt-6',{text:tilted(6)},6,[{churn:true}]);
  for(const heat of [false,true])for(const n of [4,6,8])add('moving-'+(heat?'heat':'electric')+'-'+n,{text:moving(n,heat)},n,[{churn:true}]);
  return workloads;
}
