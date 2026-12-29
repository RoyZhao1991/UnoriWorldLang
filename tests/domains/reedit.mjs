// One declared follow-up task, applied in memory to both complete WL sources.
// Run with js-tiktoken on Node's module path. Pass --write to refresh evidence.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {ROOT,overlay} from '../util.mjs';
import {names,sequence} from '../orbit-edit/common.mjs';
import {compile} from '../../src/compile.mjs';
import {validate} from '../../verify/index.mjs';
import {instantiate} from '../../wl.mjs';

const tokenizer=createRequire(import.meta.url)('js-tiktoken').getEncoding('o200k_base');
const sha=s=>createHash('sha256').update(s).digest('hex');
const size=s=>({lines:s.split('\n').length-1,bytes:Buffer.byteLength(s),tokens:tokenizer.encode(s).length});
const before={min:.125,max:1,step:.125,initial:.5,up:'ArrowUp',down:'ArrowDown',hint:'↑↓'};
const after={min:.25,max:.875,step:.025,initial:.625,up:'KeyW',down:'KeyS',hint:'WS'};

// Use entire physical lines for replacements. Check the unchanged lines, then
// independently recover the edit cost via the same diff as orbit-edit/cost.
function variant(file,changes){
  const path=join(ROOT,file),source=readFileSync(path,'utf8');
  assert.ok(source.endsWith('\n'));
  const lines=source.split('\n'),edits=[];
  for(const [oldLine,newLine] of changes){
    const i=lines.indexOf(oldLine);
    assert.ok(i!==-1&&i===lines.lastIndexOf(oldLine)&&!lines.includes(newLine),oldLine);
    lines[i]=newLine;
    edits.push({line:i+1,oldLine,newLine});
  }
  const edited=lines.join('\n');
  const {stdout,status}=spawnSync('git',['diff','--no-index','--no-color','--no-ext-diff','--minimal','--unified=0','--',path,'-'],
    {input:edited,encoding:'utf8'});
  assert.equal(status,1);
  const diff=stdout.slice(stdout.indexOf('@@ ')).split('\n');
  const blocks=diff.filter(line=>line.startsWith('@@')).map(line=>line.split('@@')[1].trim());
  function changed(prefix,field){
    const result=diff.filter(line=>line.startsWith(prefix)).map(line=>line.slice(1));
    assert.deepEqual(result,edits.map(e=>e[field]));
    return size(result.join('\n')+'\n');
  }
  const base={...size(source),sha256:sha(source)},final={...size(edited),sha256:sha(edited)};
  const stats={file,base,final,added:changed('+','newLine'),removed:changed('-','oldLine'),
    netTokens:final.tokens-base.tokens,locations:blocks.length,blocks,edits};
  const build=text=>{
    const c=compile(path,{readFile:overlay({[path]:text}),portable:true,verify:validate});
    assert.deepEqual(c.diags.json(),[]);
    assert.ok(c.proof.ok&&!c.meta.universe.adaptive);
    assert.deepEqual(Object.keys(c.meta.state).sort(),names.map(n=>'main.'+n).sort());
    return {p:instantiate(c),shader:c.wgsl};
  };
  const original=build(source),updated=build(edited);
  assert.equal(original.shader,updated.shader);
  return {stats,original,updated};
}

const domains=variant('examples/orbit-domains/world/main.wl',[
  ['@range(0.125,1.0,0.125) @keys("ArrowUp","ArrowDown") @reset("Digit0") state k:f32=0.5',
   '@range(0.25,0.875,0.025) @keys("KeyW","KeyS") @reset("Digit0") state k:f32=0.625']
]);
const explicit=variant('tests/orbit-edit/revised/world/main.wl',[
  ['state k:f32=0.5','state k:f32=0.625'],
  ['on key "ArrowUp" down {k=min(1.0,k+0.125)}','on key "KeyW" down {k=min(0.875,k+0.025)}'],
  ['on key "ArrowDown" down {k=max(0.125,k-0.125)}','on key "KeyS" down {k=max(0.25,k-0.025)}'],
  ['  k=0.5','  k=0.625'],
  ['  text(vec2(46.0,659.0),17.0,ink,LEFT,"M  切换规律     ↑↓  刚度     空格  暂停或继续     0  复位")',
   '  text(vec2(46.0,659.0),17.0,ink,LEFT,"M  切换规律     WS  刚度     空格  暂停或继续     0  复位")']
]);

