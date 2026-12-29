// Independent DC reference. The driving lead and remote load have 0.5 and
// 2 ohms respectively. No WL geometry, generated coefficients, pivots or
// cache counters enter this calculation.
import assert from 'node:assert/strict';

export function expected({travel,clearance,density,drive,zero,coat=1,isolate=false},n){
  assert.ok(n===3||n===4);
  const nextArea=2*Math.max(0,4-Math.abs(travel));
  if(clearance<0&&nextArea>0)return {code:8};
  if(density<0&&(nextArea>0||n===4))return {code:10};
  const area=clearance===0?nextArea:0;
  const inferredGain=density*area;
  const appliedGain=isolate?0:coat*inferredGain;
  if(appliedGain<0)return {code:12};
  // If both faces of the ungrounded slider disconnect, its potential is
  // arbitrary. One broken supply contact alone is a solvable open circuit.
  const second=density*nextArea;
  if(!second)return {code:11};
  // Clear the denominators of the series resistance before division.
  // All operands through the numerator and denominator are small dyadic
  // rationals for the cases below. Only the final quotient needs rounding.
  const pair=appliedGain*second;
  let numerator=2*drive*pair,denominator=5*pair+2*(appliedGain+second);
  if(n===4){
    const terminal=8*density;
    numerator*=terminal;
    denominator=denominator*terminal+2*pair;
  }
  const amps=numerator/denominator;
  return {code:0,amps,reverseAmps:-amps,inlet:zero+drive-amps/2,outlet:zero+2*amps,
    area,freeArea:28-area,normal:area>0?-1:0,appliedGain,inferredGain,
    sourceId:isolate?3:coat===1?1:2};
}

export function sequence(local){
  const initial={travel:0,clearance:0,density:0.5,drive:6,zero:0,...(local&&{coat:1,isolate:false})};
  const steps=[],step=(name,inputs={})=>steps.push({name,inputs:{...initial,...inputs}});
  step('initial');
  step('partial',{travel:1.25});
  step('pull',{clearance:0.125});
  step('one-f32-ulp-away',{clearance:2**-24});
  step('returned');
  if(local){
    step('surface',{coat:0.5});
    step('command',{coat:0.5,isolate:true});
    step('slide-while-disabled',{coat:0.5,isolate:true,travel:2});
    step('change-while-disabled',{coat:0.5,isolate:true,travel:2,density:2});
    step('release-to-custom',{coat:0.5,travel:2,density:2});
    step('release-to-automatic',{travel:2,density:2});
    step('invalid-custom',{coat:-1});
    step('explicit-supersedes-custom',{coat:-1,isolate:true});
    step('invalid-after-release',{coat:-1});
    step('zero-custom',{coat:0});
    step('restored');
  }
  step('edge-only',{travel:4});
  step('free-slider',{travel:-5});
  step('solid-contact');
  step('interpenetrating',{clearance:-0.25});
  step('invalid-medium',{density:-0.25});
  step('no-conduction',{density:0});
  step('cold-recovery');
  step('no-voltage',{drive:0,zero:2});
  const choices=local?[{}, {coat:0.5}, {coat:2}, {coat:0.5,isolate:true}]:[{}];
  for(const zero of [0,-1])for(const drive of [6,-3])for(const density of [0.125,0.5,2]){
    for(let i=-31;i<=31;i++)for(const policy of choices){
      step('sweep',{travel:i/8,density,drive,zero,...policy});
    }
  }
  step('end');
  return steps;
}

// Bounds are absolute and in the corresponding SI units. The range here
// is |V|<=6, G<=32 S. Check the residual as an independent condition.
export const limits={inlet:0.000015,outlet:0.000015,amps:0.000015,reverseAmps:0.00006,residual:0.00009};
export function verifyStep(observation,want,local,previous,label,max){
  assert.equal(observation.code,want.code,label+' status '+JSON.stringify(observation));
  if(want.code!==0){
    assert.ok(previous);
    assert.deepEqual({...observation,code:0},{...previous,code:0},label+' changed last good reading');
    return;
  }
  for(const key of ['area','freeArea','normal','appliedGain',...(local?['sourceId','inferredGain']:[])]){
    assert.ok(observation[key]===want[key],label+' '+key+': '+observation[key]+' vs '+want[key]);
  }
  for(const [key,limit] of Object.entries(limits)){
    const error=Math.abs(observation[key]-(key==='residual'?0:want[key]));
    assert.ok(error<=limit,label+' '+key+' error '+error+' > '+limit);
    max[key]=Math.max(max[key]??0,error);
  }
  assert.ok(observation.residual>=0);
  assert.ok(Math.abs(observation.amps+observation.reverseAmps)<=limits.amps+limits.reverseAmps,label+' reversed direction');
}
