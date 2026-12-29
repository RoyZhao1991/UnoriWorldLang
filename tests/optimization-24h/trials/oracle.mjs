// Fixed-input, double precision balance by monotone bisection. No compiler
// imports, shader code, or implementations from either developer.
import assert from 'node:assert/strict';
const f=Math.fround;
export const sizes=[[1280,720],[390,844],[768,1024],[1024,768],[1280,720]];
export const tasks=['01-instrument','02-adjust','03-finish','04-graph','05-parallel','06-reflow'];
const repeat=(n,key='')=>Array(n).fill(key);
const common=['','KeyM','KeyR','ArrowLeft','KeyT','KeyL','KeyR','ArrowRight','KeyM','KeyT','KeyL','Digit0'];
const specific={
  '01':[...repeat(41),'Space','KeyQ','KeyQ','KeyC','KeyM','ArrowDown','KeyC','KeyQ','Space',...repeat(120),'KeyQ',...repeat(136),'KeyC'],
  '02':['ArrowDown','ArrowUp','KeyI','Space',...repeat(12,'KeyI'),'KeyM','KeyK','Digit0',...repeat(11,'KeyK'),'Space','KeyI','KeyI','Digit0'],
  '03':['KeyP','KeyT','KeyP','KeyL','KeyP','Space','KeyP','KeyP','Digit0','KeyP','KeyP','Space','KeyR','KeyP'],
  '04':[...repeat(5),'Space','KeyM','ArrowUp','Space',...repeat(117),'KeyR','KeyM',...repeat(69),'Digit0','Space',...repeat(9),'Space',...repeat(8)],
  '05':['KeyB',...repeat(47),'Space','KeyB','KeyM','KeyB','ArrowUp','Digit0','Space','KeyM',...repeat(199),'KeyB','KeyR',...repeat(141),'KeyB'],
  '06':['Space','KeyM','ArrowUp','KeyR','ArrowRight','Space','ArrowLeft','KeyM','Digit0']
};
export function schedule(id){
  assert.ok(Object.hasOwn(specific,id));
  const keys=[...specific[id],...common];
  const extra=id==='02'?['KeyI','KeyK']:id==='03'?['KeyP']:id==='05'?['KeyB']:id==='01'?['KeyQ','KeyC']:[];
  const optional=['KeyM','KeyR','KeyL','KeyT','Space','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Digit0',...extra];
  let seed=0x9386b15;
  for(let i=0;i<720;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    keys.push(seed%8===0?optional[(seed>>>8)%optional.length]:'');
  }
  return keys;
}
export function reference(id){
  let phase=0,yaw=0,swing=f(.48),lamp=1,live=true,speed=1,fifth=false;
  const spec=id==='02'?[.1875,.9375,.0625,.4375,'KeyI','KeyK']:[.125,1,.125,.5,'ArrowUp','ArrowDown'];
  const [lo,hi,inc,initial,up,down]=spec;
  let k=initial,b=0,finish=0,threshold=.16,alarm=false,count=0,peak=0,running=0;
  const history=[];
  return code=>{
    switch(code){
      case 'KeyR':speed=-speed;break;
      case 'KeyT':swing=f(f(1.42)-swing);break;
      case 'KeyL':lamp=1.25-lamp;break;
      case 'ArrowLeft':yaw-=.25;break;
      case 'ArrowRight':yaw+=.25;break;
      case 'Space':live=!live;break;
      case 'KeyM':fifth=!fifth;break;
      case 'Digit0':fifth=false;k=initial;break;
      case up:k=Math.min(hi,k+inc);break;
      case down:k=Math.max(lo,k-inc);break;
      case 'KeyQ':if(id==='01')threshold=threshold===.16?.32:.16;break;
      case 'KeyC':if(id==='01'){alarm=false;peak=count=0;}break;
      case 'KeyP':if(id==='03')finish=(finish+1)%3;break;
      case 'KeyB':if(id==='05')b=.75-b;break;
    }
    if(live){phase=f(phase+speed*f(1/60));running++;}
    const turns=phase/Math.PI,load=turns-2*Math.floor((turns+1)/2),power=fifth?5:3;
    let min=-1,max=1;
    for(let i=0;i<56;i++){
      const x=.5*(min+max);
      if(x+k*x**power+b*x<(1+k+b)*load)min=x;
      else max=x;
    }
    const x=(min+max)/2,delta=Math.PI*(x-load),angle=phase+delta;
    const slope=1+b+power*k*x**(power-1),ratio=(1+k+b)/slope;
    const mag=Math.abs(delta);
    if(!alarm&&mag>=threshold){count++;alarm=true;}
    if(mag<.8*threshold)alarm=false;
    peak=Math.max(peak,mag);
    if(live&&running%6===0){history.push(ratio);if(history.length>16)history.shift();}
    return {pose:[phase,yaw,swing,lamp,+live,speed,k,+fifth],angle,slope,delta,peak,threshold,alarm,count,
      finish,ratio,history:[...history],b,secondary:b*x,running};
  };
}
export function verifyState(state,r){
  assert.deepEqual(state.slice(0,8),r.pose);
  assert.ok(Math.abs(state[8]-r.angle)<4e-6,'angle');
  assert.ok(Math.abs(state[9]-r.slope)<8e-6,'slope');
  assert.ok(Math.abs(state[10])<=5e-7,'residual');
  assert.equal(state[11],0,'status');
  assert.ok(Number.isInteger(state[12])&&state[12]>=0&&state[12]<=8,'iteration budget');
}
