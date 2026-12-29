import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {ROOT} from '../util.mjs';
import {compile} from '../../src/compile.mjs';
import {validate} from '../../verify/index.mjs';
import {instantiate} from '../../wl.mjs';

export const here=join(ROOT,'tests/orbit-edit'),live=join(ROOT,'examples/orbit-edit');
export const candidate=process.argv.includes('--first')?join(here,'first'):live;
export const revised=process.argv.includes('--revised');
export const domainsRoot=join(ROOT,'examples/orbit-domains');
export const worldRoot=dir=>dir!==live?dir:
  process.argv.includes('--domains')?domainsRoot:revised?join(here,'revised'):live;
export const dst=process.env.WL_EDIT_EVIDENCE;
export function save(name,obj){
  if(dst){
    mkdirSync(dst,{recursive:true});
    writeFileSync(join(dst,name+'.json'),JSON.stringify(obj,null,2)+'\n');
  }
}
export function program(dir=candidate,readFile){
  const c=compile(join(worldRoot(dir),'world/main.wl'),{portable:true,verify:validate,readFile});
  assert.deepEqual(c.diags.json(),[]); assert.ok(c.proof.ok&&!c.meta.universe.adaptive);
  return c;
}
const f=Math.fround;
export const names=['phase','yawAngle','swing','lamp','live','speed','k','fifth','drive','slope','residual','status','steps'];
export const sequence=['','','KeyM','ArrowUp','Space','ArrowDown','KeyM','ArrowUp','KeyT','KeyL','KeyR','ArrowLeft','KeyM','Digit0','Space','ArrowRight','KeyR','KeyM','ArrowUp','KeyL','KeyT','ArrowUp','ArrowUp','ArrowUp','ArrowDown','KeyM','Digit0'];
// Reference logic is separate from both programs. Differentiate the polynomial
// analytically and isolate its unique real root with a binary64 bracket.
export function reference(stiffness){
  let t=0,y=0,height=f(.48),dim=false,live=true,speed=1,k=4,n=3;
  return key=>{
    switch(key){
    case 'KeyT': height=f(f(1.42)-height);break;
    case 'KeyL': dim=!dim;break;
    case 'KeyR': speed=-speed;break;
    case 'ArrowLeft':y--;break;
    case 'ArrowRight':y++;break;
    case 'ArrowUp':if(k<8)k++;break;
    case 'ArrowDown':if(k>1)k--;break;
    case 'KeyM':n=8-n;break;
    case 'Digit0':k=4;n=3;break;
    case 'Space':live=!live;break;
    }
    if(live)t=f(t+speed*f(1/60));
    const turns=t/Math.PI,u=turns-2*Math.floor((turns+1)/2),stiff=stiffness?stiffness(key):k/8;
    let lo=-1,hi=1;
    for(let i=0;i<60;i++){
      const x=(lo+hi)/2;
      if(x+stiff*x**n < (1+stiff)*u)lo=x;else hi=x;
    }
    const x=(lo+hi)/2;
    return [t,y/4,height,dim?.25:1,+live,speed,stiff,+(n===5),
      t+Math.PI*(x-u),1+n*stiff*x**(n-1)];
  };
}
export function check(m,ref,summary={}){
  assert.deepEqual(m.slice(0,8),ref.slice(0,8));
  const errors={angle:Math.abs(m[8]-ref[8]),derivative:Math.abs(m[9]-ref[9]),residual:Math.abs(m[10]),updates:m[12]};
  assert.equal(m[11],0);
  assert.ok(errors.angle<4e-6&&errors.derivative<8e-6&&errors.residual<=5e-7&&Number.isInteger(m[12])&&m[12]>=0&&m[12]<=8,JSON.stringify({m,ref}));
  for(const [k,v] of Object.entries(errors))summary[k]=Math.max(summary[k]??0,v);
}
export async function cpu(){
  const c=program(),p=instantiate(c);
  const {connect,drive}=await import(pathToFileURL(join(candidate,'three/drive.mjs')));
  const {controls}=await import(pathToFileURL(join(candidate,'three/controls.mjs')));
  const summary={world:{},three:{},ticks:0,exact:0,maxPairDelta:0};
  let drawn;
  const app=connect({draw:q=>{drawn=q.slice()}},drive);
  for(const direction of [1,-1])for(const law of [3,5])for(let i=1;i<=8;i++){
    const tick=controls(),ref=reference();
    p.init();
    const path=['Space',direction<0?'KeyR':'',law===5?'KeyM':'',...Array(Math.abs(i-4)).fill(i<4?'ArrowDown':'ArrowUp'),
      'Space',...Array(592).fill(''),'Space',...Array(10).fill('ArrowUp'),...Array(10).fill('ArrowDown'),...sequence];
    for(const key of path){
      if(key){p.key(key,1);p.key(key,0);}
      p.tick();
      const m=names.map(n=>p.state('main.'+n));
      const state=tick(key);app.draw(state);
      assert.deepEqual(drawn,[app.motion[0],...state.slice(1,4)]);
      const v=[...state,...app.motion],expected=ref(key);
      check(m,expected,summary.world);check(v,expected,summary.three);
      summary.ticks++; if(m.every((n,j)=>n===v[j]))summary.exact++;
      summary.maxPairDelta=Math.max(summary.maxPairDelta,Math.abs(m[8]-v[8]));
    }
  }
  return summary;
}
if(import.meta.url===pathToFileURL(process.argv[1]).href){
  const result=await cpu();save('cpu',result);console.log(result);
}
