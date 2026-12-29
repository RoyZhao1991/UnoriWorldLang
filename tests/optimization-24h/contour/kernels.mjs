// Recreate the four independently timed kernels from the same captured
// compiler. Do not touch the measured pages or the application source.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFileSync,mkdtempSync,readFileSync,rmSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';
import {verifySnapshot} from '../glyph/integrated-source.mjs';

assert.ok(process.env.WL_GLYPH_DIR,'use the --gated source capture');
export const root=resolve(process.env.WL_GLYPH_DIR);
const stored=new URL('../../../evidence/optimization-24h/contour/gated/integrated.json',import.meta.url);
verifySnapshot(root,JSON.parse(readFileSync(stored)));
export const profile=readFileSync(join(root,'next/runtime/ink-profile.js'),'utf8').replace(/^export /gm,'');
export const names=['base','trial','stripped','segment'];
export const binaries=[];
for(const name of names){
  const cwd=mkdtempSync(join(tmpdir(),'wl-envelope-'));
  try{
    mkdirSync(join(cwd,'src'));
    for(const file of ['wasm.mjs','ink-wasm.mjs'])
      copyFileSync(join(root,'next/src',file),join(cwd,'src',file));
    if(name!=='base')execFileSync('git',['apply','-'],{cwd,input:readFileSync(new URL(name+'.patch',import.meta.url))});
    const {inkEnvelopeKernel}=await import(pathToFileURL(join(cwd,'src/ink-wasm.mjs')));
    binaries.push(inkEnvelopeKernel());
  }finally{rmSync(cwd,{recursive:true,force:true});}
}
export const kernels=binaries.map(k=>Buffer.from(k).toString('base64'));
