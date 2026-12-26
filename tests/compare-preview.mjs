// Compare development server responses in two trusted checkouts. No
// browser, GPU or filesystem cache reset. The first response is separate.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const [base,current='.']=process.argv.slice(2);
assert.ok(base,'node tests/compare-preview.mjs path/to/previous-checkout [current-checkout]');
const results={};
for(const [name,dir] of Object.entries({base,current})){
  const {serve}=await import(pathToFileURL(resolve(dir,'wl.mjs')).href);
  const server=await serve(resolve(dir,'examples/nightport/main.wl'));
  const samples=results[name]=[];
  try{
    for(let i=0;i<7;i++){
      const start=performance.now();
      const res=await fetch(server.url+'program.wasm');
      if(!res.ok)throw Error(await res.text());
      const data=await res.arrayBuffer();
      const ms=performance.now()-start;
      const sha=createHash('sha256').update(new Uint8Array(data)).digest('hex');
      if(i)assert.equal(sha,samples[0].sha);
      samples.push({ms,sha});
    }
  }finally{server.stop();}
}
console.log(JSON.stringify(results,null,2));
