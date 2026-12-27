// Author keys stay outside the work tree. Only key aliases are CLI arguments.
import { createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { fingerprint } from './signature.mjs';

const folder = () => process.env.WL_KEY_DIR || join(homedir(), '.worldlang', 'keys');
function location(alias) {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(alias)) throw Error('Specify a key name using letters, numbers, _ or -');
  return join(folder(), alias);
}

async function password(confirm) {
  if (process.env.WL_KEY_PASS) return Buffer.from(process.env.WL_KEY_PASS);
  if (!process.stdin.isTTY) throw Error('A terminal or WL_KEY_PASS is required');
  const rl = createInterface({input:process.stdin, output:new Writable({write(_, __, next) { next(); }}),
    terminal:true, historySize:0});
  const abort = new AbortController();
  rl.on('SIGINT', () => abort.abort());
  const ask = async label => {
    process.stderr.write(label);
    try { return await rl.question('', {signal:abort.signal}); }
    finally { process.stderr.write('\n'); }
  };
  try {
    const phrase = await ask('Signing key passphrase: ');
    if (!phrase || (confirm && await ask('Confirm passphrase: ') !== phrase))
      throw Error('Passphrase missing or does not match');
    return Buffer.from(phrase);
  } finally { rl.close(); }
}

function unlock(path, passphrase) {
  const key = readFileSync(path,'utf8');
  if (!key.startsWith('-----BEGIN ENCRYPTED PRIVATE KEY-----')) throw Error('Expected encrypted PKCS#8 PEM');
  const secret = createPrivateKey({key, passphrase});
  fingerprint(createPublicKey(secret));
  return secret;
}

export async function addKey(alias, imported) {
  const base = location(alias), pem = base + '.pem', pub = base + '.pub';
  if (existsSync(pem) || existsSync(pub)) throw Error('Key name already taken');
  const passphrase = await password(!imported);
  try {
    const secret = imported ? unlock(imported, passphrase) :
      generateKeyPairSync('ec',{namedCurve:'P-256'}).privateKey;
    const key = createPublicKey(secret);
    const encoded = secret.export({format:'pem',type:'pkcs8',cipher:'aes-256-cbc',passphrase});
    mkdirSync(folder(), {recursive:true, mode:0o700});
    writeFileSync(pem, encoded, {flag:'wx', mode:0o600});
    writeFileSync(pub, key.export({format:'pem', type:'spki'}), {flag:'wx', mode:0o644});
    return {publicKey:pub, kid:fingerprint(key)};
  } finally { passphrase.fill(0); }
}

export function publicKey(path) {
  const pem = readFileSync(path, 'utf8');
  if (!pem.startsWith('-----BEGIN PUBLIC KEY-----')) throw Error('Expected a public SPKI PEM');
  const key = createPublicKey(pem);
  fingerprint(key);
  return key;
}

export async function authorKey(alias) {
  const base = location(alias);
  const passphrase = await password(false);
  try {
    const key = unlock(base + '.pem', passphrase);
    if (!createPublicKey(key).equals(publicKey(base + '.pub'))) throw Error('Author public key mismatch');
    return key;
  } finally { passphrase.fill(0); }
}
