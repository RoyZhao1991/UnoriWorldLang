// CPU reference for the two moving seams of the Triptych receiver.
// classify isolates the exit-plane roots independently of the renderer.
import assert from 'node:assert/strict';
import {classify} from '../fold-flux-reference.mjs';
import {target} from '../triptych-reference.mjs';

function angle(seconds){
  assert.ok(Number.isFinite(seconds)&&seconds>=0&&seconds<=6.001);
  return .033*Math.sin(.52*seconds);
}

// Project the gap centers y = ±.3 at z=8 onto the receiver at z=12.
// The band is fixed in world units, independent of the rendered pixels.
export function rangeFor(w,seconds){
  assert.ok(Number.isInteger(w)&&w>0&&w%16===0);
  const offset=3*Math.sin(angle(seconds)),range=[];
  for(let y=0;y<w*9/16;y++){
    if(Math.abs(Math.abs(target(0,y,w)[1]+offset)-.3)<.095)range.push(y);
  }
  return range;
}

function pixels(w,range){
  assert.ok(Number.isInteger(w)&&w>0&&Array.isArray(range));
  assert.ok(range.every(y=>Number.isInteger(y)&&y>=0&&y<w*9/16));
  assert.equal(new Set(range).size,range.length,'duplicate receiver rows');
  return w*range.length;
}

export function reference(w,seconds,range=rangeFor(w,seconds)){
  const count=pixels(w,range),rgb=new Float32Array(count*4);
  const a=angle(seconds),lx=-.6*Math.cos(a),ly=-.6*Math.sin(a);
  let unresolved=0,zero=0,side=0,many=0,pos=0;
  for(const y of range)for(let x=0;x<w;x++){
    const q=classify(x,y,w,seconds);
    let direct=0;
    if(q.direct){
      const [px,py]=target(x,y,w),eye=Math.hypot(px,py,13.996);
      const e=.8*(1+(lx*px+ly*py+.8*13.996)/eye)-.5;
      const diffuse=(1+e*(1-13.996/eye)**5)*(1+e*.2**5);
      direct=1.65*.82*.8*diffuse;
    }
    // Sum in binary64 and round once per channel, even at a caustic.
    const sum=[direct,direct,direct];
    for(const paths of [q.front,q.side])for(const path of paths){
      for(let j=0;j<3;j++)sum[j]+=path.rgb[j];
    }
    if(q.unknown)unresolved++;
    if(q.shadow)zero++;
    if(q.side.length)side++;
    if(q.front.length+q.side.length+Number(q.direct)>1)many++;
    rgb.set(sum,pos);
    // An ambiguous route must never serve as proof of shadow.
    rgb[pos+3]=q.unknown?-1:4*q.front.length+2*q.side.length+Number(q.direct);
    pos+=4;
  }
  return {rgb,unresolved,zero,side,many,count};
}

function half(word){
  const exponent=(word>>10)&31,fraction=word&1023;
  assert.notEqual(exponent,31,'non-finite rgba16float radiance');
  return (word&32768?-1:1)*(exponent?(1+fraction/1024)*2**(exponent-15):fraction*2**-24);
}

// buf holds exactly the selected rows in range order, little-endian
// rgba16float. The alpha of the capture carries no path information.
export function compare(rgb,buf,w,range){
  const count=pixels(w,range);
  assert.ok(rgb instanceof Float32Array&&Buffer.isBuffer(buf));
  assert.equal(rgb.length,4*count,'reference size');
  assert.equal(buf.length,8*count,'capture size');
  const stats={n:0,zeros:0,lost:0,falseLit:0,bad:0,over:0,rare:0,dup:0,side:0};
  const samples={};
  let err=0,abs=0;
  for(let i=0;i<count;i++){
    const flags=rgb[4*i+3];
    const actual=[half(buf.readUInt16LE(8*i)),half(buf.readUInt16LE(8*i+2)),half(buf.readUInt16LE(8*i+4))];
    if(flags<0)continue;
    stats.n++;
    const expected=[rgb[4*i],rgb[4*i+1],rgb[4*i+2]];
    assert.ok(expected.every(Number.isFinite)&&Number.isInteger(flags),'invalid reference');
    function record(kind){
      stats[kind]++;
      if(stats[kind]<=3){
        (samples[kind]??=[]).push({x:i%w,y:range[Math.floor(i/w)],flags,expected,actual});
      }
    }
    const high=Math.max(...expected),peak=Math.max(...actual);
    if(high>0&&!peak)record('zeros');
    if(high>.05&&peak<.05)record('lost');
    if(high===0&&peak)record('falseLit');
    const rel=(actual[0]+actual[1]+actual[2])/Math.max(1e-6,expected[0]+expected[1]+expected[2])-1;
    const delta=Math.max(Math.abs(actual[0]-expected[0]),Math.abs(actual[1]-expected[1]),Math.abs(actual[2]-expected[2]));
    abs+=delta;
    if(flags>=4&&flags%4>=2&&rel<-.01)record('side');
    if(delta>.002&&Math.abs(rel)>.01){
      record(rel<0?'bad':'over');
      if(rel<-.9)record('rare');
      if(rel>.9)record('dup');
    }
    if(high>.05)err+=Math.min(1,Math.abs(rel));
  }
  return {...stats,err:+err.toFixed(2),abs:+abs.toFixed(2),samples};
}
