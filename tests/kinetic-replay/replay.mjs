import {projectRoot,copyInputs} from './source.mjs';
// Reconstruct, run and dispose of one isolated build. No changes to the source tree.
import {dirname,resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {existsSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const home=dirname(fileURLToPath(import.meta.url));
const [name='baseline',mode='audit',project=projectRoot,...rest]=process.argv.slice(2);
if(!['baseline','candidate'].includes(name)||!['audit','check','replay','measure','build'].includes(mode))throw Error('replay.mjs baseline|candidate audit|check|replay|measure|build source-dir [new-run-directory]');
const root=resolve(project);
const clean=mode!=='build';
const temporary=clean?mkdtempSync(join(home,'.fixture-')):resolve(rest[0]);
if(!clean){if(existsSync(temporary))throw Error('use a new build directory');mkdirSync(temporary,{recursive:true});}
const modules=resolve(process.env.WL_PEER_MODULES??join(root,'../speed-ref/node_modules'));
const run=(tool,...args)=>{
 const result=spawnSync(tool,args,{cwd:temporary,env:{...process.env,WL_PEER_MODULES:modules},stdio:'inherit'});
 if(result.error||result.status!==0)throw result.error??Error('Failed '+args.join(' '));
};
const node=(file,...args)=>run(process.execPath,'tests/kinetic-peer/'+file+'.mjs',...args);
try{
 const files=['src','runtime','verify','lib','NOTICE','LICENSE','LICENSE-EXCEPTION','TRADEMARKS.md','wl.mjs','package.json',
   'tests/util.mjs','tests/orbit-peer','tests/scatter-beam.mjs','tests/browser.mjs','tests/archive-optics.mjs','tests/mirror-archive.mjs',
   'tests/fixtures/dielectric-2026.wgsl','examples/orbital/main.wl','examples/kinetic/main.wl'];
 for(const f of ['alloy.wgsl','babylon.mjs','build.mjs','contact.wgsl','difference.mjs','display.wgsl','environment.wgsl',
  'filter.wgsl','rings.wgsl','run.mjs','wall.wgsl'])files.push('tests/kinetic-peer/'+f);
 copyInputs(root,temporary,files);
 for(const variant of name==='candidate'?['baseline','candidate']:['baseline'])
  run('git','apply','--no-index',join(home,variant+'.patch'));
 const data=join(home,'evidence',name);
 if(mode==='build')console.log(temporary);
 else if(mode==='audit')node('audit',join(data,'full-a'),join(data,'timing-a'),join(data,'timing-b'));
 else if(mode==='check')node('run','check',join(data,name==='candidate'?'candidate-a':'timing-a'),'1920','3840');
 else{
  const dir=resolve(rest[0]);
  if(existsSync(dir))throw Error('use a new result directory');
  mkdirSync(dir,{recursive:true});
  const a=join(dir,'timing-a'),b=join(dir,'timing-b'),full=join(dir,'full-a');
  node('run','verify',a,'1920','3840');
  node('sequence',full,a);
  if(mode==='measure'){
   node('run','measure',a,'1920','3840');
   node('run','verify',b,'3840','1920');
   node('run','measure',b,'3840','1920');
   node('audit',full,a,b);
  }
 }
}finally{if(clean)rmSync(temporary,{recursive:true,force:true});}
