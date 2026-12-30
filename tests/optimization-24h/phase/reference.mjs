// An independent model in cycles and centimetres. Compare two equal
// amplitudes via the product identity rather than reusing either shader.
import assert from 'node:assert/strict';
export const initial=()=>({wave:60,gap:180,shift:0,live:true,clockStep:0});
export const labels=['同相','领先 90°','反相','落后 90°'];
export const labelsFor=s=>['双源干涉','PHASE LAB','波长  '+s.wave+' cm','源距  '+s.gap+' cm',
  '相位  '+labels[s.shift],s.live?'运行中':'已暂停',
  '↑↓  波长      →←  源距      PO  相位      空格  暂停或继续      0  复位','波峰','波谷'];
export function advance(old,key,n){
  const s={...old};
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
  s.wave=clamp(s.wave+6*((key==='ArrowUp')-(key==='ArrowDown')),36,96);
  s.gap=clamp(s.gap+10*((key==='ArrowRight')-(key==='ArrowLeft')),120,240);
  s.shift=(s.shift+4+(key==='KeyP')-(key==='KeyO'))%4;
  if(key==='Space')s.live=!s.live;
  if(key==='Digit0')Object.assign(s,{wave:60,gap:180,shift:0});
  if(s.live)s.clockStep=(old.clockStep+n)%120;
  return s;
}
export const steps=[
  ['',1],['',14],['KeyP',9],['ArrowUp',27],['ArrowRight',92],
  ['Space',12],['',197],['KeyP',1],['ArrowLeft',2],['ArrowDown',1],
  ['KeyP',1],['KeyP',1],['KeyO',1],['Digit0',30],['Space',1],['',119]
];
const repeat=(key,n)=>Array.from({length:n},()=>[key,1]);
export const limits=[...repeat('ArrowUp',8),...repeat('ArrowDown',13),...repeat('ArrowRight',9),
  ...repeat('ArrowLeft',15),...repeat('KeyO',5),['Digit0',1],['Space',7],['Space',240]];

export function pressure(s,x,y){
  const a=Math.hypot(x+s.gap/2,y),b=Math.hypot(x-s.gap/2,y);
  const average=s.clockStep/120+s.shift/8-(a+b)/(2*s.wave);
  const phase=s.shift/4+(a-b)/s.wave;
  const contrast=Math.cos(Math.PI*phase);
  return {value:contrast*Math.cos(2*Math.PI*average),power:contrast*contrast,near:Math.min(a,b)};
}
const fade=(x,lo,hi)=>{
  const u=Math.max(0,Math.min(1,(x-lo)/(hi-lo)));
  return u*u*(3-2*u);
};
export function linear(s,x,y,model=pressure){
  const {value,power,near}=model(s,x,y);
  const source=9*(1-fade(near,1.8,2.5))+2*(1-fade(Math.abs(near-5.8),.2,.8))+4.6/(near*near+1);
  const envelope=1-.74*fade(Math.abs(y),110,196);
  const cool=fade(value,-.1,.1);
  return [.004,.009,.021].map((base,i)=>{
    const color=[.08,1.36,1.17][i]*cool+[1.86,.50,.12][i]*(1-cool);
    const signal=color*value**2*(.38+.62*power);
    return base+[.013,.042,.066][i]*power+envelope*(signal+[1,.97,.79][i]*source);
  });
}
// Pixel locations include nodes, moving sources, both signs and the fade.
export function probes(s,w,h){
  const pts=[[0,0],[0,173],[0,-41],[132,-37],[-185,16],[77,3],[40,-25],[-110,61],
    [s.gap/2,0],[-s.gap/2,0],[s.gap/2+5.8,0],[-s.gap/2-5.8,0]];
  return pts.map(([x,y])=>[Math.floor(w/2+x*h/400),Math.floor(h/2-y*h/400)]);
}
export function compareProbe(s,w,h,[x,y],word,model=pressure){
  const expected=linear(s,400*(x+.5-w/2)/h,400*(h/2-y-.5)/h,model);
  const error=expected.map((reference,i)=>{
    const bits=i===2?5:6,b=(word>>>(i*11))&((1<<(bits+5))-1);
    const exponent=b>>>bits;
    assert.ok(exponent<31);
    const quantum=2**(Math.max(exponent,1)-15-bits);
    const value=quantum*((b&((1<<bits)-1))+(exponent?1<<bits:0));
    return Math.abs(reference-value)/quantum;
  });
  return Math.max(...error);
}
