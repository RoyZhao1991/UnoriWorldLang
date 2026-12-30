import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {ROOT,overlay} from './util.mjs';
import {check} from './heat-contact-audit.mjs';

export const file=join(ROOT,'examples/heat-contact/trials.wl');
export const original=readFileSync(file,'utf8');
const assetNotices=[readFileSync(join(ROOT,'examples/heat-contact/fonts/OFL.txt'),'utf8')];
const trial=(id,label,lift,slide,ceramic=false,isolate=false)=>({id,label,changes:{lift,slide,ceramic,isolate}});
const presets=[
  trial('flush','贴合',0,0),trial('shift','错位',0,32),trial('gap','分离',20,0),
  trial('swap','换材',0,0,true),trial('barrier','隔热',0,0,false,true)
];
const extra=trial('offset','偏置',0,17,true);
const variants={
  original:{source:original,rows:presets},
  extend:{
    source:original.replace('  swap "换材"', '  offset "偏置":(0,17,true,false),\n  swap "换材"'),
    rows:presets.toSpliced(3,0,extra)
  },
  reorder:{
    source:original.replace(/  flush [^\n]+\n  shift [^\n]+/, '  shift "错位":(0,27,false,false),\n  flush "贴合":(0,0,false,false),'),
    rows:[trial('shift','错位',0,27),presets[0],...presets.slice(2)]
  }
};
export function sources(variant='original'){
  const {source,rows}=variants[variant];
  const fields=rows.map(({id,label,changes:{lift,slide,ceramic,isolate}},i)=>
    '        {id:"'+id+'",kind:"action",label:"'+label+'",action:"set",active:"outputs.scenario",equals:'+i+
    ',changes:{lift:'+lift+',slide:'+slide+',ceramic:'+ceramic+',isolate:'+isolate+'}}');
  const manual=source.replace(/        for i in 0\.\.len\(trials\)\{[\s\S]+?\n        \}/,fields.join(',\n'));
  assert.notEqual(source,manual);
  if(variant!=='original')assert.notEqual(source,original);
  return {source,manual,rows};
}
export function buildTrial(source=original,opt=true,release=true){
  const c=compile(file,{readFile:overlay({[file]:source}),opt,portable:true,release,assetNotices,verify:validate});
  assert.deepEqual(c.diags.json(),[]);
  if(opt)assert.ok(c.proof.ok);
  assert.equal(c.report.networks[0].spatial.candidates.length,6);
  return c;
}
export function sweepTrial(c,rows){
  const w=instantiate(c);w.init();
  const {api}=ports(w);
  const first=api.read();
  let cases=0,hits=0,temp=0,flow=0,power=0,residual=0;
  for(const isolate of [false,true])for(const ceramic of [false,true])
    for(let lift=0;lift<=30;lift++)for(let slide=0;slide<=45;slide++){
      const u={lift,slide,ceramic,isolate};
      api.write(u);w.tick();
      const o=api.read(),r=check(u,o);
      temp=Math.max(temp,r.temp);flow=Math.max(flow,r.flow);
      power=Math.max(power,r.power);residual=Math.max(residual,r.residual);
      const expected=rows.findIndex(row=>Object.entries(row.changes).every(([k,v])=>u[k]===v));
      assert.equal(o.scenario,expected);
      if(expected>=0)hits++;
      cases++;
    }
  assert.equal(cases,5704);
  assert.equal(hits,rows.length);
  api.write(presets[0].changes);w.tick();
  const restored=api.read();
  assert.deepEqual({...restored,updates:first.updates},first);
  for(let i=0;i<60;i++){
    api.write({aspect:.45+i/30});w.tick();
    assert.equal(api.read().updates,restored.updates);
  }
  return {cases,hits,temp,flow,power,residual};
}

export function verifyStep(step,rows){
  const {u,o,errors,issue,notes,labels,hits,active,raw,shown,caption,font}=step;
  check(u,o);
  assert.equal(issue,null);assert.deepEqual(errors,[]);
  assert.match(font,/Unori Sans 02/);
  assert.deepEqual(labels,rows.map(r=>r.label));
  assert.ok(hits.every(Boolean),JSON.stringify(hits));
  const i=rows.findIndex(r=>Object.entries(r.changes).every(([k,v])=>u[k]===v));
  assert.equal(o.scenario,i);
  assert.deepEqual(active,i<0?[]:[rows[i].id]);
  assert.deepEqual(raw,[o.hot,o.top,o.bottom]);
  assert.deepEqual(shown,raw.map(x=>x.toFixed(1)));
  assert.ok(caption.includes(o.watts.toFixed(1)+' W')&&caption.includes(o.area.toFixed(1)+' cm²'));
  let end=0;
  for(const [j,n] of notes.entries()){
    assert.equal(n.status,'placed');
    assert.deepEqual(n.at,[o.topPin,o.corePin,o.padPin][j]);
    assert.ok(n.text.includes([o.top,o.hot,o.bottom][j].toFixed(1)+' °C'));
    assert.ok(n.box[0]>=0&&n.box[1]>=end&&n.box[0]+n.box[2]<=1.00001&&n.box[1]+n.box[3]<=1);
    end=n.box[1]+n.box[3];
  }
}
