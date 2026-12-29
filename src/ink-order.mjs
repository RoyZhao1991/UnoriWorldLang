// Use the compiler's deterministic scalar IR on a separate, bounded arena.
// Scratch addresses are constant for an entire presentation. No author
// memory or host callback is imported. The source IDs always fit i32.
import {encode} from './wasm.mjs';
const c=v=>({o:'c',t:'i32',v});
const local=id=>({o:'l',id});
const set=(v,e)=>({o:'set',id:v.id,e});
const unary=op=>a=>({o:'u',op,a});
const binary=op=>(a,b)=>({o:'b',op,a,b});
const add=binary('i32.add'),sub=binary('i32.sub'),mul=binary('i32.mul');
const lt=binary('i32.lt_s'),eq=binary('i32.eq'),or=binary('i32.or'),and=binary('i32.and');
const shr=binary('i32.shr_s'),promote=unary('f64.promote_f32');
const plus=binary('f64.add'),minus=binary('f64.sub'),times=binary('f64.mul'),gt=binary('f64.gt');
const min=binary('i32.min');
const iff=(c,th,el=[])=>({o:'if',c,th,el});
const ret=(...es)=>({o:'ret',es});
const call=(fn,args,dst)=>({o:'call',fn,args,outs:dst?[dst.id]:[]});
const zero=c(0),one=c(1),four=c(4),increment=i=>add(i,one);
const index=(base,i)=>add(base,mul(i,four));
const read=(base,i)=>({o:'ld',a:index(base,i),t:'i32',off:0});
const put=(base,i,e)=>({o:'st',a:index(base,i),t:'i32',off:0,e});
const at=(point,id,axis)=>promote({o:'ld',t:'f32',a:add(point,mul(id,c(16))),off:axis*4});
const span=(point,a,b,axis)=>minus(at(point,a,axis),at(point,b,axis));
const range=(i,lo,hi,body)=>({o:'for',v:i.id,lo,hi,body,brk:'end'+i.id,cont:'next'+i.id});

