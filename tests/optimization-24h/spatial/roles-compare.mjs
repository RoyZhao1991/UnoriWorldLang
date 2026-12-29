// Cross the import boundary inside the real compiler. Rebuild both versions
// at exactly the same paths so world.meta source locations are comparable.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';

const file=fileURLToPath(import.meta.url);
const root=resolve(file,'../../../..');
const base='8e0188f';
const source=['binding-sites','check','edit-context','network-space','network','network-roles'].map(n=>'src/'+n+'.mjs');
const sha=value=>createHash('sha256').update(value).digest('hex');

async function evaluate(){
  const {compile}=await import(pathToFileURL(resolve('src/compile.mjs')));
  const track={};
  for(const name of readdirSync('examples',{recursive:true}).filter(x=>x.endsWith('/main.wl')).sort()){
    const program=resolve('examples',name);
    const c=compile(program,{portable:true});
    const diagnostics=c.diags.json();
    assert.deepEqual(diagnostics.filter(x=>x.severity!=='warning'),[],name);
    const networks=c.report.networks??[];
    track[name.slice(0,-8)]={wasm:sha(c.wasm),wgsl:sha(c.wgsl),memory:c.report.memoryBytes,
      warnings:diagnostics.length,diagnostics:sha(JSON.stringify(diagnostics)),
      networks:networks.length,spatial:networks.filter(n=>n.spatial).length,
      relations:sha(JSON.stringify(networks))};
  }
  assert.ok(Object.keys(track).length>0);
  console.log(JSON.stringify(track));
}

if(process.argv[2]==='--evaluate'){
  await evaluate();
}else{
  const dir=mkdtempSync(join(tmpdir(),'wl-roles-'));
  const git=args=>execFileSync('git',args,{cwd:root,maxBuffer:192*1024**2});
  const run=()=>JSON.parse(execFileSync(process.execPath,[file,'--evaluate'],{cwd:dir,encoding:'utf8'}));
  const revision=process.argv[2];
  try{
    const files=['LICENSE','NOTICE','wl.mjs','package.json','src','lib','runtime','verify','examples'];
    execFileSync('tar',['-xf','-','-C',dir],{input:git(['archive',base,...files])});
    // Local GNM output is intentionally excluded from distribution.
    const motion='examples/motion/performer.wlrig';
    const rig=readFileSync(process.env.WL_MOTION_RIG??join(root,motion));
    assert.equal(sha(rig),'490e78f17d13bc9d024bee4ed8eae6ab3f9af84af0f068a168b22bc4fac992f2');
    writeFileSync(join(dir,motion),rig);
    const previous=run(),sources={};
    for(const path of source){
      const data=revision?git(['show',revision+':'+path]):readFileSync(join(root,path));
      sources[path]=sha(data);
      writeFileSync(join(dir,path),data);
    }
    const next=run();
    assert.deepEqual(next,previous);
    const counts={works:Object.keys(next).length};
    for(const key of ['networks','spatial'])
      counts[key]=Object.values(next).reduce((n,r)=>n+r[key],0);
    console.log(JSON.stringify({base,sources,counts,results:next},null,2));
  }finally{rmSync(dir,{recursive:true,force:true});}
}
