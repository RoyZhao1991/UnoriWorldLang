import {VIEW} from './util.mjs';
export const D=[-1,1,-1,1], config={nx:16,ny:16,bins:32};
const cases=[];
function law(id,body,target=[0,0],expected=undefined,domain=D){
  const source='@equation fn f(p:vec2)->vec2{\n'+body+'\n}\n'+VIEW;
  cases.push({id,source,target,domain,expected});
}
const expr='7.450580596923828125e-9*r*(r*r-1.0)*(r*r-4.0)';
law('five','let r=32768.0*p.x\nreturn vec2('+expr+',p.y)',[0,0],5);
law('five_off','let r=32768.0*(p.x-0.31)\nreturn vec2('+expr+',p.y-0.37)',[0,0],5);
law('five_target','let r=32768.0*p.x\nreturn vec2('+expr+',p.y)',[1e-9,-0.271],5);
law('five_rot','let r=32768.0*(0.8*p.x+0.6*p.y)\nreturn vec2('+expr+',-0.6*p.x+0.8*p.y)',[0,0],5);
law('three','let r=8192.0*(p.y-0.28)\nreturn vec2(p.x,0.0001*r*(r*r-0.36))',[0.151,0],3);
law('two','let r=65536.0*(p.x-0.27)\nreturn vec2(0.001*r*r,p.y-0.1)',[.0004,.107],2);
law('seven','let r=16384.0*p.x\nreturn vec2(0.00001*r*(r*r-1.0)*(r*r-4.0)*(r*r-9.0),p.y)',[0,0],7);
law('far','let r=32768.0*p.x\nreturn vec2('+expr+'*(p.x-0.61),p.y)',[0,0],6);
law('singular','return vec2(p.x*p.x,p.y)',[0,0]);
law('outside','return vec2(p.x*p.x,p.y)',[-0.01,.4],0);
law('boundary','return vec2(p.x,p.y)',[1,0]);
law('flat','return vec2(p.x,0.0)',[0,0]);
export {cases};
