import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {compile} from '../src/compile.mjs';
import {generalSolarPath,solarLowering} from '../src/ray-focus.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT,overlay} from './util.mjs';

export const file=join(ROOT,'acceptance/07/mirror-focus.wl');
export const source=readFileSync(file,'utf8');
export function focus(text=source,{general=false,release=false,entry=file,lowering}={}){
  return compile(entry,{portable:true,verify:validate,readFile:overlay({[entry]:text}),
    [generalSolarPath]:general,[solarLowering]:lowering,release});
}
