// Backend lowering for dense, checked maps. Partition pure index-dependent
// arguments by their actual Wasm bits, never by a tolerance. Recompute each
// expensive function of (class, live inputs) once per eligible invocation.
import {encode} from './wasm.mjs';

const c=v=>({o:'c',t:'i32',v}),local=(id,t='i32')=>({o:'l',id,t});
const op=(name,a,b)=>({o:'b',op:'i32.'+name,t:'i32',a,b});
const load=(t,off,a)=>({o:'ld',t,off,a});
const fields=['a','b','c'];
const branches=['th','el','body'];
const zero=e=>e.o==='c'&&e.v===0;
const children=e=>fields.filter(k=>e[k]?.o);
const word=i=>op('mul',i,c(4));
const MAX_WORDS=1<<20;
const MIN_WORDS=4096;
const MAX_BYTES=4<<20;

// Count reads, including those after the loop and in other branches.
// Replacing a loop must not leave a local visible with a different value.
function reads(list){
  const uses=new Map();
  function visit(e){
    if(e.o==='l')uses.set(e.id,(uses.get(e.id)??0)+1);
    for(const k of ['a','b','c','i','e','lo','hi'])if(e[k]?.o)visit(e[k]);
    for(const a of [e.es,e.args,e.th,e.el,e.body])if(a)for(const v of a)visit(v);
  }
  for(const s of list)visit(s);
  return uses;
}

function graph(s,total,arrays){
  const store=s.body.at(-1);
  if(!zero(s.lo)||store?.o!=='st'||store.t!=='f32'||s.body.length>128)return;
  const n=arrays.get(store.off);
  if(!n||n<MIN_WORDS||n>MAX_WORDS)return;
  // Constant short sweeps have no full or dynamic-packet path. Do not
  // ship a table that can never be reached.
  if(s.hi.o==='c'&&s.hi.v!==n)return;
  const defs=new Map(),seen=reads(s.body);
  for(const x of s.body){
    if(x.o!=='set')continue;
    if(defs.has(x.id)||x.id===s.v||seen.get(x.id)!==total.get(x.id))return;
    defs.set(x.id,null);
  }
  const index=local(s.v);
  let ok=true;
  const safeLoad=e=>e.o==='ld'&&zero(e.a)&&['i32','f32'].includes(e.t)&&
    (e.off+4<=store.off||e.off>=store.off+4*n);
  const invariant=e=>e.o==='c'||safeLoad(e)||e.o==='l'&&e.id!==s.v&&!defs.has(e.id);
  if(!invariant(s.hi))return;
  // Only total operations. No branches, loop-carried assignments, indirect
  // reads, callbacks or additional writes, even in otherwise dead code.
  function expand(e){
    if(e.o==='c'&&!(e.t==='i32'?(e.v|0)===e.v:e.t==='f32'&&Number.isFinite(Math.fround(e.v))))ok=false;
    if(invariant(e))return e;
    if(e.o==='l'){
      if(e.id===s.v)return index;
      if(defs.get(e.id))return defs.get(e.id);
    }else if(['b','u','sel'].includes(e.o)&&['f32','i32'].includes(e.t)&&
      (!/i32\.(div|rem)_s/.test(e.op)||e.b.o==='c'&&e.b.v>0)){
      const node={...e};
      for(const k of children(e))node[k]=expand(e[k]);
      return node;
    }
    ok=false;return c(0);
  }
  const checks=[];
  for(const x of s.body.slice(0,-1)){
    if(x.o==='set')defs.set(x.id,expand(x.e));
    else if(x.o==='chk'&&x.n===n)checks.push({...x,i:expand(x.i)});
    else return;
  }
  const address=expand(store.a),value=expand(store.e);
  if(!ok||address.op!=='i32.mul'||address.b.o!=='c'||address.b.v!==4)return;
  const k=address.a;
  if(checks.some(x=>x.i!==k))return;
  let base=c(0);
  if(k!==index){
    if(k.op!=='i32.add'||(k.a!==index&&k.b!==index))return;
    base=k.a===index?k.b:k.a;
    if(!invariant(base))return;
    if(base.o==='c'&&(base.v<0||base.v>=n||s.hi.o==='c'&&base.v!==0))return;
  }
  return {index,k,base,store,n,value,checks};
}

