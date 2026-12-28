// Lower one checked scalar program to a forward sampler and a reusable
// interval evaluator. Only operation IDs and private numeric slots enter
// the generated code. All floating point constants are passed as data.
import * as math from './equation-bounds.mjs';

const names={'+':'add','-':'sub','*':'mul','/':'div',neg:'neg',sqrt:'root'};
export function lowerEquation(steps,slots,out){
  const used=new Set(out.slice(0,2));
  for(let i=steps.length-1;i>=0;i--){
    const {out:k,a,b}=steps[i];
    if(used.has(k)){used.add(a);if(b!==undefined)used.add(b);}
  }
  const setup=[],forward=[],fixed=[],moving=[];
  const bounds=new Map(),trig=new Map(),copies=new Map(),invariant=new Set(slots);
  const pair=i=>'b'+i,scalar=i=>'p'+i;
  for(const i of [0,1,...slots]){
    if(!Number.isSafeInteger(i)||i<0)throw TypeError('Invalid equation slot');
    bounds.set(i,pair(i));
    setup.push('const '+pair(i)+'='+(i<2?'[0.,0.]':'pad(c['+i+'])')+';');
    if(i>=2&&used.has(i))setup.push('const '+scalar(i)+'=c['+i+'];');
  }
  for(const {op,out:k,a,b} of steps){
    const binary=b!==undefined,x=bounds.get(a),y=bounds.get(b);
    if(!x||binary&&!y||!Number.isSafeInteger(k)||k<2||bounds.has(k))throw TypeError('Invalid equation order');
    const periodic=op==='sin'||op==='cos';
    if(!periodic&&!Object.hasOwn(names,op))throw TypeError('Invalid equation instruction');
    const constant=invariant.has(a)&&(!binary||invariant.has(b));
    const code=constant?fixed:moving;
    if(constant)invariant.add(k);
    if(used.has(k)){
      const p=scalar(a),q=scalar(b);
      const expr=binary?p+op+q:op==='neg'?'-'+p:'Math.'+op+'('+p+')';
      (constant?setup:forward).push('const '+scalar(k)+'='+expr+';');
    }
    // Common subexpressions alias only sealed intermediates in this call.
    const key=op+':'+x+':'+y;
    if(copies.has(key)){bounds.set(k,copies.get(key));continue;}
    let label=pair(k);
    if(periodic){
      if(!trig.has(x)){
        const both='t'+k;
        setup.push('const '+both+'=[[0.,0.],[0.,0.]];');
        code.push('trig('+x+','+both+');');
        trig.set(x,both);
      }
      label=trig.get(x)+(op==='sin'?'[0]':'[1]');
    }else{
      setup.push('const '+label+'=[0.,0.];');
      code.push(names[op]+'('+x+','+(binary?y+',':'')+label+');');
    }
    bounds.set(k,label);copies.set(key,label);
  }
  const result=out.map(i=>bounds.get(i)+'.slice()');
  return [
    'function bind({add,sub,mul,div,neg,root,trig,pad},c){',
    ...setup,
    'let ready=false;',
    'function image(t){',
    'pad(t[0],t[1],b0);pad(t[2],t[3],b1);',
    'if(!ready){',...fixed,'ready=true;}',
    ...moving,
    'return {X:'+result[0]+',Y:'+result[1]+',J:['+result.slice(2).join(',')+']};}',
    'function sample(p0,p1,a,i){',...forward,
    'a[i]='+scalar(out[0])+';a[i+1]='+scalar(out[1])+';}',
    'return {image,sampler:()=>sample};}'
  ].join('\n');
}

// Static builds only. Standalone web programs receive the already lowered
// function as compiler output and never need a code evaluator on the page.
export function buildEquation(source,values){
  const bind=Function('"use strict";return ('+source+');')();
  return bind(math,values);
}
