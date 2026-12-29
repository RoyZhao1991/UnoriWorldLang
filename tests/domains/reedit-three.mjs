// Run from the repository with js-tiktoken available. Pass --write to refresh
// the CPU comparison. Original sources stay on disk, edits stay in memory.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {ROOT,overlay} from '../util.mjs';
import {names,sequence} from '../orbit-edit/common.mjs';
import {compile} from '../../src/compile.mjs';
import {instantiate} from '../../wl.mjs';
import {validate} from '../../verify/index.mjs';
import {connect,drive} from '../../examples/orbit-edit/three/drive.mjs';

const read=file=>readFileSync(join(ROOT,file),'utf8');
const frozen=JSON.parse(read('evidence/domains/reedit.json'));
const {after:r,before,domains:world}=frozen;
assert.deepEqual(r,{min:.25,max:.875,step:.025,initial:.625,up:'KeyW',down:'KeyS',hint:'WS'});
const dir='examples/orbit-edit/three',edits={
  'controls.mjs':[
    {oldLine:'  let stiffness=.5,fifth=false;',newLine:'  let stiffness=.625,fifth=false;'},
    {oldLine:"    if(k==='ArrowUp')stiffness=Math.min(1,stiffness+.125);",
     newLine:"    if(k==='KeyW')stiffness=Math.min(.875,Math.fround(stiffness+.025));"},
    {oldLine:"    if(k==='ArrowDown')stiffness=Math.max(.125,stiffness-.125);",
     newLine:"    if(k==='KeyS')stiffness=Math.max(.25,Math.fround(stiffness-.025));"},
    {oldLine:'      stiffness=.5;',newLine:'      stiffness=.625;'}
  ],
  'index.html':[
    {oldLine:'  M 切换规律　↑↓ 调刚度　空格 暂停或继续　0 重置规律和刚度',
     newLine:'  M 切换规律　WS 调刚度　空格 暂停或继续　0 重置规律和刚度'}
  ]
};
const tokenizer=createRequire(import.meta.url)('js-tiktoken').getEncoding(frozen.encoding);
const size=s=>({lines:s.split('\n').length-1,bytes:Buffer.byteLength(s),tokens:tokenizer.encode(s).length});
const measure=s=>({...size(s),sha256:createHash('sha256').update(s).digest('hex')});
function edit(file,changes){
  const source=read(file),lines=source.split('\n');
  assert.ok(source.endsWith('\n'));
  for(const {oldLine,newLine} of changes){
    const i=lines.indexOf(oldLine);
    assert.ok(i>=0&&i===lines.lastIndexOf(oldLine)&&!lines.includes(newLine),oldLine);
    lines[i]=newLine;
  }
  const final=lines.join('\n');
  const {status,stdout}=spawnSync('git',['diff','--no-index','--no-color','--no-ext-diff','--minimal','--unified=0','--',file,'-'],
    {cwd:ROOT,input:final,encoding:'utf8'});
  assert.equal(status,+!!changes.length);
  const diff=stdout.slice(stdout.indexOf('@@ ')).split('\n');
  const blocks=diff.filter(line=>line.startsWith('@@')).map(line=>line.split('@@')[1].trim());
  const delta=(sign,field)=>{
    const out=diff.filter(line=>line.startsWith(sign)).map(line=>line.slice(1));
    assert.deepEqual(out,changes.map(e=>e[field]));
    return size(out.map(line=>line+'\n').join(''));
  };
  return {final,stats:{base:measure(source),final:measure(final),added:delta('+','newLine'),
    removed:delta('-','oldLine'),locations:blocks.length,blocks}};
}

function bundle(changes){
  const files=readdirSync(join(ROOT,dir)).sort(),src={},records={};
  assert.deepEqual(files,['controls.mjs','drive.mjs','gallery.wgsl','index.html','three.mjs']);
  const stats={files:files.length,changed:Object.keys(changes),locations:0};
  for(const name of files){
    const item=edit(join(dir,name),changes[name]??[]);
    src[name]=item.final;
    records[name]=item.stats;
    stats.locations+=item.stats.locations;
    for(const group of ['base','final','added','removed']){
      stats[group]??=size('');
      for(const k of Object.keys(stats[group]))stats[group][k]+=item.stats[group][k];
    }
  }
  stats.netTokens=stats.final.tokens-stats.base.tokens;
  return {src,stats:{...stats,records}};
}

const wl=edit(world.file,world.edits);
for(const [key,value] of Object.entries(wl.stats))assert.deepEqual(value,world[key]);
const path=join(ROOT,world.file);
const c=compile(path,{readFile:overlay({[path]:wl.final}),portable:true,verify:validate});
assert.deepEqual(c.diags.json(),[]);assert.ok(c.proof.ok&&!c.meta.universe.adaptive);
const p=instantiate(c);
const {src,stats:three}=bundle(edits);
// Cost and drift if the original JS arithmetic is left at binary64.
const plain=structuredClone(edits);
for(const entry of plain['controls.mjs'])
  entry.newLine=entry.newLine.replace(/Math\.fround\((stiffness[+-]\.025)\)/,'$1');
