import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { ROOT, mem, src } from './util.mjs';
import { compile } from '../src/compile.mjs';
import { webPage } from '../src/web.mjs';
import { signArtifact, checkArtifact, checkFile } from '../src/signature.mjs';
import { split } from '../src/artifact.mjs';

const pair = () => generateKeyPairSync('ec',{ namedCurve:'prime256v1' });
const {privateKey, publicKey:trustedKey} = pair();
const file = name => join(ROOT,'examples',name,'main.wl');
const page = webPage(compile(file('binary'),{release:true, portable:true}));
const status = input => checkArtifact(input,{trustedKey}).status;
function temp(t) {
  const dir = mkdtempSync(join(tmpdir(),'wl-release-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}

test('release strips debug names, not diagnostics in the compiler, notices or ABI', () => {
  const program = src('state privateOffset:i32=9\ninput amount:i32=3\noutput result:i32=0\non tick(_dt){ result=amount+privateOffset }\non view(_a){}');
  const ordinary = compile(mem,program), prod = compile(mem,{...program,release:true});
  const get = (c,k) => WebAssembly.Module.customSections(new WebAssembly.Module(c.wasm),k);
  assert.equal(get(ordinary,'name').length,1);
  assert.equal(get(prod,'name').length,0);
  const meta = JSON.parse(new TextDecoder().decode(get(prod,'world.meta')[0]));
  assert.ok(meta.sites.every(s=>!('path' in s || 'line' in s || 'col' in s)));
  assert.equal(meta.state.length,2);
  for (const p of meta.ports) assert.deepEqual(meta.state[p.key],ordinary.meta.state['main.'+p.name]);
  assert.ok(Object.hasOwn(prod.meta.state,'main.privateOffset'));
  assert.ok(!Buffer.from(prod.wasm).includes('privateOffset'));
  assert.deepEqual(get(prod,'world.notices'),get(ordinary,'world.notices'));
  assert.ok(page.includes('world-notices'));
  assert.doesNotMatch(page,/get prog\(\)|wl\.cpu|wl\.renderer|wl\.textures|\/\*dev/);
  assert.doesNotMatch(page,/world-signature/);
});

test('HTML and Wasm have one embedded signature, author trust is external', () => {
  const wasm = compile(file('fixture'),{release:true}).wasm;
  for (const raw of [page,wasm]) {
    const signed = signArtifact(raw,privateKey);
    assert.deepEqual(split(signed).body,Buffer.from(raw));
    assert.equal(status(raw),'UNSIGNED');
    assert.equal(status(signed),'VERIFIED');
    assert.equal(checkArtifact(signed).status,'VALID_UNTRUSTED');
    assert.equal(checkArtifact(signed,{trustedKey:pair().publicKey}).reason,'KEY_MISMATCH');
    assert.throws(()=>signArtifact(signed,privateKey));
    assert.throws(()=>signArtifact(raw,generateKeyPairSync('ec',{namedCurve:'secp384r1'}).privateKey));
    if (raw === wasm) {
      assert.ok(WebAssembly.validate(signed));
      const tail = signed.subarray(wasm.length);
      assert.equal(status(Buffer.concat([signed,tail])),'INVALID');
      assert.equal(status(signed.subarray(0,-1)),'INVALID');
      assert.equal(status(signed.subarray(0,wasm.length)),'UNSIGNED');
    }
  }
});

test('page mutations, duplicate envelopes, unsupported versions and removed signatures', () => {
  const signed = signArtifact(page,privateKey), {token} = split(signed);
  const html = signed.toString(), tag = '<meta name="world-signature" content="'+token+'">';
  for (const s of ['<style>', 'canvas', '<script type="module">', 'id="program">', 'world-notices']) {
    assert.ok(html.includes(s));
    assert.equal(status(html.replace(s,s+'X')),'MODIFIED');
  }
  assert.equal(status(html+'\n'),'MODIFIED');
  assert.equal(status(html.replace(tag,'')),'UNSIGNED');
  assert.equal(status(html.replace(tag,tag+tag)),'INVALID');
  assert.equal(status(html.replace(token,'!')),'INVALID');
  const [header,payload,sig] = token.split('.');
  const change = obj=>Buffer.from(JSON.stringify(obj)).toString('base64url');
  const record = JSON.parse(Buffer.from(payload,'base64url'));
  for(const [key,value] of [['signedAt','other'],['compiler','modified'],['publicKey','AAAA']]) {
    assert.equal(status(html.replace(payload,change({...record,[key]:value}))),'INVALID');
  }
  assert.equal(status(html.replace(sig,Buffer.alloc(64).toString('base64url'))),'INVALID');
  assert.equal(status(html.replace(payload,change({...record,v:2}))),'UNSUPPORTED');
  assert.equal(status(html.replace(header,change({alg:'none'}))),'UNSUPPORTED');
  assert.equal(status(html.replace(payload,payload+'=')),'INVALID');
  assert.equal(status(html.replace(payload,change({...record,pages:['../bad']}))),'INVALID');
});

test('editing binary assets, shader, program or notices invalidates the Wasm signature', () => {
  const raw = compile(file('fixture'),{release:true}).wasm, signed = signArtifact(raw,privateKey);
  for (const k of ['world.wgsl','world.vertices','world.meta','world.notices']) {
    const b = Buffer.from(WebAssembly.Module.customSections(new WebAssembly.Module(raw),k)[0]);
    const copy = Buffer.from(signed), at = copy.indexOf(b);
    assert.ok(b.length && at>=0);
    copy[at+Math.floor(b.length/2)] ^= 1;
    assert.equal(status(copy),'MODIFIED');
  }
  assert.equal(status(Buffer.from([0,97,115,109,1,0,0,0,0,255,255,255,255,255])),'INVALID');
});

for(const [kind,entry] of [['detail',file('nightport')],['scene',join(ROOT,'tests','scene-routing','root.wl')]])
test('each external '+kind+' file is required and checked before trusted status', t => {
  const dir = temp(t), path = join(dir,'view.html'), chunks = new Map();
  const html = webPage(compile(entry,{release:true,portable:true}), bytes => {
    const name = createHash('sha256').update(bytes).digest('hex')+'.wlp';
    chunks.set(name,bytes);
    return name;
  });
  if(kind==='detail')assert.ok(chunks.size>1);
  else assert.equal(chunks.size,1);
  assert.throws(()=>signArtifact(html,privateKey),/Missing detail files/);
  const data = signArtifact(html,privateKey,chunks);
  writeFileSync(path,data);
  assert.equal(status(data),'INCOMPLETE');
  assert.equal(checkFile(path,trustedKey).status,'INCOMPLETE');
  for (const [name, bytes] of chunks) writeFileSync(join(dir,name),bytes);
  assert.equal(checkFile(path,trustedKey).status,'VERIFIED');
  const [name] = chunks.keys();
  writeFileSync(join(dir,name),'test');
  assert.equal(checkFile(path,trustedKey).status,'MODIFIED');
  const broken = new Map(chunks).set(name,Buffer.from('bad'));
  assert.throws(()=>signArtifact(html,privateKey,broken));
});

test('offline CLI keys are encrypted, never overwritten and explicit trust is required', t => {
  const dir = temp(t), path=join(dir,'trial.html'), priv=join(dir,'QA.pem'), pub=join(dir,'QA.pub');
  const env={...process.env,WL_KEY_DIR:dir,WL_KEY_PASS:randomBytes(20).toString('hex')};
  const run=(code,...args)=>{
    const r=spawnSync(process.execPath,['wl.mjs',...args],{env,cwd:ROOT,encoding:'utf8'});
    assert.equal(r.status,code,r.stderr+r.stdout);
    assert.ok(!(r.stdout+r.stderr).includes(env.WL_KEY_PASS));
    return r.stdout;
  };
  run(0,'keygen','--name','QA');
  const key=readFileSync(priv,'utf8');
  assert.match(key,/^-----BEGIN ENCRYPTED PRIVATE KEY-----/);
  if(process.platform!=='win32') assert.equal(statSync(priv).mode&0o777,0o600);
  run(1,'keygen','--name','QA');
  run(1,'keygen','--name','../other');
  assert.equal(readFileSync(priv,'utf8'),key);
  run(0,'keygen','--name','Twin','--import',priv);
  assert.deepEqual(readFileSync(join(dir,'Twin.pub')),readFileSync(pub));
  const args=['web',file('binary'),'-o',path,'--release','--verify','--sign','Twin'];
  run(0,...args);
  assert.equal(JSON.parse(run(0,'check-signature',path,'--key',pub,'--json')).status,'VERIFIED');
  assert.equal(JSON.parse(run(1,'check-signature',path,'--json')).status,'VALID_UNTRUSTED');
  assert.ok(!readFileSync(path).includes('PRIVATE KEY'));
  const saved=readFileSync(path);
  env.WL_KEY_PASS='wrong-passphrase';
  run(1,...args);
  assert.deepEqual(readFileSync(path),saved);
  run(1,'build',file('binary'),'-o',join(dir,'fail.wasm'),'--sign');
  run(1,'build',file('binary'),'-o',join(dir,'fail.wasm'),'--sing','QA');
  assert.ok(!existsSync(join(dir,'fail.wasm')));
});
