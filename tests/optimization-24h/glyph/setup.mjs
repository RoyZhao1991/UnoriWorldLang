import {execFileSync} from 'node:child_process';
import {mkdirSync,copyFileSync,readFileSync,cpSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {modules,snapshot,verifySnapshot,fingerprint} from './integrated-source.mjs';

const root=resolve(process.env.WL_GLYPH_DIR??'.');
const version=process.env.WL_GLYPH_COMMIT??'49e2d12dd58f2a5606138c0f94a3bc5f717f6255';
assert.match(version,/^[0-9a-f]{40}$/);
const integrated=process.argv.includes('--integrated');
const fusion=process.argv.includes('--fusion');
const gated=process.argv.includes('--gated');
const captured=process.argv.includes('--captured')||fusion||gated;
const archiveName=gated?'contour/gated':fusion?'glyph/fusion':'glyph/face/final';
const reference=new URL('../../../evidence/optimization-24h/'+archiveName+'/integrated.json',import.meta.url);
const work=fileURLToPath(new URL('../../../',import.meta.url));
const storage=process.argv.includes('--storage'),twoWay=process.argv.includes('--two-way');
if(captured)assert.equal(process.argv.length,storage?4:3);
if(storage)assert.ok(captured&&!fusion&&!gated,'--storage requires the captured runtime');
if(process.argv.includes('--order'))assert.ok(process.argv.includes('--leaf'),'--order builds on --leaf');
if(process.argv.includes('--leaf'))assert.ok(twoWay,'--leaf builds on --two-way');
if(twoWay)assert.ok(process.argv.includes('--digits'),'--two-way builds on --digits');
if(integrated)assert.equal(process.argv.length,3,'--integrated snapshots the tree directly, omit patch flags');
const files=['LICENSE','NOTICE','wl.mjs','package.json','src','lib','verify','runtime',
  'examples/form-order','tests/util.mjs','tests/browser.mjs','tests/orbit-peer/observe.mjs',
  ...['match-fast','warm','warm.browser','profile','field','radix','motion','match'].map(n=>'tests/ink-'+n+'.test.mjs')];
if(integrated||captured||process.argv.includes('--plain')||process.argv.includes('--final')||process.argv.includes('--digits')){
  for(const name of ['binary','annual','beijing','callout','letter-laws','heat-paths','photon-type','optical-route']){
    files.push('examples/'+name+'/main.wl');
  }
  for(const file of ['annual/ledger.json','beijing/city.wl','beijing/systems.wl','beijing/story.json',
    'mechanism/assembly.wl','shared/shapes.wl','shared/studio.wl'])files.push('examples/'+file);
}
assert.ok(process.env.WL_GLYPH_DIR,'set WL_GLYPH_DIR to a fresh private working directory');
const getArchive=(names,commit=version)=>execFileSync('git',['archive',commit,...names],{maxBuffer:32*1024*1024,cwd:work});
const archive=getArchive(files);
mkdirSync(root,{recursive:true});
for(const id of ['base','next']){
  const cwd=join(root,id);
  mkdirSync(cwd);
  if(captured&&id==='next'){
    const manifest=JSON.parse(readFileSync(reference));
    assert.equal(manifest.revision,version);
    assert.match(manifest.head,/^[0-9a-f]{40}$/);
    execFileSync('tar',['xf','-'],{cwd,input:getArchive(files.filter(n=>!modules.includes(n)))});
    execFileSync('tar',['xf','-'],{cwd,input:getArchive(modules,manifest.head)});
    const record=fusion&&JSON.parse(readFileSync(new URL('source.json',reference)));
    const patches=gated?['../contour/gated.patch']:fusion?
      (record.modified?['control.patch']:[]):['final.patch','final-local.patch'];
    for(const patch of patches)
      execFileSync('git',['apply',fileURLToPath(new URL(patch,import.meta.url))],{cwd});
    verifySnapshot(root,manifest);
    if(fusion){
      const control=join(root,'control');
      mkdirSync(control);
      for(const dir of modules)cpSync(join(cwd,dir),join(control,dir),{recursive:true});
      assert.equal(fingerprint(control),record.control);
      execFileSync('git',['apply',fileURLToPath(new URL('fusion.patch',import.meta.url))],{cwd});
      assert.equal(fingerprint(cwd),record.next);
      console.log('Rebuilt fusion candidate',record.next);
    }
    if(storage)execFileSync('git',['apply',fileURLToPath(new URL('storage.patch',import.meta.url))],{cwd});
    copyFileSync(reference,join(root,'integrated.json'));
    continue;
  }
  if(integrated&&id==='next'){
    execFileSync('tar',['xf','-'],{cwd,input:getArchive(files.filter(n=>!modules.includes(n)))});
    snapshot(work,root,version);
    continue;
  }
  execFileSync('tar',['xf','-'],{cwd,input:archive});
  if(id==='next'){
    const patches=process.argv.includes('--face')?['face.patch']:['motion.patch'];
    const kernels=['digits','final','line','fuse','scan','clip','native','events'].filter(name=>process.argv.includes('--'+name));
    if(kernels.length){
      assert.ok(process.argv.includes('--face')&&kernels.length===1,'pick only one kernel and include --face');
      if(kernels[0]==='native'||kernels[0]==='final'||kernels[0]==='digits')patches.length=0;
      patches.push(kernels[0]+'.patch');
      if(twoWay)patches.push('bidirectional.patch');
      if(process.argv.includes('--leaf'))patches.push('leaf.patch');
      if(process.argv.includes('--order'))patches.push('reusable-order.patch');
    }
    if(process.argv.includes('--bounds')){
      assert.ok(process.argv.includes('--native'));
      patches.push('native-bounds.patch');
    }
    if(process.argv.includes('--plain')){
      assert.ok(process.argv.includes('--native'));
      patches.push('native-plain.patch');
    }
    if(process.argv.includes('--history')){
      assert.ok(!process.argv.includes('--face'),'independent trials must use fresh archives');
      patches.push('history.patch');
    }
    for(const patch of patches)execFileSync('git',['apply',fileURLToPath(new URL(patch,import.meta.url))],{cwd});
  }
}