// Keep independent expensive components separate, but allow several
// index inputs to meet below a nonlinear operation. A repeated marginal
// value alone cannot justify sharing that operation.
// Use the same DAG node for every reference to a previously defined local.
function terms({value,index,k}){
  const analysis=new Map();
  const info=e=>{
    if(analysis.has(e))return analysis.get(e);
    const args=children(e).map(x=>info(e[x]));
    const varies=e===k||e===index||args.some(x=>x.varies);
    const live=e!==k&&e!==index&&(e.o==='l'||e.o==='ld'||args.some(x=>x.live));
    const keys=new Set(),ops=new Set();
    if(varies&&!live)keys.add(e);
    if(varies&&live){
      ops.add(e);
      for(const x of args){
        for(const key of x.keys)keys.add(key);
        for(const node of x.ops)ops.add(node);
      }
    }
    const r={varies,live,keys,ops};
    analysis.set(e,r);return r;
  };
  const result=[],visited=new Map(),selected=new Set();
  function walk(e,limit=5){
    if(selected.has(e)||(visited.get(e)??0)>=limit)return;
    visited.set(e,limit);
    const {keys,ops}=info(e);
    if(ops.size<16)return;
    const separate=keys.size>1&&children(e).some(p=>{
      const part=info(e[p]);
      return part.ops.size>=16&&part.keys.size<keys.size;
    });
    if(!separate&&keys.size>0&&keys.size<limit&&e.t==='f32'){
      // First try the whole nonlinear expression. If its tuple does not
      // repeat, expose smaller independent subgraphs, skipping the chain
      // of nodes with exactly the failed tuple (e.g. range reduction).
      selected.add(e);
      result.push({root:e,keys:[...keys],operations:ops.size,split(){
        if(keys.size>1)for(const p of children(e))walk(e[p],keys.size);
      }});return;
    }
    for(const p of children(e))walk(e[p],limit);
  }
  walk(value);
  return result;
}

// Recover straight-line locals instead of duplicating shared nodes in the
// emitted expression tree. Replacement inputs are read at original precision.
function materialize(e,locals,body,replace){
  const dag=new Map(replace);
  function visit(x){
    if(dag.has(x))return dag.get(x);
    if(x.o==='c'||x.o==='l'||x.o==='ld')return x;
    const r={...x};
    for(const k of children(x))r[k]=visit(x[k]);
    const id=locals.push(x.t)-1,ref=local(id,x.t);
    body.push({o:'set',id,e:r});dag.set(x,ref);return ref;
  }
  return visit(e);
}

// Compile only the static argument into a closed, temporary function.
// Integer results are the bits of the argument, including the sign of zero.
function partition(input,g){
  const {n,k,index}=g;
  const projected=new Map([[k,index],[index,index]]);
  function project(e){
    if(projected.has(e))return projected.get(e);
    const r={...e};
    for(const p of children(e))r[p]=project(e[p]);
    projected.set(e,r);return r;
  }
  const key=project(input);
  if(!['i32','f32'].includes(key.t))return;
  const body=[],locals=['i32'];
  const evaluated=[];
  const v=materialize(key,locals,evaluated,[[index,local(0)]]);
  // Arithmetic NaN payloads are not portable. Refuse the candidate even
  // if a later operation (e.g. a select) would hide a nonfinite value.
  for(const row of evaluated){
    body.push(row);
    if(row.e.t==='f32'){
      const abs={o:'u',op:'f32.abs',t:'f32',a:local(row.id,'f32')};
      const finite={o:'b',op:'f32.lt',t:'i32',a:abs,b:{o:'c',t:'f32',v:Infinity}};
      body.push({o:'if',c:finite,th:[],el:[{o:'trap',site:1}]});
    }
  }
  body.push({o:'ret',es:[key.t==='i32'?v:{o:'u',op:'i32.reinterpret_f32',t:'i32',a:v}]});
  const f={name:'key',params:1,locals,body,results:['i32']};
  const bytes=encode({funcs:[f],exports:{key:f}},{memBytes:4,names:false});
  const fn=new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.key;
  const max=Math.min(65536,n>>>2),ids=new Uint16Array(n),values=[],groups=new Map();
  for(let i=0;i<n;i++){
    const bits=fn(i)>>>0;
    if(key.t==='f32'&&(bits&0x7f800000)===0x7f800000)return;
    let id=groups.get(bits);
    if(id===undefined){
      if(groups.size>=max)return;
      id=values.length;groups.set(bits,id);values.push(bits);
    }
    ids[i]=id;
  }
  return {key,n,ids,values:Uint32Array.from(values)};
}

