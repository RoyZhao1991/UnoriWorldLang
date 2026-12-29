// New tasks outside the six frozen trials. Paired source/transport counts,
// no model-token claim. No writes to source files, timing or GPU execution.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {ROOT} from '../../util.mjs';
import {editSession,replaceAnchors} from '../../../src/edit-session.mjs';
import {checkOnly,defaultRead} from '../../../src/compile.mjs';
const enc=createRequire(import.meta.url)('js-tiktoken').getEncoding('o200k_base');
const tokens=text=>enc.encode(text).length;
const size=x=>tokens(JSON.stringify(x));
const hash=x=>createHash('sha256').update(x).digest('hex');
const out=join(ROOT,'evidence/optimization-24h/language/context.json');
const text=(c,match)=>c.sites.find(v=>match.test(v.text))?.text;
const contains=(c,...patterns)=>patterns.every(p=>text(c,p));
const risk=(c,match)=>match.test(c.risks.join(' '));

// The edit requests use only fragments returned by the query. A nonunique
// fragment fails the normal session replacement, never a first-hit rewrite.
const tasks=[
  {id:'A',example:'gauge',files:['main.wl','dial.wl'],context:'dial.height',
    ready:c=>contains(c,/pub fn height/,/height=dial\.height/,/let level=height/),
    change(c){
      const fn=text(c,/pub fn height/);assert.match(fn,/0\.52\*sin/);
      return {file:'dial.wl',replace:[['height(t:f32)','height(t:f32,amplitude:f32=0.52)'],['0.52*sin','amplitude*sin']]};
    }},
  {id:'B',example:'charge-relay',context:'relay.contact',hold:'choose relation and law',
    ready:c=>contains(c,/override \(gate,right\)=contact/,/probe incoming/,/status=relay/,/let rule=if insulate/)&&risk(c,/Network/)},
  {id:'C',example:'linked',context:['main.dots','presentation.reading'],
    ready:c=>contains(c,/output dots:i32/,/dots=i32\(load/,/当前负荷/),
    change(c){
      const site=text(c,/当前负荷/);
      assert.ok(!site.includes('outputs.dots'));
      return {replace:[[site,site.replace(' MW',' MW　光点 {outputs.dots} 个')]]};
    }},
  {id:'D',example:'grain',context:'main.pattern',hold:'identify the action and review free text',
    ready:c=>contains(c,/on key "Digit1"/,/on key "Digit2"/,/on key "Digit3"/)&&risk(c,/KeyG/)&&risk(c,/free-text/)},
  {id:'E',example:'oscillator',context:'main.stiffness',
    ready:c=>contains(c,/input stiffness/,/max:36\.0/,/omega=osc\.natural/,/osc\.viscous/,/osc\.energy/)&&risk(c,/raw host/),
    change(c){
      const control=text(c,/max:36\.0/);
      return {replace:[[control,control.replace('max:36.0','max:72.0')]]};
    }},
  {id:'F',example:'filament',context:'Cable.surface.glow',
    ready:c=>contains(c,/let glow=gold/,/glow:glow,clearcoat/,/uniform gold/,/gold=#ffdfa7/)&&risk(c,/GPU/),
    change(c){
      assert.ok(!text(c,/material Ground|let glow=exp/));
      const slot=text(c,/uniform gold/),frame=text(c,/gold=#ffdfa7/);
      return {replace:[[slot,'input emission=1.0\nuniform gain=1.0\n'+slot],
        [frame,'gain=emission;'+frame],['glow:glow,clearcoat','glow:glow*gain,clearcoat']]};
    }},
  {id:'G',example:'press',context:{at:['main.wl',31,5]},
    ready:c=>contains(c,/fn registerMark/,/chapter == 0 && w > 950\.0/)&&c.sites.filter(s=>s.role==='call').length===4,
    change(c){
      const fn=text(c,/fn registerMark/);
      const call=c.sites.find(s=>s.role==='call'&&s.at[1]===31).text;
      assert.match(call,/170\.0,-177\.0/);
      return {replace:[[fn,fn.replace('paper:vec4)','paper:vec4,scale:f32=1.0)').replace(/\b(7\.0|5\.5|14\.0|1\.5)\b/g,'$1*scale')],
        [call,call.slice(0,-1)+',1.2)']]};
    }},
  {id:'H',example:'light-lab',context:'main.angle',hold:'define the grazing-incidence policy',
    ready:c=>risk(c,/positive z propagation/)&&risk(c,/@on_change/)&&
      contains(c,/max:60/,/incoming=vec3/,/hit=pane\(/,/status=pane_status/)}
];

function verify(task){
  const folder=join(ROOT,'examples',task.example),file=join(folder,'main.wl');
  const selected=task.files??['main.wl'];
  const authored=Object.fromEntries(selected.map(n=>[n,defaultRead(join(folder,n))]));
  const request=editSession(file,{semantic:true});
  const pages=[];
  let context=task.context,answer;
  for(;;){
    const input={context},reply=request(input).context;
    assert.ok(reply.ok,task.id+' '+JSON.stringify(reply));
    assert.ok(JSON.stringify(reply).length<=2600);
    pages.push({request:size(input),reply:size(reply),hash:hash(JSON.stringify(reply))});
    answer=answer?{...reply,sites:[...answer.sites,...reply.sites]}:reply;
    if(task.ready(answer))break;
    assert.ok(reply.next>0,task.id+' '+JSON.stringify(answer));
    context={...(task.context.at?task.context:{symbol:task.context}),offset:reply.next};
  }
  const record={id:task.id,example:task.example,
    sources:Object.fromEntries(selected.map(n=>[n,hash(authored[n])])),
    fullSource:Object.values(authored).reduce((n,t)=>n+tokens(t),0),
    pages,context:pages.reduce((n,p)=>n+p.request+p.reply,0)};
  if(!task.change)return {...record,hold:task.hold};
  const change=task.change(answer),name=change.file??'main.wl',path=join(dirname(file),name);
  const before=authored[name];
  for(const [from]of change.replace)assert.ok(answer.sites.some(s=>s.at?.[0]===name&&s.text?.includes(from)),from);
  const after=replaceAnchors(before,change.replace);
  assert.notEqual(before,after);
  const d=request(change),fresh=checkOnly(file,{readFile:p=>p===path?after:defaultRead(p)});
  assert.deepEqual(d.json(),fresh.json());
  assert.equal(d.errors.length,0,d.render());
  const restored=request({file:name,text:null});
  assert.equal(restored.errors.length,0);
  assert.equal(hash(JSON.stringify(request({context:task.context}).context)),record.pages[0].hash);
  return {...record,edit:{request:size(change),reply:size({ok:true,diagnostics:d.json(),...d.incremental}),
    pairs:change.replace.length,source:hash(after),freshEqual:true,undo:true}};
}

const records=[];
for(const task of tasks){
  try{
    const r=verify(task);records.push(r);
    console.log(r.id,r.example,r.fullSource,r.context,r.pages.length,r.edit?.request??r.hold);
  }catch(error){
    if(!process.argv.includes('--preview')||process.argv.includes('--record'))throw error;
    console.error('Failed',task.id,task.example,error.message);
    process.exitCode=1;
  }
}
const report={method:'Manual, previously untried edits. Full authored files vs serialized context requests plus replies in o200k_base. Standard library excluded from full files. Separate session edit traffic. No AI billing, blind pass-rate, rendered output or timing claim.',records};
if(process.argv.includes('--record'))writeFileSync(out,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
else if(!process.argv.includes('--preview'))assert.deepEqual(report,JSON.parse(readFileSync(out)));
