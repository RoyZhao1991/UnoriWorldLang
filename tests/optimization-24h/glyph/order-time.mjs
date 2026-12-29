import assert from 'node:assert/strict';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.env.WL_GLYPH_DIR;
const load=async dir=>(await import(pathToFileURL(join(root,dir,'runtime/ink-match.js')))).matchInk;
const ref=await load('base'),solve=await load('next');
let seed=197782;
const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
function cloud(n,text,u){
  const f=new Float32Array(4*n);
  for(let i=0;i<n;i++){
    const x=rand()**u;
    f[4*i]=x;f[4*i+1]=rand();f[4*i+2]=rand();f[4*i+3]=Math.floor(x*text.length);
  }
  return f;
}
const items=[];
for(const n of [8192,12288])for(const [beforeText,afterText] of [['25','26'],['39','40'],['221','222']]){
  const opts={beforeText,afterText,aspect:1.8},registered=cloud(n,beforeText,1),target=cloud(n,afterText,1.2),proof={capture:true};
  solve(registered,target,opts,proof);
  assert.ok(proof.stable&&proof.sorted);
  const live=cloud(n,beforeText,.9);
  for(let i=0;i<n;i++)live[4*i+3]=registered[4*i+3];
  const expected=ref(live,target,opts);
  items.push({label:{n,beforeText,afterText},args:[live,target,opts],expected,plan:proof.sorted,original:[],cached:[]});
}
const start=performance.now();
for(let k=-8;k<72;k++){
  for(const [i,it] of items.entries()){
    for(const key of (i+k)%2===0?['original','cached']:['cached','original']){
      const prepared=key==='cached'?it.plan:undefined;
      const at=performance.now();
      const result=solve(...it.args,undefined,prepared);
      const elapsed=performance.now()-at;
      assert.deepEqual(result,it.expected);
      if(k>=0)it[key].push(elapsed);
    }
  }
  if(performance.now()-start>7900&&k%2===1&&k>=15)break;
}
console.log(JSON.stringify({utc:new Date().toISOString(),node:process.version,ms:performance.now()-start,
 rows:items.map(({label,original,cached})=>({label,original,cached}))}));
