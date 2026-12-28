// Build ordinary, independent WL programs. Only observations cross the port
// boundary. None of the references below uses the network planner or IR.
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from './util.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';

const literal=x=>Number.isInteger(x)?x+'.0':String(x);
const close=(got,expected,tolerance=2e-5)=>{
  assert.ok(Number.isFinite(got)&&Math.abs(got-expected)<tolerance*(1+Math.abs(expected)),
    got+' vs '+expected);
};

function experiment(name,params,rows,solve){
  const source=`network ${name}(${params.map(p=>p+':f32').join(',')}){
  ${rows.join('\n  ')}
  solve ${solve.join(',')}
}
${params.map(p=>'input in_'+p+':f32=0.0').join('\n')}
${solve.map(v=>'output out_'+v+':f32=0.0').join('\n')}
output code:i32=0
output error:f32=0.0
on tick(_dt){
  let r=${name}(${params.map(p=>'in_'+p).join(',')})
  code=r.status
  error=r.residual
  ${solve.map(v=>'out_'+v+'=r.'+v).join('\n  ')}
}`;
  const c=build(source,{portable:true});
  const p=instantiate(c);p.init();
  const {api}=ports(p);
  const sample=data=>{
    api.write(Object.fromEntries(params.map(key=>['in_'+key,data[key]])));
    p.tick();
    const out=api.read();
    assert.equal(out.code,0,source);
    assert.ok(out.error>=0&&out.error<1e-4,'unexpected residual '+out.error);
    return Object.fromEntries(solve.map(k=>[k,out['out_'+k]]));
  };
  sample.plan=c.report.networks[0];
  return sample;
}

test('paraxial Fermat paths: changing layer counts, indices and endpoints',()=>{
  // Small-angle optical length only. This is not the exact Snell solution
  // at a large incidence angle. Direct minimization of the segment sum
  // gives increments proportional to thickness / index.
  for(const layers of [
    [[.8,1],[1.25,null]],
    [[.7,1.2],[.6,null],[.32,1.63],[.72,1]],
    [[.45,1.01],[.55,1.45],[.64,1.18],[.3,null],[.4,1.35],[.8,1.6],[.5,1]]
  ]){
    const m=layers.length;
    const inner=Array.from({length:m-1},(_,i)=>'seam'+i);
    const points=['launch',...inner,'detector'];
    const rows=['fixed launch=u','fixed detector=v','node '+inner.join(',')];
    for(const [i,[d,n]] of layers.entries())
      rows.push(`link ray${i}(${points[i]},${points[i+1]})=${n===null?'index':literal(n)}/(stretch*${literal(d)})`);
    const last='ray'+(m-1);
    const sample=experiment('path'+m,['u','v','index','stretch'],rows,[...inner,'ray0',last]);
    for(const [u,v,index,stretch] of [[0,.025,1.33,1],[.018,-.01,1.61,.8],[-.015,-.015,1.12,1.4]]){
      const r=sample({u,v,index,stretch});
      const path=[u,...inner.map(k=>r[k]),v];
      const media=layers.map(([d,n])=>[d*stretch,n??index]);
      const intervals=media.map(([d,n])=>d/n);
      const momentum=(v-u)/intervals.reduce((a,b)=>a+b,0);
      let x=u;
      for(const [i,h] of intervals.entries()){
        x+=momentum*h;
        close(path[i+1],x,2e-7);
        assert.ok(Math.abs(path[i+1]-path[i])/media[i][0]<.05);
      }
      close(r.ray0,-momentum,2e-7);close(r[last],-momentum,2e-7);
      const length=p=>media.reduce((s,[d,n],i)=>s+n*d*(1+.5*((p[i+1]-p[i])/d)**2),0);
      const optimum=length(path);
      for(let j=1;j<m;j++){
        const plus=path.slice(),minus=path.slice();
        plus[j]+=.0005;minus[j]-=.0005;
        const a=length(plus),b=length(minus);
        assert.ok(a>optimum&&b>optimum);
        close(a,b,1e-10);
      }
    }
  }
});

