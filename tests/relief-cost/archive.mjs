// Reconstruct the pre-optimization renderer without Git metadata. Only
// the archived files are overlaid. All checks on produced packages,
// work, frame data and measurements still run against the original hashes.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpSync,existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(fileURLToPath(new URL('../../',import.meta.url)));
export const revision='90cd57d1afb2d07ee00f84cb29a64e0133b6f2b8';
const checks={
  'runtime/device.js':'f92ee3a8452800dbd51d3e6c5df734d0f60ec2eefe208d2c3c40e3527e3038b1',
  'runtime/patches.js':'70816420594d13e5320026688af6ac2d6a403529fd008244c7e2639f5ca2fc50',
  'runtime/ray-deform.js':'bcbbc08fa18681e18eab5b146a8c43e452abcf97a9f63eda72e2e77bbe01003d',
  'runtime/ray-cloud.js':'4b9cf4e6082823ea88e0e75adfcf99ab6723a0f576222e0c3fae3556590f6908',
  'runtime/world.js':'32874545f8f2755096ec0fd462e9fd92aea226c9cd4f8ad96ff9adc037fcce08',
  'runtime/host.js':'927f3f508fd73f4949224a8e8197e12c99b60c048e2c7db9d00f31691a124503',
  'src/web.mjs':'4e869dd1421878b3375dccdc34cdbb4a687604956e1188ee3545c367c2b12bda',
  'runtime/render.js':'d2d25044e5170a65c015bd13d68c7f8b827ee198998bd117e5f361100ec55e47',
  'runtime/post.wgsl':'2a52759fba1d47154801635b4e6a2a39b00c5a3240930d085b36c07b9fc952c8',
  'runtime/cinema.js':'e92ddb4a98731dbe191920dd86e224638cb5c1fdfba3eaabcbd4e6cd2664a337'
};
const sha=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
export function baseline(extra=[],packaging=false){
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
    // Rebuild the compiler that produced this historical audit. The fixture
    // contains only modules changed since 76e883d, before the renderer
    // overlays below. The live compiler stays separate and is tested directly.
    const fixture=join(root,'tests/fixtures/renderer-76e883d.json.gz');
    assert.equal(sha(fixture),'72111d9c05e11a2efdcdde71b0fc4bc60b4932b4e62be0f64e0eb21bd73b1468');
    for(const [name,source] of Object.entries(JSON.parse(gunzipSync(readFileSync(fixture))))){
      assert.match(name,/^(?:src|verify|runtime|tests)\/[\w-]+\.m?js$/);
      assert.ok(!Object.hasOwn(checks,name));
      writeFileSync(join(src,name),source);
    }
    for(const [name,digest] of Object.entries(checks)){
      const from=join(root,'evidence/relief-cost',revision.slice(0,7),name);
      const to=join(src,name);
      assert.equal(sha(from),digest,name);
      cpSync(from,to);
      assert.equal(sha(to),digest,name);
    }
    // Later page envelopes used a different linker and player. Keep both
    // measured versions, including the original byte hashes, reproducible
    // in a source tree without Git metadata.
    if(packaging){
      const archive=join(root,'evidence/relief-cost/package-f6f5a8d.json.gz');
      assert.equal(sha(archive),'883b0181e615d53eaf3c2fbfe5e8ce8cac382264e3aca1d082054696188be6ce');
      for(const [name,code] of Object.entries(JSON.parse(gunzipSync(readFileSync(archive))))){
        assert.ok(Object.hasOwn(checks,name));
        writeFileSync(join(src,name),code);
      }
    }
    return {src,run,node,env,clean};
  }catch(error){clean();throw error;}
}
export async function withBaseline(fn,extra=[],packaging=false){
  const copy=baseline(extra,packaging);
  try{return await fn(copy);}
  finally{copy.clean();}
}