const doubles=bundle(plain);
const controls=async code=>(await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))).controls;
const single=await controls(src['controls.mjs']),double=await controls(doubles.src['controls.mjs']);

// Exhaust the finite set of reachable f32 stiffness values, including those
// separated by rounding history at the same displayed decimal position.
function closure(){
  const f=Math.fround,reachable=new Set([r.initial]);
  for(const k of reachable)for(const direction of [-1,1]){
    const x=f(k+direction*r.step),rounded=f(k+direction*f(r.step));
    assert.equal(x,rounded);
    reachable.add(Math.max(r.min,Math.min(r.max,x)));
  }
  return {values:reachable.size,transitions:2*reachable.size};
}

// Load the actual page script and supply its imports and external I/O. Its
// keyboard queue, motion, step() and output formatter execute unmodified.
const page=src['index.html'];
assert.ok(page.includes('WS 调刚度')&&!page.includes('↑↓'));
const script=page.match(/<script type="module">([\s\S]*?)<\/script>/)[1].replace(/^import .*$/gm,'');
const AsyncFunction=(async()=>{}).constructor;
const setup=new AsyncFunction('controls','connect','drive','three','document','location','fetch','addEventListener','globalThis',script);
async function player(controls){
  let onKey,pose;
  const target={},output={},scene={draw:data=>{pose=data.slice()}};
  await setup(controls,connect,drive,()=>scene,{querySelector:()=>output},{search:'?manual'},
    ()=>({text:()=>src['gallery.wgsl']}),(name,fn)=>{assert.equal(name,'keydown');onKey=fn;},target);
  return key=>{
    if(key)onKey({code:key,preventDefault(){}});
    target.start.step();
    return {state:[...scene.pose,...scene.motion],text:output.value,pose};
  };
}
const stats={steps:0,states:names.length,paused:0,resets:0,positions:0,maxGridError:0,closure:closure()};
const drift={stepsWithDifferentState:0,differentReadouts:0,maxStiffness:0,maxAngle:0};
const start=Math.round((r.initial-r.min)/r.step),end=Math.round((r.max-r.min)/r.step);
const mapped=sequence.map(key=>key===before.up?r.up:key===before.down?r.down:key);
stats.positions=end+1;
for(const reverse of [false,true])for(const quintic of [false,true])for(let slot=0;slot<=end;slot++){
  const tick=await player(single),raw=await player(double);
  p.init();
  let index=start;
  const path=['Space',reverse?'KeyR':'',quintic?'KeyM':'',
    ...Array(Math.abs(slot-start)).fill(slot<start?r.down:r.up),'Space',...Array(592).fill(''),
    'Space',...Array(end+3).fill(r.up),...Array(end+3).fill(r.down),'Digit0',...mapped];
  for(const key of path){
    if(key){p.key(key,1);p.key(key,0);}
    p.tick();p.view(0,1280,720);
    const state=names.map(n=>p.state('main.'+n));
    const texts=p.drain().hud.filter(x=>x.text!==undefined).map(x=>x.text);
    const a=tick(key),b=raw(key);
    assert.deepEqual(a.state,state);
    const {addr,words}=p.meta.layout.uniforms;
    assert.deepEqual(a.pose,Array.from(p.f32.subarray(addr>>2,(addr>>2)+words)));
    assert.equal(a.text.replace(/\s|·/g,''),texts.slice(0,3).join('').replace(/\s/g,''));
    assert.ok(texts[3].includes('WS  刚度'));assert.equal(state[11],0);
    if(key===r.up)index=Math.min(end,index+1);
    if(key===r.down)index=Math.max(0,index-1);
    if(key==='Digit0'){index=start;stats.resets++;}
    stats.maxGridError=Math.max(stats.maxGridError,Math.abs(state[6]-(r.min+r.step*index)));
    if(!state[4])stats.paused++;
    stats.steps++;
    if(b.state.some((v,i)=>v!==state[i]))drift.stepsWithDifferentState++;
    if(a.text!==b.text)drift.differentReadouts++;
    drift.maxStiffness=Math.max(drift.maxStiffness,Math.abs(b.state[6]-state[6]));
    drift.maxAngle=Math.max(drift.maxAngle,Math.abs(b.state[8]-state[8]));
  }
}
for(const k of ['steps','states','paused','resets','positions','maxGridError'])assert.equal(stats[k],frozen.updated[k]);
const result={
  scope:'One scripted follow-up. CPU state, draw inputs and text at tick boundaries. No GPU, pixel, interpolation, AI billing or blind test.',
  encoding:frozen.encoding,method:frozen.method+' Token counts summed per file. Only spacing and the middle dot are ignored in dynamic text.',
  worldEvidence:'evidence/domains/reedit.json',worldFinalSha256:world.final.sha256,dir,edits,three,
  savings:{added:1-world.added.tokens/three.added.tokens,full:1-world.final.tokens/three.final.tokens},
  comparison:stats,
  binary64Alternative:{note:'Same edits without rounding the updated stiffness to f32. Changes numerical behavior.',
    added:doubles.stats.added,final:doubles.stats.final,...drift}
};
if(process.argv.includes('--write'))
  writeFileSync(join(ROOT,'evidence/domains/reedit-three.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result,null,2));
