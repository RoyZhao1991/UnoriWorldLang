import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {ROOT} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {headless} from '../src/contracts.mjs';
import {validate} from '../verify/index.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';

const file=join(ROOT,'examples/charge-relay/main.wl');
const initial=[6,0,0],keys=['leftV','midV','rightV'];
const getV=o=>keys.map(k=>o[k]);
const energy=v=>v.reduce((total,x)=>total+x*x/2,0);
const maximum=x=>Math.max(...x.map(Math.abs));
const difference=(a,b)=>a.map((x,i)=>x-b[i]);

// Closed-form adjugate of I + dt*L for three unit capacitors. The two
// branches have independent conductances. No WL operations, mesh or solver.
function reference(old,tick,{offset,pull,insulate}){
  const open=pull||tick<180;
  const area=open?0:1-offset/100;
  const gain=insulate?0:area;
  const x=1/60,y=gain/60,[a,b,c]=old;
  const determinant=1+2*(x+y)+3*x*y;
  const v=[
    a*(1+x+2*y+x*y)+b*x*(1+y)+c*x*y,
    a*x*(1+y)+b*(1+x)*(1+y)+c*y*(1+x),
    a*x*y+b*y*(1+x)+c*(1+2*x+y+x*y)
  ].map(t=>t/determinant);
  return {v,area,gain,kind:open?0:area>0?3:2,current:[v[0]-v[1],gain*(v[1]-v[2])]};
}

function build(opt){
  const c=compile(file,{opt,portable:true,verify:validate});
  assert.deepEqual(c.diags.json(),[]);
  if(opt)assert.ok(c.proof.ok);
  const [n]=c.report.networks;
  assert.equal(n.spatial.module,'e');
  assert.equal(n.spatial.candidates.length,6);
  assert.equal(n.spatial.advance.method,'backward Euler');
  assert.equal(n.retained.words,6);
  assert.equal(n.retained.commit,'status == 0');
  assert.equal(n.retained.clock,'program tick');
  assert.equal(n.retained.publish.current,'outgoing');
  assert.equal(n.retained.publish.area,'outgoing_info.area');
  return c;
}

function checkHistory(rows,accepted,o){
  assert.equal(rows.length,9);
  for(const [i,row] of rows.entries()){
    const ago=8-i;
    assert.equal(row.key,ago?'ago'+ago:'now');
    assert.equal(row.label,ago?'−'+ago+' s':'现在');
    const expected=accepted[Math.max(0,accepted.length-1-60*ago)];
    assert.deepEqual(keys.map(k=>o[row[k].slice(9,-1)]),expected);
  }
}

for(const opt of [true,false])test('电荷接力 · unequal contact, isolation, rejoining and exact sample timing, opt='+opt,t=>{
  const c=build(opt);
  const player=instantiate(c);player.init();
  const {api}=ports(player);
  const [chapter]=c.meta.presentation.chapters;
  const chart=chapter.nodes.find(n=>n.id==='trace');
  assert.deepEqual(chart.series.map(s=>s.key),keys);
  assert.deepEqual(chapter.nodes.filter(n=>n.pin).map(n=>n.pin.key),keys);
  const accepted=[initial],metrics={};
  checkHistory(chart.rows,accepted,api.read());
  const controls={offset:0,pull:false,insulate:false,paused:false};
  let tick=0,prior=initial,closed,rejoined;
  function track(name,value){metrics[name]=Math.max(metrics[name]??0,Math.abs(value));}
  function advance(changes={}){
    Object.assign(controls,changes);
    api.write(controls);
    const saved=api.read();
    player.tick();
    const o=api.read();
    assert.equal(o.status,0,JSON.stringify({tick:tick+1,controls,status:o.status}));
    if(controls.paused){assert.deepEqual(o,saved);return o;}
    assert.equal(o.ticks,++tick);
    const result=reference(prior,tick,controls);
    const v=getV(o),old=accepted.at(-1),dv=difference(v,old);
    accepted.push(v);
    checkHistory(chart.rows,accepted,o);
    assert.equal(o.source,controls.insulate?3:1);
    assert.equal(o.kind,result.kind);
    assert.equal(o.normal,result.area>0?1:0);
    if(!result.gain){
      assert.equal(Math.abs(o.current),0);
      assert.equal(v[2],old[2]);
    }
    track('area',o.area-result.area);
    track('gain',o.gain-result.gain);
    track('gain',o.automatic-result.area);
    track('voltage',maximum(difference(v,result.v)));
    track('current',maximum(difference([o.inputA,o.current],result.current)));
    track('charge',o.charge-6);
    track('charge',v[0]+v[1]+v[2]-6);
    track('balance',maximum([60*dv[0]+o.inputA,60*dv[1]-o.inputA+o.current,60*dv[2]-o.current]));
    // Discrete energy identity for a passive implicit Euler step. Account
    // for the nonnegative numerical damping in addition to resistor heat.
    const heat=((v[0]-v[1])**2+result.gain*(v[1]-v[2])**2)/60;
    track('energy',energy(old)-energy(v)-heat-energy(dv));
    assert.ok(energy(v)<=energy(old)+3e-6);
    if(tick<180)track('pair',v[0]-(3+3*(1+2/60)**(-tick)));
    prior=result.v;
    if(tick%73===0){
      const hash=player.hash();
      player.view(0,1280,720);player.view(.5,390,844);
      assert.equal(hash,player.hash());
    }
    return o;
  }
  for(let i=1;i<180;i++)assert.equal(advance().phase,0);
  closed=advance();
  assert.ok(closed.current>2.8&&closed.phase===4&&closed.area===1);
  for(let i=0;i<30;i++)advance();
  const cut=advance({pull:true});
  assert.equal(cut.phase,1);
  for(let i=0;i<82;i++)advance({offset:i});
  assert.equal(advance({pull:false,insulate:true,offset:50}).phase,3);
  for(let i=0;i<30;i++)advance({paused:true});
  assert.equal(advance({paused:false,insulate:false,offset:100}).phase,2);
  rejoined=advance({offset:50});
  assert.equal(rejoined.area,.5);
  assert.ok(rejoined.current>0&&rejoined.rightV>cut.rightV);
  for(let i=0;i<101;i++)advance({offset:i});
  for(let i=0;i<2000;i++)advance({pull:i%17===0,insulate:i%37<7,offset:i*17%101});
  const final=advance({offset:0,pull:false,insulate:false});
  assert.equal(final.phase,5);
  assert.ok(getV(final).every(v=>Math.abs(v-2)<1e-5));
  const summary=o=>({tick:o.ticks,volts:getV(o),amps:o.current,area:o.area});
  t.diagnostic(JSON.stringify({opt,metrics,closed:summary(closed),cut:summary(cut),rejoined:summary(rejoined),final:summary(final)}));
  for(const [key,limit] of Object.entries({area:1e-7,gain:1e-7,voltage:1e-6,current:2e-6,charge:1e-6,
    balance:3e-5,energy:3e-6,pair:1e-6}))assert.ok(metrics[key]<limit,key+' '+metrics[key]);
  inspectLongRun(t,api,player,600);
});

