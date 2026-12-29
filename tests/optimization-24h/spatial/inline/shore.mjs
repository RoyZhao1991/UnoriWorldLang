import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';
import {sha} from '../harness.mjs';
const repo=fileURLToPath(new URL('../../../../',import.meta.url));
const control='b00b5ea';
const git=args=>execFileSync('git',args,{cwd:repo,maxBuffer:40*1024**2});
const tmp=mkdtempSync(resolve(tmpdir(),'shore-verification-'));
const out={utc:new Date(),node:process.version,control,versions:[]};
function standard(wasm){
  const sections=[wasm.subarray(0,8)];
  for(let i=8;i<wasm.length;){
    const start=i,id=wasm[i++];
    let n=0,shift=0;
    do{n+=(wasm[i]&127)*2**shift;shift+=7;}while(wasm[i++]&128);
    i+=n;assert.ok(i<=wasm.length);
    if(id)sections.push(wasm.subarray(start,i));
  }
  return Buffer.concat(sections);
}
try{
  const oracle=JSON.parse(git(['show',control+':evidence/optimization-24h/shore-power/oracle.json']));
  const source=git(['archive',control,'src','lib','runtime','verify','wl.mjs','LICENSE','NOTICE','examples/shore-power',
    'tests/util.mjs','tests/shore-power.test.mjs']);
  const base=resolve(tmp,'control');mkdirSync(base);
  execFileSync('tar',['-xf','-','-C',base],{input:source});
  const candidates=process.argv.includes('--pilot')?
    [['measured',['src/opt.mjs']],...process.argv.includes('--geometry')?[['distance',['lib/contact.wl']]]:[]]:
    [['integrated',['src/opt.mjs','src/mesh.mjs']]];
  for(const [name,changes] of [['control',[]],...candidates]){
    const dir=resolve(tmp,name);
    if(changes.length)cpSync(base,dir,{recursive:true});
    for(const path of changes){
      const variant=name==='measured'?'initial':name==='distance'?'../distance/broad':
        path.includes('opt')?'reuse':'mesh';
      const patch=fileURLToPath(new URL(variant+'.patch',import.meta.url));
      execFileSync('git',['apply',patch],{cwd:dir});
    }
    const {compile}=await import(pathToFileURL(resolve(dir,'src/compile.mjs')));
    const c=compile(resolve(dir,'examples/shore-power/main.wl'));
    assert.deepEqual(c.diags.json(),[]);
    const log=execFileSync(process.execPath,['--test','--test-reporter=tap','tests/shore-power.test.mjs'],{cwd:dir,encoding:'utf8'});
    const hit=log.split('\n').find(line=>line.includes('{"ticks":'));
    assert.ok(hit,log.slice(-500));
    const observation=JSON.parse(hit.slice(hit.indexOf('{')));
    assert.deepEqual(observation,oracle);
    out.versions.push({name,changes,source:Object.fromEntries(['src/opt.mjs','src/mesh.mjs','lib/contact.wl','tests/shore-power.test.mjs','examples/shore-power/main.wl'].map(path=>[path,sha(readFileSync(resolve(dir,path)))])),
      wasm:sha(standard(c.wasm)),wgsl:sha(c.wgsl),stats:c.ir.stats,oracle:sha(JSON.stringify(observation))});
    console.error(name,observation.ticks,'checked');
  }
  for(const key of ['wasm','wgsl','stats'])assert.deepEqual(out.versions[0][key],out.versions[1][key]);
  out.oracle=oracle;
  console.log(JSON.stringify(out));
}finally{rmSync(tmp,{recursive:true,force:true});}
