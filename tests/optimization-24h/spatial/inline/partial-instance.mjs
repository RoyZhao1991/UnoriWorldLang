import {mkdtempSync,cpSync,readFileSync,rmSync,copyFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
if(process.argv[2]==='--worker'){
  const {compile}=await import(pathToFileURL(resolve(process.argv[3],'src/compile.mjs')));
  const c=compile(fileURLToPath(new URL('./partial-instance.wl',import.meta.url)));
  assert.deepEqual(c.diags.json(),[]);
  const sha=b=>createHash('sha256').update(b).digest('hex');
  assert.equal(c.report.staticInstances,8);
  console.log(JSON.stringify({instances:c.report.staticInstances,wasm:sha(c.wasm),wgsl:sha(c.wgsl),bytes:c.wasm.length}));
}else{
  const tmp=mkdtempSync(resolve(tmpdir(),'wl-partial-'));
  try{
    cpSync('hold',tmp,{recursive:true});
    const rows=[];
    for(const variant of ['hold','authored','partial','reuse-partial']){
      for(const file of ['src/mesh.mjs','src/opt.mjs'])copyFileSync(resolve(variant,file),resolve(tmp,file));
      const p=spawnSync(process.execPath,[fileURLToPath(import.meta.url),'--worker',tmp],{encoding:'utf8'});
      assert.equal(p.status,0,p.stderr?.slice(0,1000));
      rows.push(JSON.parse(p.stdout));
      assert.deepEqual(rows.at(-1),rows[0]);
    }
    console.log(JSON.stringify(rows));
  }finally{rmSync(tmp,{recursive:true,force:true});}
}
