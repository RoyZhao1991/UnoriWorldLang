// Reference library for evidence recorded before the grazing-angle change.
// Only historical audits opt in. No previous implementation in the player.
import {readFileSync} from 'node:fs';
import {referenceInterface} from '../src/medium-optics.mjs';
import {strict as assert} from 'node:assert';
import {createHash} from 'node:crypto';
import {compile as live,defaultRead} from '../src/compile.mjs';
export const interfaceWGSL=readFileSync(new URL('fixtures/dielectric-2026.wgsl',import.meta.url),'utf8');
// Architecture archive 4660205e predates the CPU exp2 correction. Restore
// only its seven coefficients, and verify the entire library before use.
// Do not hide unrelated edits or route current builds through this fixture.
const digest=file=>createHash('sha256').update(file).digest('hex');
function historicalInput(read){
  return path=>{
    const source=read(path);
    // Immutable storage fingerprints include the complete transitive
    // source. Reproduce the old required radius argument only for audits.
    if(path.endsWith('/lib/rt.wl')){
      const signature='@eff(ink) pub fn rect(pos: vec2, size: vec2, color: vec4, radius: f32';
      const file=source.replace(signature+' = 0.0)',signature+')');
      assert.equal(digest(file),'64ea766ed6c7e8e84655d61785eb0613fa791cd322c14fac06336173ebba81ed');
      return file;
    }
    if(!path.endsWith('/lib/core.wl'))return source;
    const coefficients=['0.6931472','0.24022651','0.05550411','0.00961813','0.00133336','0.00015404','0.0000152527'];
    const file=source.replace(/(pub fn m_exp2\([^}]*?let p = 1\.0)([^\n]*)/,(_,prefix,rest)=>
      prefix+rest.replace(/\d+\.\d+/g,()=>coefficients.shift()));
    assert.equal(coefficients.length,0);
    assert.equal(digest(file),'efffcaeb87a54e03b56781bb60d5b71c144d68cde77e491cb3344eacec9de3af');
    return file;
  };
}

export const archived=Object.freeze({[referenceInterface]:interfaceWGSL,readFile:historicalInput(defaultRead)});
export function compile(path,options){
  return live(path,{...options,...archived,...(options?.readFile?{readFile:historicalInput(options.readFile)}:{})});
}