// Refine the equivalence relation one argument at a time. Both operands
// of the packed pair are u16 ordinals; no float hash or string coercion.
function joint(keys,g){
  const parts=[];
  for(const input of keys){
    const part=partition(input,g);
    if(!part)return;
    parts.push(part);
  }
  const {n}=g;
  if(parts.length===1)return {...parts[0],columns:[parts[0].values],parts};
  let ids=parts[0].ids;
  const max=Math.min(65536,n>>>2);
  let first;
  for(const right of parts.slice(1)){
    const groups=new Map(),merged=new Uint16Array(n);
    first=[];
    for(let j=0;j<n;j++){
      const pair=ids[j]*65536+right.ids[j];
      let id=groups.get(pair);
      if(id===undefined){
        if(groups.size>=max)return;
        id=first.length;first.push(j);groups.set(pair,id);
      }
      merged[j]=id;
    }
    ids=merged;
  }
  const columns=parts.map(p=>Uint32Array.from(first,j=>p.values[p.ids[j]]));
  for(let i=0;i<n;i++)for(let a=0;a<parts.length;a++)
    if(columns[a][ids[i]]!==parts[a].values[parts[a].ids[i]])return;
  return {ids,n,parts,columns};
}

// Find a smaller lookup representation. Candidate widths come only from
// operators in the key. A repeated class suggests a projection, or two
// axes may have independently repeated rows and columns. Both hypotheses
// must reproduce every original ID through the actual generated lookup.
const twice=i=>op('mul',i,c(2));
function compactMap({parts,ids,n}){
  const dense={data:ids,kind:'dense',read:(i,off)=>load('u16',off,twice(i))};
  const widths=new Set(),visited=new Set();
  function walk(e){
    if(visited.has(e))return;
    visited.add(e);
    if(['i32.rem_s','i32.div_s'].includes(e.op)&&e.b.o==='c'&&e.b.v>=2&&e.b.v<n)
      widths.add(e.b.v);
    for(const k of children(e))walk(e[k]);
  }
  for(const p of parts)walk(p.key);
  const proposals=[];
  for(const w of [...widths].slice(0,4)){
    const h=Math.ceil(n/w),power=!(w&(w-1));
    const x=i=>power?op('and',i,c(w-1)):op('rem_s',i,c(w));
    const y=i=>power?op('shr_s',i,c(Math.log2(w))):op('div_s',i,c(w));
    // The first repetition determines one candidate null direction.
    const first=new Map();
    for(let i=0;i<n;i++){
      const j=first.get(ids[i]);
      if(j===undefined){first.set(ids[i],i);continue;}
      let a=Math.floor(i/w)-Math.floor(j/w),b=j%w-i%w;
      if(!a)break;
      const gcd=(x,y)=>y?gcd(y,x%y):x;
      const d=gcd(a,Math.abs(b));a/=d;b/=d;
      const size=a*(w-1)+Math.abs(b)*(h-1)+1;
      if(size*2<n){
        const offset=b<0?-b*(h-1):0,data=new Uint16Array(size);
        for(let k=0;k<n;k++)data[a*(k%w)+b*Math.floor(k/w)+offset]=ids[k];
        const read=(i,off)=>{
          let j=a===1?x(i):op('mul',c(a),x(i));
          if(b)j=op('add',j,op('mul',c(b),y(i)));
          if(offset)j=op('add',j,c(offset));
          return load('u16',off,twice(j));
        };
        proposals.push({data,kind:'projection',read});
      }
      break;
    }
    // Classify by the first row/column, materialize the smaller grid.
    const cols=new Map(),rows=new Map();
    const rank=(m,v)=>{if(!m.has(v))m.set(v,m.size);return m.get(v);};
    const col=Uint16Array.from({length:w},(_,i)=>rank(cols,ids[i]));
    const row=Uint16Array.from({length:h},(_,i)=>rank(rows,ids[w*i]));
    const size=w+h+cols.size*rows.size;
    if(size*2>=n)continue;
    const data=new Uint16Array(size);
    data.set(col);data.set(row,w);
    for(let i=0;i<n;i++)data[w+h+col[i%w]+cols.size*row[Math.floor(i/w)]]=ids[i];
    const read=(i,off)=>{
      const a=load('u16',off,twice(x(i))),b=load('u16',off+2*w,twice(y(i)));
      return load('u16',off+2*(w+h),twice(op('add',a,op('mul',c(cols.size),b))));
    };
    proposals.push({data,kind:'axes',read});
  }
  for(const candidate of proposals.sort((a,b)=>a.data.length-b.data.length)){
    const bytes=new Uint8Array(candidate.data.buffer);
    const f={name:'lookup',params:1,locals:['i32'],results:['i32'],
      body:[{o:'ret',es:[candidate.read(local(0),0)]}]};
    const code=encode({funcs:[f],exports:{lookup:f}},{memBytes:bytes.length,data:[{addr:0,bytes}],names:false});
    const {lookup}=new WebAssembly.Instance(new WebAssembly.Module(code)).exports;
    let i=0;
    while(i<n&&lookup(i)===ids[i])i++;
    if(i===n)return candidate;
  }
  return dense;
}

