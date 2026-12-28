import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT,overlay} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {headless} from '../src/contracts.mjs';

const previous=join(ROOT,'examples/thermal-history/main.wl');
const active=join(ROOT,'examples/afterheat-active/main.wl');
const history=c=>c.meta.presentation.chapters[0].nodes.find(n=>n.id==='trace');
const read=(row,out,channel)=>row[channel].slice(1,-1).split('.').slice(1).reduce((o,k)=>o[k],out);
const pair=(row,out)=>[read(row,out,'hot'),read(row,out,'cold')];
const defaults={offset:18,paused:false,spin:true,closed:false,off:false,raised:false,aspect:16/9};

// Double-precision reference in mm. Enumerate contained rectangle corners
// and pairwise edge intersections, then integrate the convex polygon about
// its centroid. This does not call the contact library or reuse its clipper.
const sub=([x,y],[u,v])=>[x-u,y-v];
const cross=([x,y],[u,v])=>x*v-y*u;
function polygon(degrees){
  const phi=degrees*Math.PI/180,c=Math.cos(phi),s=Math.sin(phi);
  const a=[[-38,-15],[26,-15],[26,15],[-38,15]];
  const b=[[-35,-18],[35,-18],[35,18],[-35,18]].map(([x,y])=>[5+c*x+s*y,c*y-s*x]);
  const edges=p=>p.map((v,i)=>[v,sub(p[(i+1)%p.length],v)]);
  const ea=edges(a),eb=edges(b);
  const inside=edges=>p=>edges.every(([v,d])=>cross(d,sub(p,v))>=-1e-10);
  const points=[...a.filter(inside(eb)),...b.filter(inside(ea))];
  for(const [p,d] of ea)for(const [q,e] of eb){
    const det=cross(d,e);
    if(Math.abs(det)<1e-10)continue;
    const t=cross(sub(q,p),e)/det,u=cross(sub(q,p),d)/det;
    if(t>=0&&t<=1&&u>=0&&u<=1)points.push([p[0]+d[0]*t,p[1]+d[1]*t]);
  }
  if(points.length<3)return 0;
  const center=[0,1].map(i=>points.reduce((sum,p)=>sum+p[i],0)/points.length);
  const angle=([x,y])=>Math.atan2(y,x);
  const v=points.map(p=>sub(p,center)).sort((p,q)=>angle(p)-angle(q));
  return v.reduce((sum,p,i)=>sum+Math.abs(cross(p,v[(i+1)%v.length])),0)*.5e-6;
}

// Isolate the two bodies first, then solve for the single exchange flux.
// The production compiler assembles and solves a coupled network instead.
function reference(last,angle,input){
  const area=input.raised?0:polygon(angle);
  const surface=(x,y,z)=>22*(2*(x*y+x*z+y*z)-area);
  const airA=surface(.064,.020,.030),airB=surface(.070,.014,.036);
  const a=2.8*60+airA,b=8*60+airB,power=input.off?0:18;
  const left=(last.hot*2.8*60+24*airA+power)/a,right=(last.cold*8*60+24*airB)/b;
  const automatic=area/(.010/6+.007/180+.0009);
  const conductance=input.closed?0:automatic;
  const flow=conductance*(left-right)/(1+conductance*(1/a+1/b));
  return {hot:left-flow/a,cold:right+flow/b,flow,power,area:area*1e4,conductance,automatic,airA,airB};
}

function build(path,opt=true){
  const c=compile(path,{portable:true,opt,verify:validate});
  assert.deepEqual(c.diags.json(),[]);
  if(opt)assert.ok(c.proof.ok);
  return c;
}
function player(c){
  const p=instantiate(c);
  p.init();
  const {api}=ports(p);
  function tick(input){api.write(input);p.tick();return api.read();}
  function render(aspect){
    const before=p.hash();
    p.view(.37,aspect<1?405:1280,720);
    assert.equal(p.hash(),before);
    const rows={};
    for(const name of ['frame','uniforms','lights','insts','visible','count','n_dyn','n_visible']){
      const {addr,words}=c.meta.layout[name];
      rows[name]=p.i32.slice(addr>>2,(addr>>2)+words);
    }
    return rows;
  }
  return {tick,render,p};
}

