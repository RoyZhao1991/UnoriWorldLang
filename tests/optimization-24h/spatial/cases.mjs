// Parameterized test-world source only. The compiler never sees the generator.
export function line(n,{heat=false,attribute=''}={}){
  const cells=Array.from({length:n},(_,i)=>'b'+i);
  const list=fn=>cells.map(fn).join(',');
  const m=n>>1;
  const make=heat?
  'return e.mass(geo.Box{center:p+vec3(0.5),half:vec3(0.5)},k,c)':
  'return e.Cell{box:geo.Box{lo:p,hi:p+vec3(1.0)},farads:c,shunt:k}';
  const law=heat?'std/solid':'std/circuit';
  const geometry=heat?'std/contact':'std/spatial';
  const bath=heat?'e.Bath{temperature:ref,contact:contact,film:leak}':'e.Bath{potential:ref,density:contact,leakage:leak}';
  return `use e from "${law}"
use geo from "${geometry}"
use r from "std/rules"
${attribute}network chain(${list(a=>a+':e.Cell')},boundary:e.Bath,seconds:f32,supply:f32,author:r.Choice,local:r.Choice){
  body ${cells.join(',')}
  environment boundary
  advance seconds
  retain ${list((a,i)=>a+'='+i+'.0')}
  inject b0=supply
  rule (${cells[m-1]},${cells[m]})=local
  override (${cells[m-1]},${cells[m]})=author
  probe flow1(${cells[m]},${cells[m-1]})
  solve ${cells.join(',')},flow1
  publish rate=flow1,gain=flow1_info.gain,autom=flow1_info.automatic,area=flow1_info.area,priority=flow1_info.source
}
input ref:f32=0.0
input seconds:f32=0.015625
input gap:f32=0.0
input dz:f32=0.0
input contact:f32=${heat?'0.25':'2.0'}
input leak:f32=0.125
input adjust:f32=1.0
input source:f32=1.0
input material:f32=${heat?'2.0':'0.25'}
input mode:i32=0
input custom:f32=0.0
input boost:f32=0.0
input churn:bool=false
input resetStep:bool=false
input renew:bool=false
input seed:f32=0.0
output status:i32=0
output residual:f32=0.0
output gain:f32=0.0
output autom:f32=0.0
output area:f32=0.0
output priority:i32=0
output rate:f32=0.0
${cells.map(a=>'output '+a+'v:f32=0.0\noutput '+a+'c:f32=0.0').join('\n')}
state signWord:f32=1.0
fn make(p:vec3,c:f32,k:f32)->e.Cell{${make}}
on tick(_dt){
  if resetStep{chain_reset()}
  signWord= -signWord
  let slide=if churn&&signWord<0.0 {0.5} else {dz}
  ${cells.map((a,i)=>'let '+a+'=make(vec3('+i+'.0'+(i>=m?'+gap,0.0,slide':',0.0,0.0')+'),'+((i%3)+1)+'.0'+(i===m?'*adjust':'')+','+(i===m?'material':heat?'2.0':'0.25')+')').join('\n  ')}
  let bath=${bath}
  let command=r.Choice{mode:mode,value:boost}
  let choice=if custom==0.0 {r.inherit()} else {r.add(custom)}
  let q=if renew{
    chain_from(${cells.join(',')},bath,seconds,source*signWord,command,choice,${list((_,i)=>'seed+'+i+'.0')})
  } else {chain(${cells.join(',')},bath,seconds,source*signWord,command,choice)}
  status=q.status
  residual=q.residual
  if status==0{
    ${cells.map(a=>a+'v=q.'+a+';'+a+'c=q.'+a+'_carry').join('\n    ')}
  }
}
on view(_a){camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}}
`;
}

// A slowly advancing interface, with 1,024 distinct positions per cycle.
// No two adjacent frames have the same matrix and it does not alternate.
export function drifting(n,options){
  return line(n,options)
    .replace('state signWord','state phase:f32=0.0\nstate signWord')
    .replace('let slide=if churn&&signWord<0.0 {0.5} else {dz}',
      'phase=if phase>=0.9990234375 {0.0} else {phase+0.0009765625}\n  let slide=if churn {phase} else {dz}');
}

// Rotate one half of a unit-cell chain about its interface normal.
// Only the overlap at the central seam can change.
export function tilted(n){
  return line(n,{heat:true})
    .replace('half:vec3(0.5)', 'half:vec3(0.5),rot:if churn&&signWord<0.0&&p.x>='+(n>>1)+'.0 {axis_angle(vec3(1.0,0.0,0.0),0.7853981633974483)} else {NO_ROTATION}')
    .replace('let slide=if churn&&signWord<0.0 {0.5} else {dz}','let slide=dz');
}