// A compact alternative to shipping every representative and its map.
// Fit a separable integer polynomial to candidate ordinal coordinates.
// The fit is untrusted. Check all addresses and reconstructed arguments
// with the actual emitted Wasm, including edges and truncated final rows.
function latticeMap(term,g,record){
  const n=g.n,count=record.columns[0].length;
  if(record.parts.length!==1||count<512||term.keys[0].t!=='f32')return;
  const widths=new Set(),seen=new Set();
  function collect(e){
    if(seen.has(e))return;
    seen.add(e);
    if(['i32.rem_s','i32.div_s'].includes(e.op)&&e.b.o==='c'&&e.b.v>=3&&3*e.b.v<=n)
      widths.add(e.b.v);
    for(const k of children(e))collect(e[k]);
  }
  const key=term.keys[0];
  collect(key);
  if(!widths.size)return;
  const float=v=>({o:'c',t:'f32',v});
  const fp=(name,a,b)=>({o:'b',op:'f32.'+name,t:'f32',a,b});
  // Look through only a short chain of functions of one argument.
  let node=key;
  for(let depth=0;depth<4&&node?.t==='f32';depth++){
    const child=node.o==='u'?node.a:node.o==='b'?
      (node.a.o==='c'?node.b:node.b.o==='c'?node.a:null):null;
    if(child){node=child;continue;}
    const inner=node===key?record:partition(node,g);
    if(!inner||inner.values.length!==count)return;
    const vals=new Float32Array(inner.values.buffer);
    let min=Infinity,max=-Infinity;
    for(const v of vals){min=Math.min(min,v);max=Math.max(max,v);}
    if(!(max>min))return;
    // Only dyadic steps with a bounded span are eligible.
    const span=Math.min(n,8*count),top=Math.floor(Math.log2((max-min)/(count-1)));
    let scale;
    for(let exponent=top;exponent>=top-4;exponent--){
      const step=2**exponent;
      if((max-min)/step>=span||Math.fround(step)!==step)break;
      if(vals.every(v=>Number.isInteger((v-min)/step))){scale=step;break;}
    }
    if(!scale)return;
    const slots=(max-min)/scale+1;
    const mask=new Uint32Array(Math.ceil(slots/32));
    const ranks=Uint32Array.from(vals,v=>(v-min)/scale);
    for(const r of ranks){
      if(mask[r>>>5]&(1<<(r&31)))return;
      mask[r>>>5]|=1<<(r&31);
    }
    const at=i=>ranks[inner.ids[i]];
    function restore(j,locals,body){
      let v={o:'u',op:'f32.convert_i32_s',t:'f32',a:j};
      if(scale!==1)v=fp('mul',v,float(scale));
      if(min!==0)v=fp('add',v,float(min));
      return materialize(key,locals,body,[[node,v]]);
    }
    const locals=['i32'],body=[],value=restore(local(0),locals,body);
    body.push({o:'ret',es:[{o:'u',op:'i32.reinterpret_f32',t:'i32',a:value}]});
    const evaluate=fn=>{
      const wasm=encode({funcs:[fn],exports:{test:fn}},{memBytes:4,names:false});
      return new WebAssembly.Instance(new WebAssembly.Module(wasm)).exports.test;
    };
    const recover=evaluate({name:'key',params:1,locals,body,results:['i32']});
    const expected=new Uint32Array(slots);
    for(const r of ranks)expected[r]=recover(r)>>>0;
    for(let j=0;j<n;j++)if(expected[at(j)]!==record.values[record.ids[j]])return;

    for(const w of [...widths].slice(0,4)){
      const origin=at(0),pow=!(w&(w-1));
      const axis=stride=>{
        const b=(at(2*stride)-2*at(stride)+origin)/2;
        const a=at(stride)-origin-b;
        if(!Number.isInteger(b))return;
        const apply=x=>{
          const gain=b?op('add',op('mul',x,c(b)),c(a)):c(a);
          return !a&&!b?c(0):op('mul',x,gain);
        };
        return {apply,a,b};
      };
      const col=axis(1),row=axis(w);
      if(!col||!row)continue;
      const read=i=>op('add',op('add',c(origin),col.apply(pow?op('and',i,c(w-1)):op('rem_s',i,c(w)))),
        row.apply(pow?op('shr_s',i,c(Math.log2(w))):op('div_s',i,c(w))));
      const lookup=evaluate({name:'slot',params:1,locals:['i32'],results:['i32'],
        body:[{o:'ret',es:[read(local(0))]}]});
      let j=0;
      while(j<n&&lookup(j)===at(j))j++;
      if(j!==n)continue;
      return {mask,slots,read,restore,depth,w,origin,col,row};
    }
    return;
  }
}

