// Invalid declarations are created in memory, never installed as examples.
// The diagnostic fixtures use deliberately identical layouts in several
// nominally distinct roles. Only their public signatures should matter.
import {join,basename} from 'node:path';
import assert from 'node:assert/strict';

const pair='pub fn between(a:Plate,b:Plate,_c:f32)->Bond{return Bond{gain:a.v+b.v}}';
const law=`@option pub const FACTOR:f32=1.0
pub struct Plate {v:f32}
pub struct Aux {v:f32}
pub struct Base {v:f32}
pub struct Bond {area:f32=0.0,gain:f32,status:i32=0}
pub fn reference(r:Base)->f32{return r.v}
pub fn jointProperties(r:Base)->f32{return r.v}
pub fn surfaceProperties(r:Base)->f32{return r.v}
${pair}
pub fn exposed(a:Plate,_c:f32,_masked:f32)->Bond{return Bond{gain:a.v*FACTOR}}
`;
const projection=`pub fn properties(a:Aux)->Plate{return Plate{v:a.v}}
pub fn capacity(a:Aux)->f32{return a.v}
pub fn previous(a:Aux)->f32{return a.v}
pub fn carry(_a:Aux)->f32{return 0.0}
`;
// A law may accept a nominal type defined by an independent module. The
// calling work imports that module under a different name.
const forwarded=`use units from "check-law.wl"
pub struct Base {v:f32}
pub fn reference(r:Base)->f32{return r.v}
pub fn jointProperties(r:Base)->f32{return r.v}
pub fn surfaceProperties(r:Base)->f32{return r.v}
pub fn between(a:units.Plate,b:units.Plate,c:f32)->units.Bond{return units.between(a,b,c)}
pub fn exposed(a:units.Plate,c:f32,x:f32)->units.Bond{return units.exposed(a,c,x)}
`;
function main(params='a:k.Plate,b:k.Plate',rows='solve a',imports='use k from "check-law.wl"',room='k.Base'){
  return imports+'\nnetwork testSet(r:'+room+','+params+'){\n  environment r\n  '+rows+
    '\n}\noutput alive=0\non tick(_dt){alive=1}\n';
}
export function roleChecks({checkOnly,defaultRead,here,only,original,withBodies}){
  const entry=join(here,'check-input.wl'),definition=join(here,'check-law.wl');
  const secondary=join(here,'forward.wl');
  const rejected=[],accepted=[];
  function inspect(source,library=law){
    const readFile=p=>p===entry?source:p===definition?library:p===secondary?forwarded:defaultRead(p);
    return checkOnly(entry,{readFile});
  }
  function valid(id,source,library){
    assert.deepEqual(inspect(source,library).json(),[],id);
    accepted.push(id);
  }
  function reject(id,pattern,source,library,at){
    const d=inspect(source,library);
    const e=d.json().find(r=>r.code==='E0471'&&pattern.test(r.message));
    assert.ok(e,id+' '+d.render());
    const text=basename(e.file)==='check-law.wl'?library:source;
    const line=text.split('\n')[e.line-1];
    assert.ok(line&&e.col>=1&&e.col<=line.length&&e.endLine===e.line&&e.endCol>e.col,id+' diagnostic span');
    const selection=line.slice(e.col-1,e.endCol-1);
    if(at)assert.match(selection,at,id+' diagnostic selection '+selection);
    rejected.push({id,where:[basename(e.file),e.line,e.col,selection],message:e.message});
  }
  let stack=original('three');
  if(only)stack=withBodies(stack,['left','slider','right']);
  reject('competing-hand',/conflicting override/,stack.replace('  probe back','  override (left,slider)=surface\n  probe back'),law,/override/);
  reject('competing-rule',/conflicting rule/,stack.replace('  probe back','  rule (slider,left)=hand\n  probe back'),law,/rule/);
  reject('second-environment',/exactly one environment/,stack.replace('  environment datum','  environment datum\n  environment datum'));
  reject('conflicting-link',/explicit link conflicts/,stack.replace('  probe back','  link parallel(left,slider)=1.0\n  probe back'),law,/parallel/);
  reject('explicit-list-no-environment',/exactly one environment/,main().replace('environment r','body a,b'));
  const both=law.replaceAll('r:Base','r:Plate');
  valid('same-type-explicit-selection',main('a:k.Plate,b:k.Plate','body a,b; solve a',undefined,'k.Plate'),both);
  if(only)return {accepted,rejected};

  const one='a:k.Plate';
  valid('single-without-pair',main(one),law.replace(pair,''));
  valid('unconfigured-aliases',main('a:y.Plate,b:k.Plate','solve a,b',
    'use k from "check-law.wl"\nuse y from "check-law.wl"'));
  valid('one-configured-instance',main(undefined,undefined,'use k from "check-law.wl" with {FACTOR:2.0}'));
  valid('default-tail',main(),law.replace('_c:f32)->Bond','_c:f32,_extra:f32=1.0)->Bond'));
  valid('projected-storage',main('a:k.Aux,b:k.Aux,dt:f32','advance dt; solve a,b'),law+projection);
  const via='use k from "forward.wl"\nuse plate from "check-law.wl"';
  valid('external-nominal-argument',main('a:plate.Plate,b:plate.Plate','solve a,b',via));
  reject('foreign-configured-argument',/no parameter|no matching/,main('a:plate.Plate','solve a',via+' with {FACTOR:1.0}'));

  reject('ambiguous-role',/same type|both environment/,main('a:k.Plate,b:k.Plate','solve a',undefined,'k.Plate'),both);
  reject('different-endpoints',/between/,main(),law.replace('b:Plate','b:Aux'));
  reject('different-first-endpoint',/between/,main(),law.replace('between(a:Plate','between(a:Aux'));
  const alien=law.replace('exposed(a:Plate','exposed(a:Aux');
  reject('surface-and-joint-disagree',/between|exposed/,main('a:k.Aux,b:k.Aux'),alien);
  // If the auxiliary type occurs exactly once, it must not hide the
  // disagreement between the surface and joint declarations.
  reject('one-aux-can-mask-pair',/between|exposed/,main('x:k.Aux,a:k.Plate,b:k.Plate','solve x'),alien);
  reject('private-plate',/public object|public struct/,main(),law.replace('pub struct Plate','struct Plate'));
  reject('no-matching-parameter',/no parameter|no matching/,main('a:k.Aux'),law);
  reject('reference-role',/reference/,main(),law.replace('reference(r:Base)','reference(r:Aux)'));
  reject('two-without-pair',/between/,main(),law.replace(pair,''));
  reject('required-extra-input',/between/,main(),law.replace('_c:f32)->Bond','_c:f32,_extra:f32)->Bond'));
  reject('hidden-between',/between/,main(),law.replace('pub fn between','fn between'));
  for(const value of [1,2]){
    const aliases='use k from "check-law.wl" with {FACTOR:1.0}\nuse y from "check-law.wl" with {FACTOR:'+value+'.0}';
    reject('separate-configurations-'+value,/no parameter|no matching/,main('a:y.Plate',undefined,aliases));
  }
  const dynamic=main('a:k.Aux,b:k.Aux,dt:f32','advance dt; solve a,b');
  reject('storage-wrong-projection',/properties/,dynamic,law+projection.replace('->Plate{return Plate','->Aux{return Aux'));
  reject('capacity-input-mismatch',/capacity/,dynamic,law+projection.replace('capacity(a:Aux)','capacity(a:Plate)'));
  reject('projection-missing',/properties/,dynamic,law);
  return {accepted,rejected};
}
