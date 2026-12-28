// Exercise the public compiler with the original constant-normal pair and
// the same scene with spatially varying glass. A central probe can be absent
// or locally flat. Neither case rules out a second, isolated aperture.
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT,overlay} from '../util.mjs';
import {replayFoldArchive} from '../guided-history.mjs';
import {compile} from '../../src/compile.mjs';
import {validate} from '../../verify/index.mjs';
import {instantiate} from '../../wl.mjs';
import {webPage} from '../../src/web.mjs';
import {openPages,digest} from '../scatter-beam.mjs';
import {frame} from '../grazing-replay.mjs';
import {press} from '../resident-rays.mjs';
import {displayed} from '../ray-linear.mjs';

const [mode='--audit',dir=join(ROOT,'evidence/fold-flux'),...rest]=process.argv.slice(2);
replayFoldArchive(import.meta.url,mode,dir);
assert.ok(['--run','--audit','--check'].includes(mode)&&!rest.length,'offaxis.mjs --run DIR | --audit [DIR] | --check');
const file=join(dir,'offaxis.json'),width=320,height=180,x=160,y=89;
const steps=[
  ['',0,1],['KeyF',0,0],['KeyN',1,0],['KeyF',1,1],['KeyR',0,1]
];
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const unit=a=>a.map(v=>v/Math.hypot(...a));
const add=(a,b,t=1)=>a.map((v,i)=>v+t*b[i]);
const sun=[.6,0,-.8],z=[0,0,1],glass=unit([.6,0,-Math.sqrt(1.89)]);
// Unfold the mirror and intersect the receiver at the chosen pixel centre.
const P=13.996*Math.tan(.05)/height,eye=unit([P,P,13.996]);
function transmit(n,ci,ct){
  const s=(ci-n*ct)/(ci+n*ct),p=(n*ci-ct)/(n*ci+ct);
  return 1-(s*s+p*p)*.5;
}
function snell(d,n,eta){
  const c=-dot(d,n);
  return add(d.map(v=>v*eta),n,eta*c-Math.sqrt(1-eta*eta*(1-c*c)));
}
function radiance(d,n){
  const pass=n?transmit(1.5,-dot(n,d),-dot(n,glass))*transmit(1/1.5,-glass[2],.8):1;
  const edge=.8*(1-dot(eye,d))-.5;
  const diffuse=(1+edge*(1-eye[2])**5)*(1+edge*(1+d[2])**5);
  // Both plate surfaces have constant normals to first order here. Their
  // footprint is translated without area change, even for the tilted prism.
  return [.5,.6,.7].map(a=>a*.45*.8*diffuse*pass);
}
function reference(count,source){
  const angle=count===9?0:Math.PI/4;
  const d=unit([.6+.1*Math.sin(angle),.125*Math.cos(angle),-.8+.075*Math.sin(angle)]);
  const n=unit(source.match(/n=normalize\(vec3\(([^)]+)\)/)[1].split(',').map(Number));
  const normalExit=snell(snell(d,n,2/3),z,1.5);
  const residual=Math.hypot(...add(normalExit,sun,-1));
  assert.ok(residual<1e-9);
  // Verify the ray enters and leaves inside each finite rectangle and
  // crosses the mirror plane beyond its right edge. The two apertures
  // are disjoint, so opening one must not replace the other contribution.
  const shift=.08*glass[0]/-glass[2];
  for(const [name,dir] of [['Prism',d],['Plate',sun]]){
    const [cx,cy,cz]=source.split('with '+name+' at transform(vec3(')[1].split(')')[0].split(',').map(Number);
    const q=[P-4*dir[0]/dir[2],P-4*dir[1]/dir[2]];
    assert.equal(cz,7.96);
    assert.ok(Math.abs(cx-q[0]-shift/2)<1e-8&&shift/2<.06);
    assert.ok(Math.abs(cy-q[1])<1e-8);
    assert.ok(q[0]+shift+.75*7.92>2);
    if(name==='Prism')assert.ok(Math.abs(cy-P)>.1);
  }
  const clear=radiance(sun,null),central=radiance(sun,z),remote=radiance(d,n);
  return {residual,remote,rgb:steps.map(([,near,far])=>add(near?central:clear,remote,far))};
}
function varying(source){
  // This slope changes across the central plate. At its centre both the
  // tilt and its first derivative vanish. The off-axis prism is untouched.
  return source.replace('surface(f){return Medium{normal:f.normal,',`surface(f){
    var n=f.normal
    if n.z>0.5 {
      let dy=f.world.y-0.00389102084
      n=normalize(vec3(0.0,dy*dy,1.0))
    }
    return Medium{normal:n,`);
}
function build(count,dynamic){
  const name='ring'+count,entry=join(ROOT,'acceptance/07/refraction',name+'.wl');
  const original=readFileSync(entry,'utf8'),source=dynamic?varying(original):original;
  const c=compile(entry,{portable:true,verify:validate,readFile:overlay({[entry]:source})});
  assert.deepEqual(c.diags.json(),[]);
  const {features,budgets}=c.report.rayPlan;
  assert.ok(c.proof.ok&&!c.meta.universe.adaptive&&features.solarDifferentials&&features.pairedProbes);
  assert.equal(budgets.raySunPaths,count);
  assert.equal(features.solarSearch,dynamic?'guided':undefined);
  const p=instantiate(c);
  p.init();
  for(const [key,near,far] of steps){
    if(key){p.key(key,1);p.key(key,0);p.tick();}
    p.view(0,width,height);
    assert.equal(p.state(name+'.centre'),near);
    assert.equal(p.state(name+'.remote'),far);
    assert.equal(p.i32[p.meta.layout.n_dyn.addr>>2],near+far);
  }
  const page=webPage(c);
  return {page,info:{source:digest(source),wasm:digest(c.wasm),page:digest(page),
    search:features.solarSearch??null,expected:reference(count,source)}};
}
async function sample(w,h,x,y,name){
  const {hdr,rgba}=capture;
  if(hdr.byteLength!==w*h*8||rgba.byteLength!==w*h*4)throw Error('unexpected image size');
  const i=4*(y*w+x),a=new Float16Array(hdr.buffer,hdr.byteOffset,hdr.byteLength/2);
  const [from,to]=wl.prog.meta.stateRange;
  const raw=await sha(new Uint8Array(wl.prog.mem.buffer,from,to-from));
  return {raw,controls:['centre','remote'].map(k=>wl.state(name+'.'+k)),
    rgb:Array.from(a.slice(i,i+3)),display:Array.from(rgba.slice(i,i+3))};
}