// Enumerate only occupied coordinates of a sparse lattice. A mutable
// bitset cannot outlive this loop: always restore it from the passive data.
function emitLattice(plan,term,s,locals,offset,segment){
  const {mask,slots,read,restore}=plan;
  const i=local(s.v),bits=local(locals.push('i32')-1),slot=local(locals.push('i32')-1);
  const set=(v,e)=>({o:'set',id:v.id,e});
  const stop=Symbol('done'),again=locals.length;
  const body=[
    {o:'if',c:op('eq',bits,c(0)),th:[{o:'br',lab:stop}],el:[]},
    set(slot,op('add',op('mul',i,c(32)),{o:'u',op:'i32.ctz',a:bits,t:'i32'})),
    set(bits,op('and',bits,op('sub',bits,c(1))))
  ];
  const key=term.keys[0],arg=restore(slot,locals,body);
  const value=materialize(term.root,locals,body,[[key,arg]]);
  const results=offset+mask.byteLength;
  body.push({o:'st',t:'f32',off:results,a:word(slot),e:value});
  const pre=[{o:'seed',offset,segment,size:mask.byteLength},
    {...s,hi:c(mask.length),body:[set(bits,load('i32',offset,word(i))),
      {o:'loop',brk:stop,cont:again,body}]}];
  return {pre,scratch:mask.byteLength+slots*4,results,read:j=>load('f32',results,word(read(j)))};
}

// Traverse a proven integer lattice in store order. For q(x)=a*x+b*x²
// the byte stride starts at 4*(a+b) and advances by 8*b. The identity
// holds modulo 2^32, exactly as in the checked i32 lookup. Nothing moves
// across a floating-point operation. Rebase at every row including tails.
function rowLoop(s,n,locals,grids,replace,body,advance){
  if(!grids.length)return {...s,body};
  const width=grids[0].grid.w;
  if(width<16||grids.some(p=>p.grid.w!==width))return {...s,body};
  const temp=()=>local(locals.push('i32')-1);
  const set=(v,e)=>({o:'set',id:v.id,e});
  const y=temp(),end=temp(),init=[];
  const start=op('mul',y,c(width)),next=op('add',start,c(width));
  init.push(set(end,n%width?{o:'sel',t:'i32',a:next,b:c(n),c:op('lt_u',next,c(n))}:next));
  for(const {grid:{col,row,origin},results,pos,info} of grids){
    const p=temp(),stride=col.b?temp():c(4*col.a);
    init.push(set(p,word(op('add',c(origin),row.apply(y)))));
    if(col.b)init.push(set(stride,c(4*(col.a+col.b))));
    replace[pos][1]=load('f32',results,p);
    advance.push(set(p,op('add',p,stride)));
    if(col.b)advance.push(set(stride,op('add',stride,c(8*col.b))));
    info.inductionWidth=width;
  }
  const inner={...s,lo:start,hi:end,body};
  return {...s,v:y.id,hi:c(Math.ceil(n/width)),body:[...init,inner]};
}

