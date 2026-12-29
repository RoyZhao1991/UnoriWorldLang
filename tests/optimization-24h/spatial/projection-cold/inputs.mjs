// Source generation only. No compiler or parsed result survives into a worker.
import {relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {workloads} from '../cohort-portable-proof/shared-workloads.mjs';
import {synthetic} from '../cohort-portable-proof/cohort-synthetic.mjs';
import {periodicCases} from '../cohort-portable-proof/cohort-period.mjs';
const sourceRoot=fileURLToPath(new URL('../cohort-portable-proof/main-roles/',import.meta.url));
const corpus={};
for(const {label,program} of [...workloads(),...synthetic,...periodicCases()]){
 const {text,law,file}=program;
 corpus[label]={text,law,entry:file?relative(sourceRoot,file):'mem/main.wl'};
}
corpus.pure={entry:'mem/main.wl',text:`input x:f32=0.25
output value:f32=0.0
output status:i32=0
fn mixLevels(a:f32,b:f32)->f32{return a + 0.25*(b-a)}
on tick(_dt){status=0;value=mixLevels(value,x)}
on view(_a){camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}}`};
// Explicitly exercise arithmetic on a scalar, an unguarded direct scalar
// projection, and a checked scalar without changing topology or type.
for(const [name,term] of [
 ['scalar-work','(b.film+0.25)*(b.film-0.125)'],
 ['scalar-value','1.0'],
 ['scalar-return','b.film']]){
 const p=corpus.guarded;
 corpus[name]={...p,law:p.law.replace('return b.film}', 'return '+term+'}')};
}
{
 const p=corpus.guarded;
 corpus['scalar-check']={...p,law:p.law.replace('return b.film}', 'let _safe=12/i32(b.film)\n  return b.film}')};
}
console.log(JSON.stringify(corpus));
