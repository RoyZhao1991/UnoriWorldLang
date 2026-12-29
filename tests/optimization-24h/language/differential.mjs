import assert from 'node:assert/strict';
import {frozen} from '../trials/frozen.mjs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {readFileSync,writeFileSync} from 'node:fs';
import {compile,defaultRead} from '../../../src/compile.mjs';
import {instantiate} from '../../../wl.mjs';
import {archive,root,declarations,stripped,sha,source} from './source.mjs';

const inventory=JSON.parse(readFileSync(join(archive,'tokens.json')));
function run({compile,defaultRead,instantiate}){
  const result=[],out=join(archive,'equivalent.json');
  const targets=['signal-gain','orbit-domains/world','heat-contact','charge-relay','optical-route','oscillator','form-order','equation-field'];
  for(const dir of targets){
    const rel='examples/'+dir+'/main.wl',file=join(root,rel);
    const row=inventory.files.find(r=>r.path===rel);
    const original=source(rel,row.original),short=stripped(original,declarations(rel,original));
    assert.notEqual(short,original);
    const compare=opt=>{
      const build=s=>compile(file,{portable:true,opt,readFile:p=>p===file?s:defaultRead(p)});
      const a=build(original),b=build(short);
      for(const c of [a,b])assert.deepEqual(c.diags.json(),[]);
      assert.equal(sha(a.wasm),sha(b.wasm),rel+' Wasm');
      assert.equal(sha(a.wgsl),sha(b.wgsl),rel+' WGSL');
      assert.equal(sha(JSON.stringify(a.meta)),sha(JSON.stringify(b.meta)),rel+' metadata');
      const left=instantiate(a),right=instantiate(b);
      left.init();right.init();assert.equal(left.hash(),right.hash());
      const keys=Object.keys(a.meta.keys);
      for(let step=0;step<32;step++){
        const code=keys[step%keys.length];
        for(const p of [left,right]){
          if(code){p.key(code,1);p.key(code,0);}
          p.tick();p.view((step%4)/4);
        }
        assert.equal(left.hash(),right.hash());
        assert.deepEqual(left.drain(),right.drain());
      }
      return {wasm:sha(a.wasm),wgsl:sha(a.wgsl),meta:sha(JSON.stringify(a.meta)),finalState:left.hash()};
    };
    result.push({rel,edits:row.edits,original:sha(original),shortened:sha(short),steps:32,opt:compare(true),plain:compare(false)});
    console.log(rel,row.edits,'annotations, same optimized and plain artifact pairs');
  }
  if(process.argv.includes('--record'))writeFileSync(out,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
  else if(process.argv.includes('--frozen'))assert.deepEqual(result,JSON.parse(readFileSync(out)));
}

// Reproduce the original compiler plus exactly the type inference change.
// Keep the live compiler comparison available separately as the optimizer evolves.
if(process.argv.includes('--historical')){
  await frozen(run,folder=>{
    const patch=readFileSync(new URL('./inference.patch',import.meta.url));
    execFileSync('git',['apply','--unidiff-zero','-'],{input:patch,cwd:folder});
    assert.equal(sha(readFileSync(join(folder,'src/parser.mjs'))),
      'aee9c9c8a544bbe55995d038efff4a29b8943facd79122edcb910cf8a838fc08');
  });
}else run({compile,defaultRead,instantiate});