// A quadratic column has the exact symmetry x' = -a/b - x. A packet
// may start halfway through a row. Read only a strictly earlier partner
// in this very packet, never stale scratch or a value from another row.
// Use the otherwise idle full-sweep scratch for this term only.
function mirrorPacket({grid,term,info,results},g,threshold,locals,body,partial){
  const {w,col,slots}=grid;
  if(info.packet||!col.b||w>slots||threshold<2*w)return;
  const sum=-col.a/col.b;
  if(!Number.isInteger(sum)||Math.abs(sum-(w-1))*2>w)return;
  const axis=packetIndex(term.keys,g);
  if(!axis)return;
  const x=local(locals.push('i32')-1),r=local(locals.push('i32')-1);
  const value=local(locals.push('f32')-1,'f32');
  const set=(v,e)=>({o:'set',id:v.id,e});
  const compute=[],fresh=materialize(term.root,locals,compute,partial);
  compute.push(set(value,fresh),{o:'st',off:results,a:word(x),t:'f32',e:value});
  // Unsigned comparison also excludes negative mirror coordinates.
  const hit=op('and',op('lt_u',r,x),op('ge_s',g.index,op('sub',x,r)));
  body.push(set(x,w&(w-1)?op('rem_s',axis,c(w)):op('and',axis,c(w-1))),
    set(r,op('sub',c(sum),x)),{o:'if',c:hit,th:[set(value,load('f32',results,word(r)))],el:compute});
  partial.push([term.root,value]);
  info.packetMirror={width:w,sum};
}

// With a nonzero packet start the relative iteration number and absolute
// destination differ. An argument using both must stay on the scalar path.
function packetIndex(keys,g){
  const seen=new Set(),used=new Set();
  function visit(e){
    if(seen.has(e))return;
    seen.add(e);
    if(e===g.index||e===g.k)used.add(e);
    else for(const k of children(e))visit(e[k]);
  }
  keys.forEach(visit);
  if(used.size===1)return [...used][0];
}

