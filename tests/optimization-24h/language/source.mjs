// Independent, conservative inventory of types recoverable from the spelling of
// a declaration initializer. This file deliberately doesn't call the new rule.
import {parse} from '../../../src/parser.mjs';
import {Diags} from '../../../src/diag.mjs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import assert from 'node:assert/strict';

export const root=fileURLToPath(new URL('../../../',import.meta.url));
export const base='49e2d12dd58f2a5606138c0f94a3bc5f717f6255';
export const archive=join(root,'evidence/optimization-24h/language');
export const sha=s=>createHash('sha256').update(s).digest('hex');
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'});
export const paths=()=>git('ls-tree','-r','--name-only',base,'--','examples').trim().split('\n').filter(f=>f.endsWith('.wl'));
export function source(path,expected){
  let s;
  try{s=readFileSync(join(root,path),'utf8');}catch(e){if(e.code!=='ENOENT')throw e;}
  if(!expected||sha(s??'')!==expected)s=git('show',base+':'+path);
  if(expected)assert.equal(sha(s),expected,path);
  return s;
}
export function declarations(path,s){
  const ds=new Diags();
  const ast=parse(s,ds.addFile(path,s),ds);
  assert.deepEqual(ds.json(),[],path);
  return ast;
}
export function candidate(d){
  if(!['state','const','uniform'].includes(d.k)||!d.tyx||d.tyx.mod||d.tyx.k!=='tname')return false;
  const t=d.tyx.name,e=d.e;
  if(t==='bool')return e.k==='bool';
  if(t==='vec3'&&e.k==='color')return true;
  if(/^vec[234]$/.test(t))return e.k==='call'&&e.f.k==='name'&&e.f.name===t;
  const x=e.k==='un'&&e.op==='-'?e.a:e;
  return (t==='i32'&&x.k==='int')||(t==='f32'&&x.k==='float');
}
export function stripped(s,ds){
  const edits=ds.filter(candidate);
  let head=0,out='';
  for(const d of edits){
    const start=d.nsp[2],end=d.tyx.sp[2];
    assert.ok(start>=head);assert.match(s.slice(start,end),/^[ \t]*:[ \t]*(i32|f32|bool|vec[234])$/);
    out+=s.slice(head,start);head=end;
  }
  return out+s.slice(head);
}
