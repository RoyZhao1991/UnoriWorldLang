// Rebuild the four independent comparisons outside the checkout. Apply
// no candidate to the live runtime. The archive contributes data only.
import {base} from '../spectrum/setup.mjs';
import {setup as snapshot} from '../peers/snapshot.mjs';
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync,copyFileSync,existsSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';

export const folder=fileURLToPath(new URL('./',import.meta.url));
export const roles=['canvas','pose','writes','staged'];
const names={canvas:'output.patch',pose:'pose.patch',writes:'writes.patch',staged:'frame.patch'};
const common=['analysis.mjs','measure.mjs','gate.mjs','run.mjs'];
const entries={
  canvas:['alpha.mjs','boundaries.mjs','proof.mjs'],
  pose:[],
  writes:['changed.mjs','time.mjs','transfer-check.mjs'],
  staged:['changed.mjs','time.mjs','cpu.mjs','transfer.mjs','counter.mjs','compare-orbit.mjs',
    'orbit-dynamic.mjs','localize.mjs','stage-observe.mjs','twin.mjs']
};
export const patch=role=>readFileSync(join(folder,names[role]),'utf8').replace(/^\n/gm,' \n');
function apply(cwd,input){
  execFileSync('git',['apply','-'],{cwd,input});
}
const put=(src,target)=>copyFileSync(join(folder,src),target);
export function setup(dir,role){
  assert.ok(roles.includes(role));
  for(const key of ['ref','test']){
    const cwd=snapshot(join(dir,key),base);
    const api=readFileSync(join(cwd,'tests/relief-cost/api.patch'),'utf8').replace(/^\n/gm,' \n');
    apply(cwd,api);
    if(key==='test')apply(cwd,patch(role));
  }
  for(const name of [...common,...entries[role]])put(name,join(dir,name));
  if(role==='canvas'){
    put('measure.mjs',join(dir,'empty-marker.mjs'));
    apply(dir,readFileSync(join(folder,'empty-marker.patch'),'utf8').replace(/^\n/gm,' \n'));
  }
  const out=role==='canvas'?'output.patch':role==='staged'?'frame.patch':'pose.patch';
  writeFileSync(join(dir,out),patch(role),{flag:'wx'});
  if(role!=='canvas'){
    apply(dir,readFileSync(join(folder,'transfer-probe.patch'),'utf8').replace(/^\n/gm,' \n'));
    const token={pose:'screen.poseReuse=',writes:'screen.frameFresh=',staged:'screen.frameData='}[role];
    writeFileSync(join(dir,'experiment.json'),JSON.stringify({patch:out,token}),{flag:'wx'});
    put('transition.mjs.in',join(dir,'ref/tests/relief-pass/pose.mjs'));
  }
  if(role==='staged'){
    const library=join(dir,'ref/tests/relief-cold');
    // Expose the already frozen resolve calculation for the paired probe.
    writeFileSync(join(library,'pair.mjs'),readFileSync(join(library,'distance.mjs'),'utf8')+'\nexport {combine};\n',{flag:'wx'});
    // These two tiny probe differences preserve the original page hashes.
    put('localize.mjs',join(dir,'twins.mjs'));
    put('stage-observe.mjs',join(dir,'twin-observe.mjs'));
    apply(dir,readFileSync(join(folder,'dual.patch'),'utf8').replace(/^\n/gm,' \n'));
  }
  for(const key of ['check-ref','check-test'])mkdirSync(join(dir,key));
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [dir,role='staged']=process.argv.slice(2);
  assert.ok(dir&&!existsSync(dir),'node setup.mjs NEW_DIR [canvas|pose|writes|staged]');
  setup(resolve(dir),role);
}
