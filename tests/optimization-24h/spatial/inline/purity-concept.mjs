// Mathematical graph audit only, not an optimizer implementation.
// Semantics: a call may be dropped only when all reachable functions lack
// side effects and no invocation chain can return to an open function.
import assert from 'node:assert/strict';
function classify(calls,impure,order){
  const seen=new Map;
  function visit(i){
    if(seen.has(i))return seen.get(i);
    seen.set(i,false);
    if(impure[i]||!calls[i].every(visit))return false;
    seen.set(i,true);
    return true;
  }
  for(const i of order)visit(i);
  return calls.map((_,i)=>seen.get(i));
}
function oracle(calls,impure){
  const n=calls.length,ids=Object.keys(calls).map(Number);
  const reachable=calls.map(row=>ids.map(j=>row.includes(j)));
  for(let k=0;k<n;k++)for(let i=0;i<n;i++)for(let j=0;j<n;j++)
    reachable[i][j]||=reachable[i][k]&&reachable[k][j];
  return ids.map(i=>!impure[i]&&!ids.some(j=>reachable[i][j]&&(impure[j]||reachable[j][j])));
}
const result=[];
for(let n=1;n<=3;n++){
  const ids=Array.from({length:n},(_,i)=>i);
  let graphs=0,cases=0;
  for(let mask=0;mask<2**(n*n);mask++){
    const calls=ids.map(i=>ids.filter(j=>mask&(1<<(i*n+j))));
    graphs++;
    for(let bits=0;bits<2**n;bits++){
      const impure=ids.map(i=>!!(bits&(1<<i)));
      const expected=oracle(calls,impure);
      assert.deepEqual(classify(calls,impure,ids),expected);
      assert.deepEqual(classify(calls.map(row=>row.slice().reverse()),impure,ids.slice().reverse()),expected);
      cases+=2;
    }
  }
  result.push({n,graphs,cases});
}
console.log(JSON.stringify(result));