export function indexMath(ir,verify,{lattice=true,packets=true}={}){
  // Table bytes are copied directly into little-endian Wasm memory.
  if(new Uint8Array(new Uint16Array([1]).buffer)[0]!==1)return;
  const arrays=new Map(Object.entries(ir.layout).filter(([name])=>name.startsWith('state:'))
    .map(([,s])=>[s.addr,s.words]));
  if(![...arrays.values()].some(n=>n>=MIN_WORDS)||verify&&!verify.indexMath)return;
  const lowered=new Map(),passive=[],report=[],records=[];
  const start=Math.ceil(ir.memBytes/16)*16;
  let peak=start,bytes=0,work=0;
  for(const f of ir.funcs){
    if(f.locals.length>=49000)continue;
    const locals=f.locals.slice();
    let total,changed=false;
    function lower(s){
      if(s.o!=='for'||!arrays.has(s.body.at(-1)?.off))return;
      const g=graph(s,total??=reads(f.body),arrays);
      if(!g)return;
      let next=start;
      const pre=[],final=[],replace=[],counts=[],packet=[],partial=[],grids=[];
      const i=g.index;
      let threshold=0;
      function add(term,prefix,read,info){
        counts.push(info);
        replace.push([term.root,read(i)]);
        // At least three scalar evaluations per representative amortize
        // the extra loop. Limit code growth to a single packet variant.
        const axis=packets&&s.hi.o!=='c'&&info.classes*16<=g.n&&packetIndex(term.keys,g);
        if(!axis){pre.push(...prefix);return;}
        threshold=Math.max(threshold,info.classes*3);
        packet.push(...prefix);
        partial.push([term.root,read(axis)]);
        info.packet=true;
      }
      for(const term of terms(g)){
        if((work+=g.n*term.keys.length)>4*MAX_WORDS||bytes+g.n*2>MAX_BYTES)break;
        let record,mapping,grid;
        try{
          record=joint(term.keys,g);
          if(!record){term.split();continue;}
          if(lattice)grid=latticeMap(term,g,record);
          if(!grid)mapping=compactMap(record);
        }catch(error){
          if(error instanceof WebAssembly.RuntimeError||error instanceof WebAssembly.CompileError)continue;
          throw error;
        }
        const {columns}=record,values=columns[0],columnBytes=values.byteLength*columns.length;
        if(grid){
          if(next+grid.mask.byteLength+grid.slots*4>Math.min(start+MAX_BYTES,0x7fffffff))continue;
          const bucket=emitLattice(grid,term,s,locals,next,passive.length);
          passive.push(new Uint8Array(grid.mask.buffer));records.push(...record.parts);
          next+=bucket.scratch;bytes+=grid.mask.byteLength;
          add(term,bucket.pre,bucket.read,{classes:values.length,operations:term.operations,lookup:'lattice',
            slots:grid.slots,restoreOps:grid.depth,tableBytes:grid.mask.byteLength,arguments:1});
          grids.push({grid,term,results:bucket.results,pos:replace.length-1,info:counts.at(-1)});
          continue;
        }
        const size=columnBytes+mapping.data.byteLength;
        if(bytes+size>MAX_BYTES||next+size>Math.min(start+MAX_BYTES,0x7fffffff))continue;
        const offset=next,map=offset+columnBytes;
        next+=Math.ceil(size/4)*4;bytes+=size;
        const data=new Uint8Array(size);
        columns.forEach((v,j)=>data.set(new Uint8Array(v.buffer),j*values.byteLength));
        data.set(new Uint8Array(mapping.data.buffer),columnBytes);
        // The public memory may have changed between calls. Always initialize
        // private scratch from an immutable passive segment and consume it
        // before another loop can reuse it. No call can interrupt this map.
        const seed={o:'seed',offset,segment:passive.length,size};
        passive.push(data);records.push(...record.parts);
        const body=[],args=term.keys.map((key,j)=>[key,load(key.t,offset+j*values.byteLength,word(i))]);
        const result=materialize(term.root,locals,body,args);
        body.push({o:'st',t:'f32',a:word(i),off:offset,e:result});
        add(term,[seed,{...s,hi:c(values.length),body}],j=>load('f32',offset,word(mapping.read(j,map))),
          {classes:values.length,operations:term.operations,lookup:mapping.kind,arguments:columns.length,tableBytes:size});
      }
      if(!counts.length)return;
      peak=Math.max(peak,next);
      // On the fast path first == 0 and hi == n, so the original checked
      // index is exactly i. Keep the source checks and store order.
      final.push(...g.checks.map(x=>({...x,i})));
      const advance=[],sweep=rowLoop(s,g.n,locals,grids,replace,final,advance);
      const result=materialize(g.value,locals,final,replace);
      final.push({...g.store,a:word(i),e:result});
      final.push(...advance);
      pre.push(sweep);
      const guard=op('and',op('eq',g.base,c(0)),op('eq',s.hi,c(g.n)));
      const plan={fn:f.name,count:g.n,groups:counts,scratchBytes:next-start};
      report.push(plan);
      changed=true;
      if(partial.length){
        plan.packetMinimum=threshold;
        const body=g.checks.map(x=>({...x,i:g.k}));
        for(const grid of grids)mirrorPacket(grid,g,threshold,locals,body,partial);
        const value=materialize(g.value,locals,body,partial);
        body.push({...g.store,a:word(g.k),e:value});
        // Unsigned base rejects negative and wrapped starts. Subtraction
        // is safe for admissible bases, even with a hostile length.
        const valid=op('and',op('lt_u',g.base,c(g.n)),op('and',
          op('ge_s',s.hi,c(threshold)),op('le_s',s.hi,op('sub',c(g.n),g.base))));
        const update={...s,body};
        // When all groups work for packets, retain the direct full path.
        // Moving its guard below every producer slowed dense gather loops.
        if(counts.every(group=>group.packet))return {o:'if',c:guard,th:[...packet,sweep],
          el:[{o:'if',c:valid,th:[...packet,update],el:[s]}]};
        // Otherwise share the common subset before the full-only maps.
        // A full sweep satisfies valid by construction (3*classes <= n).
        // All private result ranges are disjoint.
        packet.push({o:'if',c:guard,th:pre,el:[update]});
        return {o:'if',c:valid,th:packet,el:[s]};
      }
      return {o:'if',c:guard,th:pre,el:[s]};
    }
    function walk(list){
      return list.map(s=>{
        const variant=lower(s);
        if(variant)return variant;
        const sub=branches.filter(k=>s[k]);
        if(!sub.length)return s;
        const q={...s};for(const k of sub)q[k]=walk(s[k]);return q;
      });
    }
    const body=walk(f.body);
    if(changed)lowered.set(f,{...f,locals,body});
  }
  if(!report.length||verify&&!verify.indexMath(records))return;
  return {lowered,passive,report,memBytes:peak};
}
