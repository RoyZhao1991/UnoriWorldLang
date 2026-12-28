import {existsSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const here=dirname(fileURLToPath(import.meta.url));
// Resolve inputs beside the tests, or use an external tree without copying
// the compiler, the acceptance program, or the archived measurements.
const tree=process.env.WL_TREE?resolve(process.env.WL_TREE):
 resolve(here,'../../..');
if(!existsSync(join(tree,'tests/triptych-reference.mjs')))throw Error('Run under tests/branches/conditioning or specify WL_TREE');
export const path=name=>join(tree,name);
export const load=name=>import(pathToFileURL(path(name)).href);
export const {target,forward}=await load('tests/triptych-reference.mjs');
