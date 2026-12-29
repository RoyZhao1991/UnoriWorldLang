// Read only the pinned control and our patched copy. Neither is the current checkout.
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

export const dir=fileURLToPath(new URL('./',import.meta.url));
export const repo=resolve(dir,'../../..');
export const sha=input=>createHash('sha256').update(input).digest('hex');
assert.ok(process.env.WL_GLYPH_DIR,'run glyph/setup.mjs --gated in a fresh WL_GLYPH_DIR first');
export const root=resolve(process.env.WL_GLYPH_DIR);
export const load=path=>import(pathToFileURL(join(root,path)));
export const patch=join(dir,'against-gated.patch');
export const manifest=JSON.parse(readFileSync(join(root,'integrated.json')));
assert.equal(manifest.next,process.env.WL_COVERAGE_CONTROL??'1f2c43fce479498f4f224ce9f58000705e476ab051b4e008c5a2a02c6e0ae158');
export const read=f=>readFileSync(join(dir,f));
export const mixed=f=>readFileSync(join(repo,'evidence/optimization-24h/glyph/fusion',f+'.json.gz'));
