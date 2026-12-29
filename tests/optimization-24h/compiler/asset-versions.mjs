// Use real, immutable Unori font files. Mutate only our temporary copy.
// Exercise the program endpoint without a browser, service worker or HTTP cache.
import assert from 'node:assert/strict';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {frozen} from '../trials/frozen.mjs';
import {root,sha,archive} from '../language/source.mjs';
import {serve} from '../../../wl.mjs';
const fonts=['B','C'].map(n=>readFileSync(join(root,'examples/form-order/fonts/UnoriSans02-'+n+'.woff2')));
const text=`presentation {
  font:"Unori Sans 02",fonts:[{family:"Unori Sans 02",weight:500,src:"source.woff2"}]
  chapters:[{id:"font",title:"温度",nodes:[{id:"text",kind:"text",text:"形态与秩序"}]}]
}`;
const folder=mkdtempSync(join(tmpdir(),'wl-asset-')),file=join(folder,'main.wl');
async function run(open){
  const server=await open(file,{portable:true});
  let last;
  try{
    const steps=[];
    for(const index of [0,0,1,1,null,1,0]){
      const path=join(folder,'source.woff2');
      if(index===null)rmSync(path);
      else writeFileSync(path,fonts[index]);
      const response=await fetch(server.url+'program.wasm');
      const bytes=await response.arrayBuffer();
      const font=response.ok?server.last.meta.presentation.fonts[0].src.split(',')[1]:undefined;
      if(!response.ok)assert.ok(Buffer.from(bytes).toString().includes('source.woff2'));
      steps.push({wanted:index,status:response.status,
        loaded:font?fonts.findIndex(v=>v.equals(Buffer.from(font,'base64'))):null,
        reused:response.ok&&server.last===last});
      if(response.ok)last=server.last;
    }
    return steps;
  }finally{server.stop();}
}
try{
  writeFileSync(file,text);
  const original=await frozen(({serve})=>run(serve));
  const integrated=await run(serve);
  assert.ok(original.some(s=>s.loaded!==s.wanted));
  for(const step of integrated){
    assert.equal(step.wanted,step.loaded);
    assert.equal(step.status,step.wanted===null?500:200);
  }
  for(const i of [1,3])assert.equal(integrated[i].reused,true);
  const data={source:sha(text),fonts:fonts.map(sha),original,integrated};
  const out=join(archive,'../compiler/assets.json');
  if(process.argv.includes('--record'))writeFileSync(out,JSON.stringify(data,null,2)+'\n',{flag:'wx'});
  else assert.deepEqual(data,JSON.parse(readFileSync(out)));
  console.table(original);
  console.table(integrated);
}finally{rmSync(folder,{recursive:true});}