test('small axial displacements: branched spring trees, parallel preload and repeated point loads',()=>{
  // Summing external forces on the free side of each cut determines
  // its transmitted force directly, without a stiffness matrix.
  for(const branch of [false,true]){
    const rows=['fixed base=origin','node arm,tip','link stem(arm,base)=k offset rest',
      'link main(tip,arm)=120.0','inject tip=load','inject tip=trim'];
    const solve=['arm','tip','stem','main'];
    if(branch){
      rows.push('node side','link fork(side,arm)=90.0 offset rest',
        'link reverse(arm,tip)=60.0 offset -rest','inject side=sideLoad');
      solve.push('side','fork','reverse');
    }
    const params=['origin','k','rest','load','trim'];
    if(branch)params.push('sideLoad');
    const sample=experiment(branch?'branched':'serial',params,rows,solve);
    for(const [k,rest,load,trim,sideLoad] of [
      [200,.0002,.3,-.04,.16],[85,-.0004,-.08,.02,.025],[110,.0006,.06,-.06,0]
    ]){
      const origin=-.001;
      const r=sample({origin,k,rest,load,trim,sideLoad});
      const tipForce=load+trim,stemForce=tipForce+(branch?sideLoad:0);
      const arm=origin+rest+stemForce/k;
      const elongation=branch?(tipForce+60*rest)/180:tipForce/120;
      close(r.stem,stemForce,2e-6);close(r.arm,arm,2e-7);
      close(r.tip,arm+elongation,2e-7);close(r.main,120*elongation,2e-6);
      if(branch){
        close(r.side,arm+rest+sideLoad/90,2e-7);
        close(r.fork,sideLoad,2e-6);
        close(r.reverse,60*(rest-elongation),2e-6);
        close(r.main-r.reverse,tipForce,2e-6);
      }
    }
  }
});

test('driven bridge: independent two-terminal equivalents predict node potentials and signed branch currents',()=>{
  const rows=['fixed high=supply','fixed low=0.0','node a,b',
    'resistance topA(high,a)=4.0','resistance bottomA(a,low)=6.0',
    'resistance topB(high,b)=upper','resistance bottomB(b,low)=8.0',
    'link span(a,b)=gain offset bias','flow pump(a,b)=current'];
  const params=['supply','upper','gain','bias','current'];
  const all=experiment('balance',params,rows,['a','b','span','topA','bottomB']);
  const one=experiment('probe',params,rows,['span']);
  for(const [supply,upper,gain,bias,current] of [
    [5,3,.4,.25,.1],[12,8,.25,-.5,-.2],[-2.5,1.25,.5,.12,0],[0,2,.75,0,.3]
  ]){
    const data={supply,upper,gain,bias,current};
    const r=all(data);
    // Thevenin voltage and series resistance of each unloaded divider.
    const openA=.6*supply,openB=8*supply/(upper+8);
    const ra=2.4,rb=8*upper/(upper+8);
    const cross=(gain*(openA-openB-bias)+current)/(1+gain*(ra+rb));
    const a=openA-ra*cross,b=openB+rb*cross;
    close(r.a,a);close(r.b,b);close(r.span,cross-current);
    close(r.topA,(supply-a)/4);close(r.bottomB,b/8);
    close(one(data).span,cross-current);
  }
});

test('thermal pump: prescribed transfer splits into two independent balances and can be queried alone',()=>{
  const rows=['fixed air=ambient','fixed bath=coolant','node chip,fin',
    'link package(chip,air)=k','resistance coil(fin,bath)=r',
    'flow transfer(chip,fin)=pump','inject chip=powers','inject fin=loss'];
  const params=['ambient','coolant','k','r','pump','powers','loss'];
  const all=experiment('system',params,rows,['chip','fin','package','coil','transfer']);
  const left=experiment('device',params,rows,['chip']);
  const source=experiment('transferProbe',params,rows,['transfer']);
  assert.equal(all.plan.systems.length,2);
  assert.deepEqual(new Set(left.plan.dependencies),new Set(['ambient','k','powers','pump']));
  assert.deepEqual(source.plan.dependencies,['pump']);
  assert.equal(source.plan.systems.length,0);
  for(const [k,r,pump] of [[1.4,.25,2.7],[3,.8,-.35],[1.125,.65,0]]){
    const data={ambient:20,coolant:9,k,r,pump,powers:12,loss:.8};
    const result=all(data);
    const chip=data.ambient+(data.powers-pump)/k;
    const fin=data.coolant+(pump+data.loss)*r;
    close(result.chip,chip);close(result.fin,fin);
    close(result.package,data.powers-pump);close(result.coil,pump+data.loss);
    close(result.transfer,pump);
    // Unqueried dynamic coefficients must not be evaluated by this plan.
    close(left({...data,r:0}).chip,chip);
    close(source({...data,k:0,r:0}).transfer,pump);
  }
});

test('direct flow queries do not consume the expansion budget of unrelated passive equations',()=>{
  const rows=['node left,right'];
  // Two 92-neighbor balances exceed the expansion budget if instantiated.
  // Both are anchored but neither potential is needed to answer this query.
  for(let i=0;i<92;i++)rows.push('fixed pin'+i+'=0.0',
    'link supply'+i+'(left,pin'+i+')=1.0','link sink'+i+'(right,pin'+i+')=1.0');
  rows.push('flow pump(left,right)=q');
  const sample=experiment('pair',['q'],rows,['pump']);
  assert.deepEqual(sample.plan.systems,[]);
  assert.deepEqual(sample.plan.dependencies,['q']);
  close(sample({q:-.25}).pump,-.25);
});
