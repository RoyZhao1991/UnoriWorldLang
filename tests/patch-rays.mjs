import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {ROOT,overlay} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {webPage} from '../src/web.mjs';

export const file=join(ROOT,'acceptance/07/mirror-patch.wl');
export const source=readFileSync(file,'utf8');
const explicit=readFileSync(join(ROOT,'tests/fixtures/fold-reference.wl'),'utf8');
export const reference=s=>s.replace(/patch Fold[^}]+}/,explicit);
export function build(text=source,options={}){
  return compile(file,{portable:true,verify:validate,readFile:overlay({[file]:text}),...options});
}
export function pair(text=source){
  return {patch:webPage(build(text)),mesh:webPage(build(reference(text)))};
}
export const actions=[null,'KeyV','KeyC','ArrowUp','Space','KeyA','KeyB','KeyA','KeyB','ArrowDown','ArrowDown','KeyR'];
