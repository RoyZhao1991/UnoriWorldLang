// Reference library for evidence recorded before the grazing-angle change.
// Only historical audits opt in. No previous implementation in the player.
import {readFileSync} from 'node:fs';
import {referenceInterface} from '../src/medium-optics.mjs';
import {compile as live} from '../src/compile.mjs';
export const interfaceWGSL=readFileSync(new URL('fixtures/dielectric-2026.wgsl',import.meta.url),'utf8');
export const archived=Object.freeze({[referenceInterface]:interfaceWGSL});
export function compile(path,options){
  return live(path,{...options,...archived});
}
