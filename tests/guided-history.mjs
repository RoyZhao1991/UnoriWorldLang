// Rebuild the original guided solver from a source distribution. Apply
// older experimental patches only after checking these complete files.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpSync,mkdtempSync,readFileSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const inputs={
  'src/ray-focus.mjs':'fdb345136b25f00498b92f9c724ae36bd5e2393c20562d34e1e288c573477a35',
  'src/solar-search.mjs':'ab07e8a0e22e32aa5dd2b713708bda624b8b62b8ba336587019a60a265f62826',
  'runtime/cinema.js':'be071237fa266bc325af747e350e39c90fd1341a667da3ad4dd5386495d43997',
  'src/web.mjs':'31fceb8853476ec97e2919a3505c432560e278d1974db3bc09a1d033ebe158f6'
};
export function restoreGuidedInputs(tmp){
  for(const name of ['src','runtime'])
    assert.notEqual(realpathSync(join(tmp,name)),realpathSync(join(root,name)));
  const input=readFileSync(join(root,'evidence/continuation/previous.patch'));
  // Both the shipping compiler (only traversal changed) and the isolated
  // optical experiment can replay older proofs. The latter has two more
  // edits. Reject mixed trees via the four complete digests below.
  const base=createHash('sha256').update(readFileSync(join(tmp,'src/ray-focus.mjs'))).digest('hex');
  const select=base===inputs['src/ray-focus.mjs']?['--include=runtime/cinema.js','--include=src/web.mjs']:[];
  execFileSync('git',['apply','--no-index',...select,'-'],{cwd:tmp,input});
  for(const [name,hash] of Object.entries(inputs)){
    const bytes=readFileSync(join(tmp,name));
    assert.equal(createHash('sha256').update(bytes).digest('hex'),hash,name+' differs from 1836ea0');
  }
}

export function copyGuidedTree(tmp){
  for(const path of ['src','runtime','verify','lib','wl.mjs','tests','package.json','LICENSE',
    'LICENSE-EXCEPTION','NOTICE','TRADEMARKS.md','acceptance/07','evidence/architecture'])
    cpSync(join(root,path),join(tmp,path),{recursive:true});
  restoreGuidedInputs(tmp);
}

// Only the bundled fold-flux measurements need this compiler. Forward
// the original archive's absolute path so the child reads it in place,
// outside its temporary tree, and does not dispatch a second time.
export function replayFoldArchive(url,mode,dir){
  if(mode!=='--audit'||resolve(dir)!==join(root,'evidence/fold-flux'))return;
  const tmp=mkdtempSync(join(tmpdir(),'wl-guided-'));
  try{
    copyGuidedTree(tmp);
    const script=join(tmp,'tests/fold-flux',basename(fileURLToPath(url)));
    execFileSync(process.execPath,[script,mode,resolve(dir),...process.argv.slice(4)],
      {cwd:tmp,stdio:'inherit'});
  }finally{rmSync(tmp,{recursive:true,force:true});}
  process.exit(0);
}
