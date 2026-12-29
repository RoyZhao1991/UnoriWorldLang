// Test kernel only. In the private test instance reserve the same world field
// span as in a view, with arbitrary canaries before and after the destination.
// For N scalar input values, place G[p] in F[3N+p] (measured in floats).
// At pixel p the previous writes end at 4p-1 < 3N+p. All future input
// is still intact. Recover previous values exactly from the emitted Z lane.
import {encode} from '../../../src/wasm.mjs';

export function generate({magnitude='full'}={}){
  const f={name:'field',params:4,locals:['i32','i32','f64','f64'],results:[],body:[]};
  const l=id=>({o:'l',id}),temp=t=>l(f.locals.push(t)-1);
  const [out,n,ix,iy]=f.locals.map((_,i)=>l(i));
  const src=temp('i32'),i=temp('i32'),j=temp('i32'),row=temp('i32');
  const z=temp('f64'),x=temp('f64'),y=temp('f64'),inv=temp('f64'),r=temp('f64');
  const int=v=>({o:'c',t:'i32',v}),set=(a,e)=>({o:'set',id:a.id,e});
  const unary=op=>a=>({o:'u',op,a}),binary=op=>(a,b)=>({o:'b',op,a,b});
  const plus=binary('i32.add'),minus=binary('i32.sub'),mul=binary('i32.mul');
  const add=binary('f64.add'),sub=binary('f64.sub'),times=binary('f64.mul'),div=binary('f64.div');
  const gt=binary('f64.gt'),min=binary('f64.min'),neg=unary('f64.neg'),sqrt=unary('f64.sqrt');
  const max=(a,b)=>neg(min(neg(a),neg(b)));
  const as64=unary('f64.promote_f32'),as32=unary('f32.demote_f64');
  const real=v=>as64({o:'c',t:'f32',v});
  const load=(a,off=0)=>as64({o:'ld',t:'f32',a,off});
  const store=(off,e)=>({o:'st',t:'f32',a:out,off,e:as32(e)});
  const loop=(v,body)=>({o:'for',v:v.id,lo:int(1),hi:minus(n,int(1)),body,brk:'b'+v.id,cont:'c'+v.id});
  const one=real(1),half=real(.5);
  const sample=(h,v)=>{
    const L=h===-1?z:load(minus(out,int(8)));
    const R=h===1?z:load(src,4);
    const T=v===-1?z:load(minus(out,row),8);
    const B=v===1?z:load(plus(src,mul(n,int(4))));
    // Preserve JS order: horizontal scales the difference twice. Vertical
    // pre-scales iy. Every loaded value is exactly representable in f64.
    const gx=times(sub(L,R),ix);
    const gy=times(sub(T,B),v===0?times(iy,half):iy);
    return [
      set(z,load(src)),set(x,h===0?times(gx,half):gx),set(y,gy),
      set(r,add(times(x,x),times(y,y))),
      magnitude==='branch'
        ?{o:'if',c:gt(one,r),th:[set(inv,one)],el:[set(inv,div(one,sqrt(r)))]}
        :set(inv,div(one,max(one,sqrt(r)))),
      store(0,times(x,inv)),store(4,times(y,inv)),store(8,z),
      store(12,max(real(0),min(one,add(half,times(z,iy))))),
      set(src,plus(src,int(4))),set(out,plus(out,int(16)))
    ];
  };
  const band=v=>[...sample(-1,v),loop(i,sample(0,v)),...sample(1,v)];
  f.body.push(set(src,plus(out,mul(mul(n,n),int(12)))),set(row,mul(n,int(16))),
    ...band(-1),loop(j,band(0)),...band(1));
  return {funcs:[f],exports:{expand:f}};
}

export function build(side,options){
  const bytes=encode(generate(options),{memBytes:side*side*16+65536,names:false});
  const X=new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
  const buffer=new Uint8Array(X.memory.buffer);
  function run(dst,grid,side,aspect){
    dst.set(grid,3*grid.length);
    X.expand(dst.byteOffset,side,(side-1)/aspect,side-1);
  }
  return {run,buffer,bytes};
}
