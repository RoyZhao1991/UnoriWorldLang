// Back-to-back measurements must run sequentially. Use an isolated scratch
// directory. This entry point never writes generated programs into examples.
import {execFileSync} from 'node:child_process';
import {mkdirSync,copyFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {read} from './pack.mjs';

const phase=process.argv[2],dir=fileURLToPath(new URL('.',import.meta.url));
assert.ok(['--capture','--images','--measure','--audit','--all'].includes(phase),
  'Use --capture, --images, --measure, --audit, or --all.');
assert.ok(process.env.WL_GLYPH_DIR,'Specify a disposable WL_GLYPH_DIR');
const root=resolve(process.env.WL_GLYPH_DIR),out=join(root,'result'),file=name=>join(out,name+'.json.gz');
const env={...process.env,WL_GLYPH_DIR:root,WL_GLYPH_LOGS:out};
delete env.WL_GLYPH_CANDIDATE;
delete env.WL_IDLE;
const rounds=Number(process.env.WL_ROUNDS??4);
assert.ok(rounds===2||rounds===4,'Choose two or four alternating rounds for the full application');
delete env.WL_ROUNDS;
function run(name,args=[],extra={}){
  console.log(new Date().toISOString(),name,...args);
  execFileSync(process.execPath,[join(dir,name+'.mjs'),...args],{env:{...env,...extra},stdio:'inherit'});
}
if(phase==='--capture'||phase==='--all'){
  run('setup',['--integrated']);
  mkdirSync(out);
  copyFileSync(join(root,'integrated.json'),join(out,'integrated.json'));
  run('ordinary',[file('ordinary'),'--same-app']);
}
if(phase==='--images'||phase==='--all'){
  run('faces',[file('scene'),'--scene']);
  run('varied',[file('varied'),'--images']);
  run('check',[file('quality')]);
}
if(phase==='--measure'||phase==='--all'){
  for(const path of ['scene','varied','quality']){
    const data=read(file(path));
    assert.equal(data.differences?.length??0,0);
    assert.ok(data.runs.length>0);
  }
  run('face-time',[file('repeat'),'--balanced'],{WL_IDLE:'0'});
  run('face-time',[file('idle'),'--balanced']);
  run('face-time',[file('depth'),'--depth'],{WL_IDLE:'0'});
  run('varied',[file('rapid')]);
  const prefix=join(out,'cycle'),settings={WL_ROUNDS:String(rounds)};
  run('time',[prefix],settings);
  run('pack',[prefix,file('cycles')],settings);
}
if(phase==='--audit'||phase==='--all'){
  const ordinary=read(file('ordinary'));
  assert.equal(ordinary.length,16);
  assert.ok(ordinary.every(s=>s.before===s.after));
  run('scan-audit',['--standalone','--idle']);
  run('depth-audit',['--standalone']);
  run('varied-audit');
  const count=read(file('cycles')).runs.length/4;
  assert.ok(count===2||count===4);
  run('audit',['--kernel','--recorded'],{WL_ROUNDS:String(count)});
}