export function orderKernel(limit){
  if(!Number.isInteger(limit)||limit<1||limit>65536)throw Error('invalid order workspace');
  const funcs=[];
  const fn=(name,params,results=[])=>{
    const f={name,params:params.length,locals:params.slice(),results,body:[]};
    funcs.push(f);
    return [f,(type='i32')=>local(f.locals.push(type)-1),...params.map((_,j)=>local(j))];
  };
  const ints=n=>Array(n).fill('i32');
  const pos=i=>c(4*limit*i);
  const src=pos(0),dst=pos(4),ax=pos(8),ay=pos(9),bx=pos(10),by=pos(11);
  const order=pos(12),map=pos(13),claimed=pos(14),scratch=pos(15),side=pos(16),bins=pos(17);
  const memBytes=4*(17*limit+2048);
  const [sort,reg,points,x,y,l,r]=fn('sort',ints(5));
  {
    const i=reg(),bucket=reg(),id=reg(),ptr=reg(),total=reg();
    // Eleven bits at a time cover positive finite f32 in three passes.
    // The two keys are ordered stably. In the last pass we preserve the
    // x ordering by using a third, non-aliasing temporary array.
    function pass(from,to,axis,shift){
      const size=shift===22?512:2048;
      const key=and(shr({o:'ld',a:add(points,mul(id,c(16))),t:'i32',off:axis*4},c(shift)),c(size-1));
      return [
        range(i,zero,c(size),[put(bins,i,zero)]),
        range(i,l,r,[set(id,read(from,i)),set(bucket,key),
          put(bins,bucket,increment(read(bins,bucket)))]),
        set(total,zero),
        range(i,zero,c(size),[set(ptr,read(bins,i)),put(bins,i,total),set(total,add(total,ptr))]),
        range(i,l,r,[set(id,read(from,i)),set(bucket,key),set(ptr,read(bins,bucket)),
          put(to,add(l,ptr),id),put(bins,bucket,increment(ptr))])
      ];
    }
    const rank=(from,to,tmp,axis)=>[
      ...pass(from,to,axis,0),...pass(to,tmp,axis,11),...pass(tmp,to,axis,22)
    ];
    sort.body.push(...rank(x,scratch,x,1),...rank(scratch,x,scratch,0),...rank(x,y,scratch,1));
  }
  const [sortA,,a0,a1]=fn('source',ints(2)),[sortB,,b0,b1]=fn('target',ints(2));
  sortA.body.push(call(sort,[src,ax,ay,a0,a1]));
  sortB.body.push(call(sort,[dst,bx,by,b0,b1]));
  const [split,slot,major,minor,low,mid,high]=fn('split',ints(5));
  {
    const i=slot(),j=slot(),left=slot(),right=slot(),take=slot();
    split.body.push(
      range(i,low,mid,[put(side,read(major,i),one)]),
      range(i,mid,high,[put(side,read(major,i),zero)]),
      set(left,low),set(right,zero),
      range(i,low,high,[
        set(j,read(minor,i)),set(take,read(side,j)),put(minor,left,j),put(scratch,right,j),
        set(left,add(left,take)),set(right,sub(increment(right),take))
      ]),
      range(i,mid,high,[put(minor,i,read(scratch,sub(i,mid)))])
    );
  }
  const metrics=Array(4).fill('f64');
  const [pair,slotP,lo,hi,u,v,filled,dx,dy,wx,wy]=fn('pair',[...ints(5),...metrics],['i32']);
  {
    const m=slotP(),k=slotP(),p=slotP(),q=slotP(),s=slotP(),t=slotP(),i=slotP(),j=slotP();
    const re=()=>slotP('f64'),x=re(),y=re(),best=re(),cost=re();
    const width=(A,B,axis,w)=>times(w,plus(
      span(src,read(A,sub(hi,one)),read(A,lo),axis),
      span(dst,read(B,sub(v,one)),read(B,u),axis)));
    const middle=(l,r)=>shr(add(l,r),one);
    const divide=(l,m,r,u,k,v)=>[
      call(pair,[l,m,u,k,filled,dx,dy,wx,wy],filled),
      call(pair,[m,r,k,v,filled,dx,dy,wx,wy],filled)
    ];
    const emit=(s,t)=>[put(map,s,t),put(claimed,t,one),put(order,filled,s),set(filled,increment(filled))];
    const both=and(eq(sub(hi,lo),c(2)),eq(sub(v,u),c(2)));
    const half=(a,b,g,h)=>[
      iff(both,[...emit(read(a,lo),read(b,u)),...emit(read(a,m),read(b,k)),ret(filled)]),
      call(split,[a,g,lo,m,hi]),call(split,[b,h,u,k,v])
    ];
    const notHorizontal=gt(width(ay,by,1,dy),width(ax,bx,0,dx));
    pair.body.push(
      iff(or(eq(sub(hi,lo),one),eq(sub(v,u),one)),[
        set(p,read(ax,lo)),set(q,read(bx,u)),
        iff(or(lt(one,sub(hi,lo)),lt(one,sub(v,u))),[
          // Distances are finite for validated f32 inputs and scaled weights.
          set(best,binary('f64.div')(unary('f64.convert_i32_s')(one),unary('f64.convert_i32_s')(zero))),
          range(i,lo,hi,[set(s,read(ax,i)),
            range(j,u,v,[set(t,read(bx,j)),
              set(x,minus(at(src,s,0),at(dst,t,0))),set(y,minus(at(src,s,1),at(dst,t,1))),
              set(cost,plus(times(times(wx,x),x),times(times(wy,y),y))),
              iff(gt(best,cost),[set(best,cost),set(p,s),set(q,t)])
            ])
          ])
        ]),
        ...emit(p,q),ret(filled)
      ]),
      set(m,middle(lo,hi)),set(k,middle(u,v)),
      iff(notHorizontal,half(ay,by,ax,bx),half(ax,bx,ay,by)),
      ...divide(lo,m,hi,u,k,v),ret(filled)
    );
  }
  const [repair,slotR,begin,end,gx,gy]=fn('repair',[...ints(2),'f64','f64']);
  {
    const i=slotR(),j=slotR(),p=slotR(),q=slotR(),s=slotR(),t=slotR();
    const dot=axis=>times(span(src,p,q,axis),span(dst,s,t,axis));
    const negative=gt(unary('f64.convert_i32_s')(zero),plus(times(gx,dot(0)),times(gy,dot(1))));
    repair.body.push(range(i,begin,end,[
      set(p,read(order,i)),set(s,read(map,p)),
      range(j,increment(i),min(end,add(i,c(5))),[
        set(q,read(order,j)),set(t,read(map,q)),
        iff(negative,[put(map,p,t),put(map,q,s),set(s,t)])
      ])
    ]));
  }
  const bytes=encode({funcs,exports:{source:sortA,target:sortB,pair,repair}},{memBytes,names:false});
  return {bytes,limit,memBytes};
}