// Keep the real low-word resolution limit visible. A status 4 is NOT
// a successful solve. It must leave the last voltages and all chart slots
// untouched. Accept a future improvement only if it continues to conserve
// charge and agrees with the independently known equilibrium.
function inspectLongRun(t,api,player,steps){
  for(let i=0;i<steps;i++){
    const saved=api.read();
    player.tick();
    const o=api.read();
    if(o.status!==0){
      assert.equal(o.status,4);
      assert.deepEqual(o,{...saved,phase:7,status:4});
      assert.ok(maximum([o.inputA,o.current])<1e-8);
      assert.ok(Math.abs(o.charge-6)<1e-6);
      t.diagnostic(JSON.stringify({accepted:o.ticks,refused:o.ticks+1,code:o.status,
        volts:getV(o),lastAcceptedAmps:[o.inputA,o.current]}));
      return;
    }
    assert.equal(o.ticks,saved.ticks+1);
    assert.ok(Math.abs(o.charge-6)<1e-6);
  }
  t.diagnostic(JSON.stringify({accepted:api.read().ticks,refused:null}));
}

test('电荷接力 · report the precision boundary for sustained contact and disconnection, then recover',t=>{
  const c=build(true);
  for(const offset of [0,50,100]){
    const w=instantiate(c);w.init();
    const {api}=ports(w);
    api.write({offset});
    inspectLongRun(t,api,w,3600);
    const o=api.read();
    assert.ok(o.ticks>=720);
    const equilibrium=offset===100?[3,3,0]:[2,2,2];
    assert.ok(maximum(difference(getV(o),equilibrium))<1e-6);
    if(offset===100){
      api.write({offset:0});
      w.tick();
      const back=api.read();
      assert.equal(back.status,0);
      assert.equal(back.ticks,o.ticks+1);
      assert.ok(back.current>2.8&&back.rightV>0);
    }
    w.init();
    assert.deepEqual(getV(api.read()),initial);
    w.tick();
    assert.equal(api.read().status,0);
    assert.equal(api.read().ticks,1);
  }
});

test('电荷接力 · the live story restores internal charges, chart samples, controls and pin projections',()=>{
  const {story,step}=headless(build(true));
  const {send,api}=story;
  const read=()=>api.state().outputs;
  const set=changes=>assert.equal(send('set',{changes}).status,'applied');
  const start=read();
  step(227);
  const checkpoint=read();
  assert.equal(send('save',{key:'joined'}).status,'applied');
  set({pull:true,offset:75});
  step(180);
  assert.equal(read().rightV,checkpoint.rightV);
  assert.equal(read().phase,1);
  assert.equal(send('restore',{key:'joined'}).status,'applied');
  assert.deepEqual(read(),checkpoint);
  set({insulate:true,offset:75});
  step(1);
  assert.equal(read().phase,3);
  assert.equal(read().gain,0);
  assert.equal(read().automatic,.25);
  assert.equal(send('pause').status,'applied');
  for(const aspect of [390/844,1280/720,1,21/9]){
    story.setAspect(aspect);step(1);
    const o=read(),pins=[o.leftPin,o.midPin,o.rightPin];
    assert.equal(o.ticks,228);
    for(const [i,[x,y]] of pins.entries()){
      assert.ok(x>0&&x<o.band[0]&&y>0&&y<1);
      if(i)assert.ok(y>pins[i-1][1]);
    }
  }
  story.setAspect(16/9);
  assert.equal(send('reset').status,'applied');
  assert.deepEqual(read(),start);
  step(227);
  assert.deepEqual(read(),checkpoint);
  assert.equal(send('set',{changes:{offset:101}}).status,'rejected');
});
