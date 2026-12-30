import {createHash} from 'node:crypto';

// Hash the full standalone payload before the web linker separates geometry
// and raster pages. Live inverse programs are linked outside the Wasm module.
// Increment the ABI when snapshot interpretation changes for identical bytes.
export function buildIdentity(wasm,inversePrograms){
  if(wasm instanceof ArrayBuffer)wasm=new Uint8Array(wasm);
  if(!(wasm instanceof Uint8Array)||!wasm.byteLength)throw TypeError('Expected full program bytes');
  const scripts=inversePrograms??[];
  if(!Array.isArray(scripts)||scripts.some(code=>typeof code!=='string'))
    throw TypeError('Invalid auxiliary program list');
  const header=JSON.stringify(['WorldLang snapshot',1,scripts]);
  return createHash('sha256').update(header).update('\0').update(wasm).digest('hex');
}