function compare(stage,r,retired){
  const a=domains[stage],b=explicit[stage];
  // The two originals assign different function ordinals to the sky.
  // Only alpha-rename that identifier, with one definition and one call.
  const sky=wgsl=>{
    const names=wgsl.match(/\bf_\d+_sky\b/g);
    assert.equal(names.length,2);assert.equal(names[0],names[1]);
    return names[0];
  };
  const skyA=sky(a.shader),skyB=sky(b.shader);
  assert.equal(a.shader,b.shader.replaceAll(skyB,skyA));
  const programs=[a.p,b.p];
  for(const p of programs){
    for(const key of [r.up,r.down,'Digit0','KeyM'])assert.ok(Object.hasOwn(p.meta.keys,key));
    for(const key of [retired.up,retired.down])assert.ok(!Object.hasOwn(p.meta.keys,key));
  }
  const start=Math.round((r.initial-r.min)/r.step),end=Math.round((r.max-r.min)/r.step);
  const mapped=sequence.map(key=>key===before.up?r.up:key===before.down?r.down:key);
  const summary={wgslSha256:[sha(a.shader),sha(b.shader)],skyNames:[skyA,skyB],steps:0,paused:0,interpolated:0,resets:0,states:names.length,commands:0,
    positions:end+1,maxGridError:0};
  // Every nominal setting in each direction and both laws. Include wraparound,
  // both clamps, resets, interpolation and changes to pre-existing controls.
  for(const reverse of [false,true])for(const quintic of [false,true])for(let slot=0;slot<=end;slot++){
    let index=start,live=true,fifth=false;
    for(const p of programs){p.init();assert.equal(p.state('main.k'),r.initial);}
    const path=['Space',reverse?'KeyR':'',quintic?'KeyM':'',
      ...Array(Math.abs(slot-start)).fill(slot<start?r.down:r.up),'Space',...Array(592).fill(''),
      'Space',...Array(end+3).fill(r.up),...Array(end+3).fill(r.down),'Digit0',...mapped];
    for(const key of path){
      if(key===r.up)index=Math.min(end,index+1);
      if(key===r.down)index=Math.max(0,index-1);
      if(key==='Space')live=!live;
      if(key==='KeyM')fifth=!fifth;
      if(key==='Digit0'){index=start;fifth=false;summary.resets++;}
      const alpha=(summary.steps%4)/4;
      const frames=programs.map(p=>{
        if(key){p.key(key,1);p.key(key,0);}
        p.tick();p.view(alpha,1280,720);
        const state=names.map(n=>p.state('main.'+n));
        const buffers=['frame','cam','uniforms'].map(id=>{
          const {addr,words}=p.meta.layout[id];
          return p.i32.subarray(addr>>2,(addr>>2)+words);
        });
        return {state,buffers,commands:p.drain()};
      });
      assert.deepEqual(frames[0],frames[1]);
      const {state,commands}=frames[0],k=state[6];
      assert.equal(state[4],+live);assert.equal(state[7],+fifth);
      assert.equal(state[11],0);assert.ok(Math.abs(state[10])<=5e-7);
      assert.ok(k>=r.min&&k<=r.max);
      if(key==='Digit0')assert.equal(k,r.initial);
      // An integer lattice models the requested decimal steps independently
      // of cumulative f32 rounding in the two programs.
      const nominal=r.min+index*r.step,err=Math.abs(k-nominal);
      assert.ok(err<=1e-6);
      summary.maxGridError=Math.max(summary.maxGridError,err);
      const texts=commands.hud.filter(x=>x.text!==undefined).map(x=>x.text);
      assert.equal(texts[0],fifth?'五次':'三次');
      assert.equal(texts[1],live?'运行':'暂停');
      assert.ok(texts[2].startsWith('k = '+nominal.toFixed(3)+'     θ = '));
      assert.equal(texts[3],'M  切换规律     '+r.hint+'  刚度     空格  暂停或继续     0  复位');
      summary.commands+=commands.hud.length;
      summary.steps++;
      if(!live)summary.paused++;
      if(live&&alpha)summary.interpolated++;
    }
  }
  return summary;
}
const result={
  scope:'One scripted within-WorldLang follow-up. No blind trial, AI billing, framework comparison or browser pixel test.',
  encoding:'o200k_base',method:'Whole added/removed lines including LF, git diff --no-index --minimal -U0. Locations count zero-context hunks.',
  before,after,domains:domains.stats,explicit:explicit.stats,
  original:compare('original',before,after),updated:compare('updated',after,before)
};
if(process.argv.includes('--write')){
  const dest=join(ROOT,'evidence/domains');
  mkdirSync(dest,{recursive:true});
  writeFileSync(join(dest,'reedit.json'),JSON.stringify(result,null,2)+'\n');
}
console.log(JSON.stringify(result,null,2));
