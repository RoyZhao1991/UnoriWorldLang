// Post-trial refactoring. Frozen results never depend on this example.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {logs,source,evidence} from '../trials/records.mjs';
import {schedule,verifyState,reference} from '../trials/oracle.mjs';
import {measure} from '../trials/token-diff.mjs';
import {names} from '../../orbit-edit/common.mjs';
import {mem,src} from '../../util.mjs';
import {compile} from '../../../src/compile.mjs';
import {instantiate} from '../../../wl.mjs';
import {validate} from '../../../verify/index.mjs';
const update={'main.wl':readFileSync(join(dirname(fileURLToPath(import.meta.url)),'window/main.wl'),'utf8')};
const trial=logs().find(t=>t.id==='04'&&t.side==='world');
const base=source(trial.rows[0]),original=source(trial.rows.at(-1));
const data={comparison:'post-trial',before:measure(base,original),after:measure(base,update),runs:[]};
for(const opt of [false,true]){
  const [a,b]=[original,update].map(files=>compile(mem,{...src(files['main.wl']),opt,stableShaderNames:true,portable:true,...(opt?{verify:validate}:{})}));
  if(opt)assert.ok(a.proof.ok&&b.proof.ok);
  assert.equal(a.wgsl,b.wgsl);
  const players=[instantiate(a),instantiate(b)];
  const digest=createHash('sha256');
  for(const p of players)p.init();
  const ref=reference('04');
  const keys=schedule('04');
  for(const key of keys){
    const r=ref(key);
    const q=players.map(p=>{
      if(key){p.key(key,1);p.key(key,0);}
      p.tick();
      const state=names.map(n=>p.state('main.'+n));
      verifyState(state,r);
      const visuals=[0,.375,.875].map(alpha=>{
        p.view(alpha);
        const {addr,words}=p.meta.layout.uniforms;
        return {commands:p.drain(),uniforms:Array.from(p.f32.slice(addr/4,addr/4+words))};
      });
      return {state,visuals};
    });
    assert.deepEqual(q[0],q[1]);
    digest.update(JSON.stringify(q[0]));
  }
  data.runs.push({opt,steps:keys.length,views:keys.length*3,digest:digest.digest('hex'),
    wasmBytes:[a.wasm.length,b.wasm.length],stateBytes:[a,b].map(c=>c.meta.stateRange[1]-c.meta.stateRange[0])});
}
const file=join(evidence,'../language/window.json');
if(process.argv.includes('--record'))writeFileSync(file,JSON.stringify(data,null,2)+'\n',{flag:'wx'});
else if(process.argv.includes('--frozen'))assert.deepEqual(data,JSON.parse(readFileSync(file)));
console.log(data);