const pages={},info={};
for(const count of [9,16])for(const dynamic of [false,true]){
  const id=count+(dynamic?'-varying':'-flat'),entry=build(count,dynamic);
  pages[id]=entry.page;
  info[id]=entry.info;
  assert.deepEqual(entry.info.expected,info[count+'-flat'].expected);
}
const header={width,height,x,y,steps,info,probe:digest(frame.toString()+sample.toString()+press.toString())};
if(mode==='--run'){
  mkdirSync(dir,{recursive:true});
  assert.ok(!existsSync(file),'Use a fresh directory for new measurements');
  const rows={};
  await openPages(width,pages,async open=>{
    for(const id of Object.keys(pages))await open(id,async p=>{
      const list=rows[id]=[],args=JSON.stringify([width,height,x,y,'ring'+id.split('-')[0]]);
      for(const [key] of steps){
        if(key)await press(p,key);
        const shot=await p.ev('('+frame+')(0,'+width+')',90000);
        const pixel=await p.ev('('+sample+')(...'+args+')');
        list.push({...shot,...pixel});
      }
    });
  });
  writeFileSync(file,JSON.stringify({header,rows})+'\n',{flag:'wx'});
}

function audit(data){
  assert.deepEqual(data.header,header);
  const {rows}=data;
  assert.deepEqual(Object.keys(rows),Object.keys(info));
  const base=rows['9-flat'];
  const tolerance=.0015;
  for(const [id,series] of Object.entries(rows)){
    const {expected}=info[id];
    const flat=rows[id.split('-')[0]+'-flat'];
    let maxError=0,maxBranchError=0;
    assert.equal(series.length,steps.length);
    for(const [i,f] of series.entries()){
      const [,near,far]=steps[i],label=id+' frame '+i;
      assert.equal(f.ticks,i,label);
      assert.equal(f.faces,4+12*(near+far),label);
      assert.deepEqual(f.controls,[near,far],label);
      assert.ok(f.adapter.fallback===false&&f.bytes>0&&f.wasm>0,label);
      assert.deepEqual(f.adapter,base[0].adapter,label);
      assert.match(f.state,/^[0-9a-f]{1,8}$/);
      for(const k of ['hdr','rgba','raw'])assert.match(f[k],/^[0-9a-f]{64}$/);
      for(const k of ['state','raw'])assert.equal(f[k],base[i][k],label);
      assert.equal(f.rgb.length,3);
      assert.equal(f.display.length,3);
      for(let j=0;j<3;j++){
        const want=expected.rgb[i][j],actual=f.rgb[j],code=f.display[j];
        assert.ok(Number.isFinite(actual)&&Math.abs(actual-want)<=tolerance,label+' RGB '+j+' got '+actual+' expected '+want);
        assert.ok(Number.isInteger(code)&&Math.abs(code-displayed(x,y,want))<=1,label+' display '+j);
        maxError=Math.max(maxError,Math.abs(actual-want));
      }
      if(id.endsWith('-varying')&&near)assert.notEqual(f.hdr,flat[i].hdr,label+' varying plate');
    }
    for(const k of ['hdr','rgba','rgb','display'])assert.deepEqual(series[0][k],series.at(-1)[k],id+' reset');
    for(const [on,off] of [[0,1],[3,2]])for(let j=0;j<3;j++){
      const diff=series[on].rgb[j]-series[off].rgb[j];
      maxBranchError=Math.max(maxBranchError,Math.abs(diff-expected.remote[j]));
    }
    assert.ok(maxBranchError<=2*tolerance,id+' lost off-axis flux');
    console.log(JSON.stringify({id,frames:series.length,maxError,maxBranchError}));
  }
}
if(mode==='--check')console.log(JSON.stringify({programs:Object.keys(info),frames:steps.length,expected:info['9-flat'].expected}));
else audit(JSON.parse(readFileSync(file,'utf8')));
