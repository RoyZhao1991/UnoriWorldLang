// Reconstruct the pre-optimization renderer without Git metadata. Only
// the archived files are overlaid. All checks on produced packages,
// work, frame data and measurements still run against the original hashes.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpSync,existsSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(fileURLToPath(new URL('../../',import.meta.url)));
export const revision='90cd57d1afb2d07ee00f84cb29a64e0133b6f2b8';
const checks={
  'runtime/world.js':'32874545f8f2755096ec0fd462e9fd92aea226c9cd4f8ad96ff9adc037fcce08',
  'runtime/host.js':'927f3f508fd73f4949224a8e8197e12c99b60c048e2c7db9d00f31691a124503',
  'src/web.mjs':'4e869dd1421878b3375dccdc34cdbb4a687604956e1188ee3545c367c2b12bda',
  'runtime/render.js':'d2d25044e5170a65c015bd13d68c7f8b827ee198998bd117e5f361100ec55e47',
  'runtime/post.wgsl':'2a52759fba1d47154801635b4e6a2a39b00c5a3240930d085b36c07b9fc952c8',
  'runtime/cinema.js':'e92ddb4a98731dbe191920dd86e224638cb5c1fdfba3eaabcbd4e6cd2664a337'
};
const sha=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
export function baseline(extra=[]){
  const src=mkdtempSync(join(tmpdir(),'wl-relief-'));
  const env={...process.env,GIT_CEILING_DIRECTORIES:src,
    WL_PEER_MODULES:resolve(process.env.WL_PEER_MODULES??'../speed-ref/node_modules')};
  const clean=()=>rmSync(src,{recursive:true,force:true});
  const run=(cmd,...args)=>execFileSync(cmd,args,{cwd:src,env,stdio:'inherit'});
  const node=(...args)=>run(process.execPath,...args);
  try{
    const optional=['LICENSE','LICENSE-EXCEPTION','NOTICE','TRADEMARKS.md','examples/orbital','examples/equation-orbit'];
    const paths=['src','runtime','lib','verify','tests','package.json','wl.mjs',
      ...optional.filter(file=>existsSync(join(root,file))),...extra];
    for(const name of new Set(paths)){
      const from=resolve(root,name),to=resolve(src,name);
      assert.ok(from.startsWith(root+sep)&&to.startsWith(src+sep),'Expected a project-relative input');
      cpSync(from,to,{recursive:true});
    }
    for(const [name,digest] of Object.entries(checks)){
      const from=join(root,'evidence/relief-cost',revision.slice(0,7),name);
      const to=join(src,name);
      assert.equal(sha(from),digest,name);
      cpSync(from,to);
      assert.equal(sha(to),digest,name);
    }
    return {src,run,node,env,clean};
  }catch(error){clean();throw error;}
}
export async function withBaseline(fn,extra=[]){
  const copy=baseline(extra);
  try{return await fn(copy);}
  finally{copy.clean();}
}
