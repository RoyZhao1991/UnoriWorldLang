// Historical pages are rebuilt in disposable trees, never by rewriting WGSL
// or the user's checkout. The live build and its peer inputs must still match.
import assert from 'node:assert/strict';
import {cpSync,readFileSync,rmSync,mkdirSync,mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {ROOT} from './util.mjs';
import {artifacts,audit} from './pick-engines.mjs';
import {digest} from './pick-engines-model.mjs';

const proof=join(ROOT,'evidence/pick');
export const names=['initial','merge','clock'];
const run=(cwd,...args)=>execFileSync(process.execPath,args,{cwd,encoding:'utf8',maxBuffer:32*1024*1024});
export function replay(id,script){
  assert.ok(names.includes(id)||(id==='live'&&script));
  const tmp=mkdtempSync(join(tmpdir(),'wl-pick-replay-'));
  try{
    for(const dir of ['tests','acceptance/09'])mkdirSync(join(tmp,dir),{recursive:true});
    for(const p of ['src','lib','verify','runtime','wl.mjs','package.json','LICENSE','LICENSE-EXCEPTION','NOTICE','TRADEMARKS.md',
       'acceptance/09/09.01.wl',...['pick-engines','pick-engines-model','pick-engines-peers','pick-engines-browser','browser','util'].map(x=>'tests/'+x+'.mjs')]){
      cpSync(join(ROOT,p),join(tmp,p),{recursive:true});
    }
    const path=join(proof,id);
    if(id!=='live')execFileSync('git',['apply','-'],{cwd:tmp,input:readFileSync(join(path,'replay.patch'))});

    if(script){
      cpSync(join(ROOT,'acceptance'),join(tmp,'acceptance'),{recursive:true});
      return JSON.parse(run(tmp,'--input-type=module','-e',script));
    }
    const data=JSON.parse(run(tmp,'--input-type=module','-e',
      "import {artifacts} from './tests/pick-engines.mjs'; console.log(JSON.stringify(artifacts()))"));
    return data;
  }finally{rmSync(tmp,{recursive:true,force:true});}
}
export function history(current=false){
  const live=artifacts(),reports={},spec={},pages={};
  for(const name of current?[...names,'live']:names){
    const old=name==='live'?live:replay(name);
    const saved=JSON.parse(readFileSync(join(proof,name,'verify.json')));
    for(const k of ['grid','overlap']){
      const {page,wasm,...other}=old.builds[k];
      assert.equal(digest(old.pages[k]),page);
      assert.deepEqual({...other,page,wasm},saved.builds[k]);
      assert.deepEqual({...live.builds[k],page,wasm},saved.builds[k]);
    }
    assert.equal(live.builds.program,old.builds.program);
    assert.equal(live.builds.points,old.builds.points);
    const times=JSON.parse(readFileSync(join(proof,name,'time.json')));
    const report=audit(times,saved,old.builds,name==='live'?'clock':name);
    pages[name]=old.pages.grid;spec[name]=old.builds.grid;
    reports[name]=report;
  }
  assert.equal(spec.initial.wasm,spec.merge.wasm);
  return {spec,pages,reports};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
  console.log(JSON.stringify(history(true).reports,null,2));
