// Full-frame guided Triptych. Quality gate only, no frame-rate measurements.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync,mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {ROOT} from '../util.mjs';
import {launch} from '../browser.mjs';
import {digest} from '../scatter-beam.mjs';
import {focus} from '../focus.mjs';
import {webPage} from '../../src/web.mjs';
import {build} from '../fold-flux/build.mjs';
import {resources} from '../orbit-peer/observe.mjs';
import {input} from '../equation/field.mjs';
import {observe,capture} from './observe.mjs';
import {gzipSync} from 'node:zlib';
import {band} from './band.mjs';
import {audit} from './check.mjs';

const isolated=process.argv[2]==='--isolated';
const derived=isolated||process.argv[2]==='--derived';
const solved=derived||process.argv[2]==='--solved';
if(solved)process.argv.splice(2,1);
const guided=build('triptych',9,'guided');
const file=join(ROOT,'acceptance/07/functions/triptych/main.wl');
const source=readFileSync(file,'utf8');
assert.equal(guided.source,source.replace('rayMediumDepth:1','rayMediumDepth:1,raySunPaths:9'));
function resolved(w){
  const entry=join(ROOT,'tests/triptych-frame',isolated?'isolated':derived?'derived':'solved','main.wl');
  const code=readFileSync(entry,'utf8').replace('const H:i32=1080','const H:i32='+w*9/16);
  const c=focus(code,{entry});
  assert.deepEqual(c.diags.json(),[]);
  assert.ok(c.proof.ok&&c.meta.compute.viewInputs);
  assert.equal(c.meta.compute.live.length,1);
  assert.equal(c.meta.rayCells.length,4);
  assert.equal(c.meta.compute.jobs.length,12);
  if(derived){
    assert.equal(c.report.opticalModels.length,1);
    assert.equal(c.report.opticalModels[0].model,'exit_field');
  }
  const page=webPage(c);
  return {page,info:{source:digest(code),page:digest(page),wasm:digest(c.wasm),
    ...(derived?{model:c.report.opticalModels[0],module:digest(readFileSync(join(ROOT,'tests/optical-exit/cobalt.wl')))}:{}),
    size:Buffer.byteLength(page),bytes:c.wasm.length}};
}
const steps=[{ticks:0},{ticks:1},{ticks:29},{key:'Space',ticks:1},{key:'KeyR',ticks:1},
  {key:'Space',ticks:1},{key:'KeyR',ticks:1},{ticks:81},{ticks:24}];
const install='('+resources+')();('+observe+')()';
const header=(w,program)=>({w,h:w*9/16,steps,program:program.info,solarSearch:solved?'inverse+guided':'guided',raySunPaths:9,
  original:digest(source),wave:digest(readFileSync(join(file,'../../shared/wave.wl'))),
  instrumentation:digest(install+capture.toString()+input.toString())});

async function run(w,program){
  const h=w*9/16,dir=mkdtempSync(join(tmpdir(),'wl-triptych-')),page=join(dir,'check.html');
  let browser;
  try{
    writeFileSync(page,program.page);
    browser=await launch({width:w,height:h,developer:false});
    const p=await browser.page('about:blank');
    try{
      await p.cdp('Page.addScriptToEvaluateOnNewDocument',{source:install});
      const url=pathToFileURL(page).href+'?manual=1&size='+w+'x'+h+'&quality=native';
      const res=await p.cdp('Page.navigate',{url});
      assert.ok(!res.errorText);
      await p.ready(120000);
      const setup=await p.ev('({adapter:wl.world.metrics().adapter,agent:navigator.userAgent,bytes:orbitBytes()})');
      const frames=[];
      const seen=new Set();
      let t=0,phase=0,live=true,speed=1;
      for(const e of steps){
        if(e.key==='Space')live=!live;
        if(e.key==='KeyR')speed=-speed;
        if(live)for(let j=0;j<e.ticks;j++){
          t+=speed;
          phase=Math.fround(phase+speed*Math.fround(1/60));
        }
        const selection=w>=1920&&!seen.has(phase)?band(w,t,phase):null;
        seen.add(phase);
        await input(p,e,w);
        const {saved,...row}=await p.ev('('+capture+')('+w+','+e.ticks+','+JSON.stringify(selection?.ids??[])+')',150000);
        if(selection){
          assert.equal(row.phase,phase);
          const raw=Buffer.from(saved,'base64');
          assert.equal(raw.length,selection.ids.length*12);
          row.energy={info:selection.info,rgb:gzipSync(raw).toString('base64'),hash:digest(raw)};
        }
        frames.push(row);
      }
      assert.deepEqual(p.errors(),[]);
      return {header:header(w,program),setup,frames,utc:new Date().toISOString()};
    }catch(err){console.error(p.errors().slice(0,2));throw err;}
    finally{await p.close();}
  }finally{await browser?.close();rmSync(dir,{recursive:true,force:true});}
}

const [mode='--audit',dir=join(ROOT,'evidence/triptych-frame'),...sizes]=process.argv.slice(2);
assert.ok(['--probe','--audit'].includes(mode));
for(const w of sizes.length?sizes.map(Number):[320,1920,3840]){
  assert.ok([320,1920,3840].includes(w));
  const out=join(dir,'quality-'+w+'.json');
  if(mode==='--probe')assert.ok(!existsSync(out),'Use a new archive');
  const program=solved?resolved(w):guided;
  const data=mode==='--probe'?await run(w,program):JSON.parse(readFileSync(out));
  const summary=audit(data,header(w,program));
  console.log(JSON.stringify(summary));
  if(mode==='--probe'){
    mkdirSync(dir,{recursive:true});writeFileSync(out,JSON.stringify(data)+'\n',{flag:'wx'});
  }
}
