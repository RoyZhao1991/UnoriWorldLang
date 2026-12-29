// A pair of axis specializations of the same lower envelope. The host
// provides the exact ordered sites from the half-coverage crossing scan.
// No instructions in this module can address the world's linear memory.
import {encode} from './wasm.mjs';
export const envelopeBytes=6*1024*1024;

function sweep(vertical){
  const f={name:vertical?'down':'across',params:10,locals:Array(10).fill('i32'),results:[],body:[]};
  const local=id=>({o:'l',id}),alloc=(type='i32')=>local(f.locals.push(type)-1);
  const [i,n,W,count,active,current,sites,costs,starts,sign]=f.locals.map((_,id)=>local(id));
  const j=alloc(),rank=alloc(),top=alloc(),prior=alloc(),pos=alloc(),t=alloc(),d=alloc();
  const p=alloc('f64'),cost=alloc('f64'),s=alloc('f64'),squared=alloc('f64');
  const c=v=>({o:'c',t:'i32',v}),set=(a,e)=>({o:'set',id:a.id,e});
  const unary=op=>a=>({o:'u',op,a}),binary=op=>(a,b)=>({o:'b',op,a,b});
  const add=binary('i32.add'),sub=binary('i32.sub'),mul=binary('i32.mul');
  const lt=binary('i32.lt_s'),ge=binary('i32.ge_s');
  const f64=unary('f64.convert_i32_s'),load32=unary('f64.promote_f32'),store32=unary('f32.demote_f64');
  const rounded=a=>load32(store32(a));
  const plus=binary('f64.add'),minus=binary('f64.sub'),times=binary('f64.mul'),over=binary('f64.div');
  const greater=binary('f64.gt'),min=binary('f64.min'),sqrt=unary('f64.sqrt');
  const index=(a,b,t)=>add(a,mul(b,c(t==='f64'?8:4)));
  const read=(a,b,t='i32')=>({o:'ld',t,a:index(a,b,t),off:0});
  const write=(a,b,e,t='i32')=>({o:'st',t,a:index(a,b,t),e,off:0});
  const iff=(c,th,el=[])=>({o:'if',c,th,el}),exit=lab=>({o:'br',lab});
  const loop=(brk,body)=>({o:'loop',brk,cont:brk+'-next',body});
  const range=(name,v,hi,body)=>({o:'for',lo:c(0),hi,v:v.id,brk:name,cont:name+'-next',body});
  const next=add(top,c(1)),prev=sub(top,c(1));
  const zero=c(0),minusInfinity=over(f64(c(-1)),f64(zero));
  // Preserve both f32 rounding points of the JS reference. Coordinates,
  // intersections, interpolation and square roots remain in binary64.
  f.body.push(
    set(top,c(-1)),
    range('sites',rank,count,[
      set(j,read(active,rank)),
      set(p,minus(read(current,j,'f64'),f64(i))),
      set(cost,rounded(times(p,p))),
      loop('hull',[
        iff(lt(top,zero),[set(s,minusInfinity),exit('hull')]),
        set(prior,read(sites,top)),
        set(s,times(plus(f64(add(j,prior)),over(minus(cost,load32(read(costs,top,'f32'))),f64(sub(j,prior)))),
          over(f64(c(1)),f64(c(2))))),
        iff(greater(s,read(starts,top,'f64')),[exit('hull')]),
        set(top,prev)
      ]),
      iff(greater(s,f64(n)),[exit('sites-next')]),
      set(top,next),write(sites,top,j),write(costs,top,store32(cost),'f32'),write(starts,top,s,'f64')
    ]),
    set(t,zero),
    range('pixels',j,n,[
      loop('seek',[
        iff(ge(t,top),[exit('seek')]),
        iff(greater(read(starts,add(t,c(1)),'f64'),f64(j)),[exit('seek')]),
        set(t,add(t,c(1)))
      ]),
      set(d,sub(j,read(sites,t))),
      set(squared,plus(f64(mul(d,d)),load32(read(costs,t,'f32')))),
      set(pos,vertical?add(mul(i,W),j):add(mul(j,W),i)),
      ...(vertical?[
        set(squared,sqrt(rounded(min(load32(read(zero,pos,'f32')),squared)))),
        iff(lt({o:'ld',a:add(sign,pos),t:'u8',off:0},c(128)),[set(squared,unary('f64.neg')(squared))])
      ]:[]),
      write(zero,pos,store32(squared),'f32')
    ])
  );
  return f;
}

export function inkEnvelopeKernel(){
  const x=sweep(false),y=sweep(true);
  return encode({funcs:[x,y],exports:{x,y}},{memBytes:envelopeBytes,names:false});
}
