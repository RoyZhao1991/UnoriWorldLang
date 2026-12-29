import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.env.WL_GLYPH_DIR;
const digits=process.argv.includes('--digits'),integrated=process.argv.includes('--gated');
const {compile}=await import(pathToFileURL(join(root,'next/src/compile.mjs')));
const {compile:reference}=await import(pathToFileURL(join(root,'base/src/compile.mjs')));
const kernel=join(root,'next/src/ink-wasm.mjs');
const bytes=existsSync(kernel)?(await import(pathToFileURL(kernel))).inkEnvelopeKernel():null;
const {webPage}=await import(pathToFileURL(join(root,'next/src/web.mjs')));
const dir=join(root,'next/examples/form-order'),file=join(dir,'face-check.wl');
const load=name=>readFileSync(new URL('./'+name+'.wl',import.meta.url),'utf8');
for(const [n,body] of [['faces',load('faces')],['scene',load('scene')],['static',load('faces').replace('morph 480ms profile field 768','')],['profile',load('faces').replace('morph 480ms profile field 768','profile')],['motion',load('faces').replace('profile field 768','profile')],['field',load('faces').replace('morph 480ms profile field 768','profile field 768')]]){
  writeFileSync(file,body);
  for(const release of [false,true]){
    const options={portable:true,release,assetNotices:[readFileSync(join(dir,'fonts/OFL.txt'),'utf8')]};
    const c=compile(file,options);
    const prior=reference(file,options);
    assert.deepEqual(prior.diags.json(),[]);
    assert.deepEqual(c.wasm,prior.wasm);
    assert.deepEqual(c.diags.json(),[]);
    const html=webPage(c);
    const active=n==='scene'||n==='faces';
    assert.equal(html.includes('function identicalMask('),!digits&&active);
    if(digits||integrated)assert.equal(html.includes('function checkedMap('),active);
    if(integrated)assert.equal(html.includes('const inkFaceIndices='),active);
    assert.equal(html.includes('inkwarm:'),false);
    const embedded=html.match(/const inkProgram="([^"]+)";/);
    assert.equal(!!embedded,!!bytes&&(integrated?active:['scene','faces','field'].includes(n)));
    if(embedded){
      const code=Buffer.from(embedded[1],'base64');
      assert.equal(Buffer.compare(code,Buffer.from(bytes)),0);
      assert.ok(WebAssembly.validate(code));
    }
    const input=html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
    const r=spawnSync(process.execPath,['--check','--input-type=module'],{input,encoding:'utf8'});
    assert.equal(r.status,0,r.stderr.slice(-300));
    console.log(n,release?'release':'debug',Buffer.byteLength(html));

  }
}
