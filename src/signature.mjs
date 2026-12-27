// Offline JWS Compact (RFC 7515 / ES256). A caller-supplied public key is
// the only trust anchor. Never treat an artifact's embedded key as trusted.
import { createHash, createPublicKey, sign, verify } from 'node:crypto';
import { readFileSync, openSync, fstatSync, readSync, closeSync, constants } from 'node:fs';
import { dirname, join } from 'node:path';
import { embed, split } from './artifact.mjs';

const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const part = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const digest = s => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
const pub = key => key.export({format:'der', type:'spki'});
export function fingerprint(key) {
  if (key.type !== 'public' || key.asymmetricKeyType !== 'ec' ||
      key.asymmetricKeyDetails.namedCurve !== 'prime256v1') throw Error('Expected a P-256 public key');
  return hash(pub(key));
}
function decode(s) {
  if (typeof s !== 'string' || !s || Buffer.from(s,'base64url').toString('base64url') !== s)
    throw Error('Invalid base64url');
  return Buffer.from(s,'base64url');
}
function json(s) {
  const o = JSON.parse(decode(s).toString('utf8'));
  if (!o || Array.isArray(o) || typeof o !== 'object' || part(o) !== s) throw Error('Invalid JSON');
  return o;
}

export function signArtifact(input, privateKey, chunks = new Map()) {
  const artifact = split(Buffer.from(input));
  const key = createPublicKey(privateKey);
  const header = {alg:'ES256', typ:'worldlang+jws', kid:fingerprint(key)};
  const pages = [];
  for (const [name, bytes] of chunks) {
    const id = hash(bytes);
    if (artifact.format !== 'html' || name !== id + '.wlp') throw Error('Invalid detail manifest');
    pages.push(id);
  }
  if (artifact.format === 'html' && (pages.length || artifact.body.includes('.wlp'))) {
    // The compiler embeds literal content addresses. Never silently sign a streamed build
    // as self-contained if an API caller forgot to supply the compiler's chunk map.
    const begin = artifact.body.indexOf('<script type="module">');
    const module = artifact.body.toString('utf8',begin,artifact.body.indexOf('</script>',begin));
    const refs = new Set(module.match(/[a-f0-9]{64}\.wlp/g));
    if (refs.size !== chunks.size || [...refs].some(name => !chunks.has(name))) throw Error('Missing detail files');
  }
  const payload = { v:1, format:artifact.format, compiler:version, signedAt:new Date().toISOString(),
    publicKey:pub(key).toString('base64url'), sha256:hash(artifact.body), pages:pages.sort() };
  const data = part(header) + '.' + part(payload);
  const sig = sign('sha256', Buffer.from(data), {key:privateKey, dsaEncoding:'ieee-p1363'});
  return embed(artifact, data + '.' + sig.toString('base64url'));
}

export function checkArtifact(input, {trustedKey, pageDigest} = {}) {
  try {
    const {format, body, token} = split(Buffer.isBuffer(input) ? input : Buffer.from(input));
    if (token === undefined) return {status:'UNSIGNED'};
    const segments = token.split('.');
    if (segments.length !== 3) return {status:'INVALID'};
    const [a,b,c] = segments, header = json(a), data = json(b), sig = decode(c);
    if (header.typ !== 'worldlang+jws' || header.alg !== 'ES256' || data.v !== 1)
      return {status:'UNSUPPORTED'};
    if (Object.keys(header).length !== 3 || sig.length !== 64 || data.format !== format ||
        !digest(data.sha256) || typeof data.compiler !== 'string' || typeof data.signedAt !== 'string' ||
        !Array.isArray(data.pages) || (format !== 'html' && data.pages.length) ||
        !data.pages.every((id,i) => digest(id) && (!i || id > data.pages[i-1]))) return {status:'INVALID'};
    const key = createPublicKey({key:decode(data.publicKey), type:'spki', format:'der'});
    if (header.kid !== fingerprint(key) || pub(key).toString('base64url') !== data.publicKey ||
        !verify('sha256', Buffer.from(a + '.' + b), {key, dsaEncoding:'ieee-p1363'}, sig))
      return {status:'INVALID'};
    if (hash(body) !== data.sha256) return {status:'MODIFIED'};
    const info = {kid:header.kid, format, compiler:data.compiler, signedAt:data.signedAt, sha256:data.sha256,
      pages:data.pages.length};
    if (trustedKey && fingerprint(trustedKey) !== header.kid)
      return {...info, status:'INVALID', reason:'KEY_MISMATCH'};
    for (const id of data.pages) {
      const actual = pageDigest?.(id + '.wlp');
      if (actual == null) return {...info, status:'INCOMPLETE'};
      if (actual !== id) return {...info, status:'MODIFIED'};
    }
    return {...info, status:trustedKey ? 'VERIFIED' : 'VALID_UNTRUSTED'};
  } catch {
    return {status:'INVALID'};
  }
}

// Only local, content-addressed regular files. No URLs or paths from the HTML.
function localDigest(path) {
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    if (!fstatSync(fd).isFile()) return null;
    const hasher = createHash('sha256'), buf = Buffer.allocUnsafe(65536);
    for (let n; (n = readSync(fd, buf)) > 0;) hasher.update(buf.subarray(0, n));
    return hasher.digest('hex');
  } catch { return null; }
  finally { if (fd !== undefined) closeSync(fd); }
}

export function checkFile(path, trustedKey) {
  return checkArtifact(readFileSync(path), { trustedKey, pageDigest: name => localDigest(join(dirname(path),name)) });
}
