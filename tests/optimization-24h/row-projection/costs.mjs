// Counterfactual source costs only. This study never executes candidate
// syntax. Any subsequent implementation has a separate acceptance test.
import {strict as assert} from 'node:assert';
import {measure} from '../trials/token-diff.mjs';
import {work,verify} from './fixtures.mjs';
const diff=(a,b)=>measure({x:a},{x:b});
const tok=s=>diff(s,s).full;
function replace(s,a,b){
 const t=s.replace(a,b);
 assert.notEqual(t,s);
 return t;
}
function compact(before,after){
 const {full,added,deleted,hunks}=diff(before,after);
 return {full,added,deleted,hunks};
}
const original=work('signal-gain');
const gainGroup=[
  'output gains:[i32]=[',
  '  bass "低频":0,',
  '  voice "中频":0,',
  '  treble "高频":0,',
  ']',
];
const indexed=replace(
  replace(
    replace(
      replace(original,'@choices("低频","中频","高频")','@choices(gains.labels)'),
      /output bass:i32=0\noutput voice:i32=0\noutput treble:i32=0/,gainGroup.join('\n')),
    /  bass=trim[^\n]*\n  voice=trim[^\n]*\n  treble=trim[^\n]*/,
    '  for i in 0..len(gains){gains[i]=trim+if band==i {gain} else {0}}'),
  /        \{key:"bass"[^\n]*\n        \{key:"voice"[^\n]*\n        \{key:"treble"[^\n]*\]\},/,
  '        for i in 0..len(gains){key:gains.names[i],label:gains.labels[i],path:gains.paths[i]}]},');
const oldMore=replace(
  replace(
    replace(
      replace(original,'"高频")','"高频","超高频")'),
      'output treble:i32=0','output treble:i32=0\noutput air:i32=0'),
    '  treble=trim+if band==2 {gain} else {0}',
    '  treble=trim+if band==2 {gain} else {0}\n  air=trim+if band==3 {gain} else {0}'),
  '"outputs.treble"}]},','"outputs.treble"},\n        {key:"air",label:"超高频",path:"outputs.air"}]},');
const newMore=replace(indexed,'  treble "高频":0,','  treble "高频":0,\n  air "超高频":0,');
const oldRename=original.replaceAll('高频','明亮频段');
const newRename=indexed.replaceAll('高频','明亮频段');
const heat=work('thermal-history');
const lag=i=>'  lag'+i+' "−'+i+' s":BASE,';
const lagGroup=['output lags:[vec2]=[',...Array.from({length:8},(_,i)=>lag(i+1)),']'];
const projection=[
  '          for i in 0..len(lags){',
  '            key:"ago{len(lags)-i}",label:lags.labels[len(lags)-1-i],',
  '            hot:binding(lags[len(lags)-1-i].x),cold:binding(lags[len(lags)-1-i].y)},',
];
const grouped=replace(
  replace(
    replace(heat,/output lag1:vec2=BASE[\s\S]*?output lag8:vec2=BASE/,lagGroup.join('\n')),
    /  lag1=ago\(1\)[\s\S]*?  lag8=ago\(8\)/,
    '  for i in 0..len(lags){lags[i]=ago(i+1)}'),
  /          \{key:"ago8"[\s\S]*?          \{key:"ago1"[^\n]*/,
  projection.join('\n'));
const nine=s=>replace(replace(s,'COUNT:i32=481','COUNT:i32=541'),'过去 8 秒的温度','过去 9 秒的温度');
const oldNine=replace(
  replace(
    replace(nine(heat),'output lag8:vec2=BASE','output lag8:vec2=BASE\noutput lag9:vec2=BASE'),
    '  lag8=ago(8)','  lag8=ago(8)\n  lag9=ago(9)'),
  '          {key:"ago8"',
  '          {key:"ago9",label:"−9 s",hot:"{outputs.lag9.0}",cold:"{outputs.lag9.1}"},\n          {key:"ago8"');
const newNine=replace(nine(grouped),lag(8),lag(8)+'\n'+lag(9));
const families={
  signal:{before:tok(original),migration:compact(original,indexed),
    renameOld:compact(original,oldRename),renameNew:compact(indexed,newRename),
    appendOld:compact(original,oldMore),appendNew:compact(indexed,newMore)},
  heat:{before:tok(heat),migration:compact(heat,grouped),
    appendOld:compact(heat,oldNine),appendNew:compact(grouped,newNine)},
};
function test(name,px,next,color,align,func){
  const original=work(name);
  assert(!original.includes(func+'('));
  const marker=','+px+'.0,'+color+','+align+',';
  const change=','+next+'.0,'+color+','+align+',';
  const target=s=>s.trimStart().startsWith('text(')&&s.includes(marker);
  const match=original.split('\n').filter(target);
  const helper='fn '+func+'(p:vec2,c:vec4,s:@format){text(p,'+px+'.0,c,'+align+',s)}';
  const candidate=original.split('\n').map(s=>target(s)?
    s.replace('text(',func+'(').replace(marker,','+color+','):s).join('\n').replace('on view(',helper+'\non view(');
  assert(candidate.includes(helper));
  const oldEdit=original.split('\n').map(s=>target(s)?s.replace(marker,change):s).join('\n');
  const newEdit=candidate.replace(helper,helper.replace(','+px+'.0,',','+next+'.0,'));
  const shared='const '+func+'Size='+px+'.0';
  const replacement=','+func+'Size,'+color+','+align+',';
  const bySize=original.split('\n').map(s=>target(s)?s.replace(marker,replacement):s).join('\n')
    .replace('on view(',shared+'\non view(');
  const bySizeEdit=bySize.replace(shared,shared.replace('='+px+'.0','='+next+'.0'));
  return {calls:match.length,old:tok(original),migration:compact(original,candidate),
    sharedMigration:compact(original,bySize),sharedEdit:compact(bySize,bySizeEdit),
    editOld:compact(original,oldEdit),editNew:compact(candidate,newEdit)};
}
const format={binary:test('binary',20,21,'soft','LEFT','caption'),press:test('press',86,88,'paper','CENTER','imprint')};

// Measure equivalent edits to public examples. Keep untouched lines and
// standalone numeric arguments unchanged in the contextual vector variant.
const binary=work('binary');
const usual=replace(binary,/text\(vec2\(70\.0,266\.0\)/g,'text(vec2(72.0,266.0)');
const shorter=replace(usual,/text\(vec2\(72\.0,266\.0\)/g,'text((72,266)');
const geometry=work('heat-contact');
const oldBoundary='  return field.Cell{lo:vec3(-0.025,-0.006,-0.025),hi:vec3(0.025,0.006,0.025),k:4.0}';
const newBoundary=oldBoundary.replace('k:4.0','k:5.0');
const vectors={
  binary:{explicit:compact(binary,usual),candidate:compact(binary,shorter)},
  contact:{explicit:compact(geometry,replace(geometry,oldBoundary,newBoundary)),
    candidate:compact(geometry,replace(geometry,oldBoundary,newBoundary.replaceAll('vec3(', '(')))},
};
verify('costs',{encoding:'o200k_base',vectors,families,format});
