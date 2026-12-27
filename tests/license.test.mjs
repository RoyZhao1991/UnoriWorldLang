import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const text=file=>readFileSync(join(root,file),'utf8');
const project=[text('NOTICE'),text('LICENSE')];
function htmlNotices(page){
  const sections=[...page.matchAll(/<template id="world-notices"><pre>([\s\S]*?)<\/pre><\/template>/g)];
  assert.equal(sections.length,1);
  return sections[0][1].replaceAll('&lt;','<').replaceAll('&amp;','&');
}

test('a vector page and standalone Wasm retain the same author and project notices',t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-license-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const extra=['author & </template><script>alert(1)</script>','another license with Ω'];
  const args=extra.flatMap((note,i)=>{
    const path=join(dir,'notice '+i);
    writeFileSync(path,note);
    return ['--notice',path];
  });
  for(const cmd of ['web','build']){
    const path=join(dir,cmd==='web'?'work.html':'work.wasm');
    execFileSync(process.execPath,['wl.mjs',cmd,'examples/binary/main.wl','-o',path,...args,...args],{cwd:root});
    const data=readFileSync(path);
    const notices=cmd==='web'?htmlNotices(data.toString()):
      new TextDecoder().decode(WebAssembly.Module.customSections(new WebAssembly.Module(data),'world.notices')[0]);
    for(const note of [...project,...extra])assert.equal(notices.split(note).length,2);
    assert.ok(!data.includes('REVIEW DRAFT'));
    if(cmd==='web')assert.ok(!data.includes('<script>alert(1)'));
  }
});

test('standalone demonstration retains the transformed model and component notices',()=>{
  const notices=htmlNotices(text('examples/motion/index.html'));
  for(const note of [...project,text('toolkits/gnm/NOTICE')])assert.ok(notices.includes(note));
  assert.ok(notices.includes('Copyright (c) 2022 Salvador Medina'));
  assert.ok(!htmlNotices(text('examples/binary/index.html')).includes('Salvador Medina'));
});