for(const opt of [true,false])test('afterheat: retained and explicit steps agree with independent contact and heat-flow history, opt='+opt,t=>{
  const a=build(previous,opt),b=build(active,opt);
  const [net]=b.report.networks;
  assert.deepEqual(net.retained.bodies,['heater','sink']);
  assert.equal(net.spatial.advance.method,'backward Euler');
  assert.equal(net.retained.clock,'program tick');
  assert.deepEqual(net.retained.publish,{hot:'heater',cold:'sink',flow:'seam',
    automatic:'seam_info.automatic',conductance:'seam_info.gain',priority:'seam_info.source'});
  const old=player(a),current=player(b);
  const normalize=c=>{
    const spec=structuredClone(c.meta.presentation);
    const chart=spec.chapters[0].nodes.find(n=>n.id==='trace');
    chart.rows=chart.rows.map(({key,label})=>({key,label}));
    delete chart.history;
    return spec;
  };
  assert.deepEqual(normalize(b),normalize(a));
  assert.deepEqual(a.meta.meshes,b.meta.meshes);
  assert.deepEqual(a.meta.batches,b.meta.batches);
  for(const marker of ['fn sourceBox','sky(d,lighting)']){
    const part=path=>readFileSync(path,'utf8').split(marker)[1].split('fn ago(')[0].split('fn stepHeat(')[0];
    assert.equal(part(active),part(previous));
  }
  // Front-end changes shift generated function indices. Canonicalize
  // each distinct WGSL symbol by first occurrence, retaining its suffix.
  function shader(c){
    const names=new Map();
    return c.wgsl.replace(/\bf_\d+_/g,key=>{
      if(!names.has(key))names.set(key,'f_'+names.size+'_');
      return names.get(key);
    });
  }
  assert.equal(shader(a),shader(b));
  const oldRows=history(a).rows,rows=history(b).rows;
  const sampled=[[24,24]],max={hot:0,cold:0,area:0,flow:0,conductance:0,automatic:0};
  let accepted=0,turn=0,frames=0,r={hot:24,cold:24},prev=[24,24],maxEnergy=0;
  function tick(input){
    const controls={...defaults,...input},o=old.tick(controls),n=current.tick(controls);
    for(const [key,v] of Object.entries(o))if(!/^lag[1-8]$/.test(key))assert.deepEqual(n[key],v,key+' at '+accepted);
    assert.equal(n.status,0);
    if(!controls.paused){
      accepted++;
      if(controls.spin)turn=(turn+1)%900;
      const angle=(controls.offset+turn*.4)%360;
      r=reference(r,angle,controls);
      for(const key of Object.keys(max))max[key]=Math.max(max[key],Math.abs(r[key]-n[key]));
      assert.equal(n.power,r.power);
      const values=['heater','sink'].map((id,i)=>{
        const low=current.p.state('main.$retain$transient$lo$'+id);
        const high=current.p.state('main.$retain$transient$hi$'+id);
        assert.equal(low,old.p.state('main.'+id+'Carry'));
        assert.equal(high,i===0?n.hot:n.cold);
        return high+low;
      });
      const gain=60*(2.8*(values[0]-prev[0])+8*(values[1]-prev[1]));
      const loss=(values[0]-24)*r.airA+(values[1]-24)*r.airB;
      maxEnergy=Math.max(maxEnergy,Math.abs(gain+loss-r.power));
      prev=values;
      assert.ok(Math.abs(n.angle-angle)<.00005);
      sampled.push([n.hot,n.cold]);
    }
    assert.equal(n.ticks,accepted);
    for(let j=0;j<rows.length;j++){
      const found=pair(rows[j],n);
      assert.deepEqual(found,pair(oldRows[j],o));
      assert.deepEqual(found,sampled[Math.max(0,accepted-(8-j)*60)]);
    }
    if(accepted%137===1||controls.paused){
      assert.deepEqual(old.render(controls.aspect),current.render(controls.aspect));
      frames++;
    }
    return n;
  }
  let before,after;
  for(let i=0;i<300;i++)before=tick({});
  for(let i=0;i<120;i++)after=tick({off:true});
  assert.ok(after.hot<before.hot&&after.cold>before.cold);
  for(const aspect of [9/16,16/9])tick({paused:true,aspect,off:false,closed:true});
  for(let i=0;i<900;i++)tick({offset:0});
  for(let offset=0;offset<=180;offset++)tick({spin:false,offset,aspect:9/16});
  for(let i=0;i<720;i++)tick({off:i>=450,raised:i<150,closed:i>=200&&i<400,offset:i%181});
  if(opt)for(let i=0;i<15000;i++)tick({spin:false,offset:12});
  t.diagnostic(JSON.stringify({opt,accepted,frames,max,maxEnergy}));
  assert.ok(maxEnergy<.0003);
  assert.ok(max.area<.0001&&max.flow<.0002&&max.hot<.0002&&max.cold<.0002);
  assert.ok(max.conductance<5e-6&&max.automatic<5e-6);
});

test('afterheat: failed storage step is visible and commits neither body nor sampled history',()=>{
  const source=readFileSync(active,'utf8').replace('input spin:', 'input invalid:bool=false\ninput spin:')
    .replace('6.0,2.8)','6.0,if invalid {0.0} else {2.8})');
  const c=compile(active,{portable:true,verify:validate,readFile:overlay({[active]:source})});
  assert.ok(c.proof.ok);
  const branch=player(c),reference=player(c);
  let prior;
  for(let i=0;i<620;i++){prior=branch.tick(defaults);reference.tick(defaults);}
  for(let i=0;i<9;i++){
    const failed=branch.tick({...defaults,invalid:true,raised:true,off:true});
    assert.equal(failed.status,14);
    assert.equal(failed.fault,true);
    for(const [name,v] of Object.entries(prior)){
      if(!['status','fault','residual'].includes(name))assert.deepEqual(failed[name],v,name);
    }
  }
  for(let i=0;i<600;i++){
    const input={...defaults,invalid:false,offset:i%181,off:i>=300};
    assert.deepEqual(branch.tick(input),reference.tick(input));
  }
});

test('afterheat: replay a selected historical slot after several wraps, pause and aspect changes',()=>{
  const {story,step}=headless(build(active));
  const {api,send}=story;
  step(543);
  assert.equal(send('select',{key:'ago4'}).status,'applied');
  const before=api.state();
  send('save',{key:'warm'});
  const replay=()=>{
    send('set',{changes:{raised:true,off:true}});step(132);
    send('set',{changes:{raised:false,closed:true,spin:false,offset:160}});step(47);
    send('set',{changes:{closed:false,spin:true}});step(957);
    return api.state().outputs;
  };
  const uninterrupted=replay();
  send('restore',{key:'warm'});
  assert.equal(api.state().selected,'ago4');
  assert.deepEqual(api.state().outputs,before.outputs);
  send('pause');
  story.setAspect(9/16);
  step(22);
  const paused=api.state().outputs;
  assert.equal(paused.ticks,before.outputs.ticks);
  assert.notDeepEqual(paused.hotPin,before.outputs.hotPin);
  story.setAspect(16/9);send('resume');
  assert.deepEqual(replay(),uninterrupted);
});
