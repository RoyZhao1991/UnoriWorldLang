// Per-import object graph. Public IDs are positive, never reused. Zero means
// "missing". Internal rows are dense, append-only and topologically ordered.
@option(1)
pub const RECORDS:i32=256
@option(1)
pub const EDGES:i32=512
@option(1)
pub const BINDINGS:i32=512
pub struct Record {id:i32=0,source:i32=0,operation:i32=0,value:f32=0.0,inputs:i32=0}
struct Edge {parent:i32=0,child:i32=0,up:i32=0,down:i32=0}
state rows:[Record;RECORDS+1]=[Record{};RECORDS+1]
state edges:[Edge;EDGES+1]=[Edge{};EDGES+1]
state parents:[i32;RECORDS+1]=[0;RECORDS+1]
state children:[i32;RECORDS+1]=[0;RECORDS+1]
state used:i32=0
state arcs:i32=0
const BUCKETS:i32=2*RECORDS+1
state indices:[i32;BUCKETS]=[0;BUCKETS]
fn bucket(id:i32)->i32 {
  var b=id%BUCKETS
  while indices[b]!=0 && rows[indices[b]].id!=id {b=(b+1)%BUCKETS}
  return b
}
fn index(id:i32)->i32 {
  if id<=0 {return 0}
  let slot=indices[bucket(id)]
  return if slot<=used {slot} else {0}
}
pub fn size()->i32{return used}
pub fn has(id:i32)->bool{return index(id)!=0}
pub fn get(id:i32)->Record{return rows[index(id)]}
pub fn parent(id:i32,n:i32)->i32 {
  if n<0 {return 0}
  var e=parents[index(id)]
  for i in 0..n {
    if e==0 {return 0}
    e=edges[e].up
  }
  return rows[edges[e].parent].id
}

// One transaction per graph. Staged outputs are invisible until commit.
// A failed input/output or an exhausted pool aborts the whole operation.
state pending:i32=0
state nIn:i32=0
state nOut:i32=0
state inputs:[i32;RECORDS]=[0;RECORDS]
state included:[bool;RECORDS+1]=[false;RECORDS+1]
pub fn cancel(){
  // Roll back linear probing insertions in reverse order.
  while nOut>0 {
    indices[bucket(rows[used+nOut].id)]=0
    nOut-=1
  }
  while nIn>0 {nIn-=1;included[inputs[nIn]]=false}
  pending=0
}
@discard
pub fn begin(operation:i32)->bool {
  if pending!=0 || operation<=0 {cancel();return false}
  pending=operation
  return true
}
@discard
pub fn include(id:i32)->bool {
  let r=index(id)
  if pending==0 || r==0 || included[r] {cancel();return false}
  inputs[nIn]=r
  included[r]=true
  nIn+=1
  return true
}
fn reserve(row:Record)->bool {
  if row.id<=0 || used+nOut>=RECORDS {return false}
  let b=bucket(row.id)
  if indices[b]!=0 {return false}
  nOut+=1
  rows[used+nOut]=row
  indices[b]=used+nOut
  return true
}
@discard
pub fn produce(id:i32,value:f32)->bool {
  if pending==0 || !reserve(Record{id:id,operation:pending,value:value}) {cancel();return false}
  return true
}
@discard
pub fn commit()->bool {
  if nIn==0 || nOut==0 || nOut>(EDGES-arcs)/nIn {cancel();return false}
  for i in 0..nOut {
    let r=used+1+i
    rows[r].inputs=nIn
    for j in 0..nIn {
      let p=inputs[nIn-j-1]
      arcs+=1
      edges[arcs]=Edge{parent:p,child:r,up:parents[r],down:children[p]}
      parents[r]=arcs
      children[p]=arcs
    }
  }
  used+=nOut
  nOut=0
  cancel()
  return true
}
@discard
pub fn origin(id:i32,source:i32,value:f32)->bool {
  if pending!=0 || source<=0 || !reserve(Record{id:id,source:source,value:value}) {cancel();return false}
  used+=1
  nOut=0
  return true
}
@discard
pub fn derive(id:i32,ancestor:i32,operation:i32,value:f32)->bool {
  return begin(operation) && include(ancestor) && produce(id,value) && commit()
}
@discard
pub fn split(ancestor:i32,operation:i32,a:i32,x:f32,b:i32,y:f32)->bool {
  return begin(operation) && include(ancestor) && produce(a,x) && produce(b,y) && commit()
}
@discard
pub fn merge(id:i32,a:i32,b:i32,operation:i32,value:f32)->bool {
  return begin(operation) && include(a) && include(b) && produce(id,value) && commit()
}

// Breadth-first, reachable rows only. A join reached by two paths appears
// once. via() keeps a shortest path back to the query seed.
state queue:[i32;RECORDS]=[0;RECORDS]
state visited:[i32;RECORDS+1]=[0;RECORDS+1]
state prev:[i32;RECORDS+1]=[0;RECORDS+1]
state stamp:i32=0
state hits:i32=0
fn walk(id:i32,forward:bool,roots:bool)->i32 {
  stamp+=1
  if stamp==0 {
    for i in 0..RECORDS+1 {visited[i]=0}
    stamp=1
  }
  hits=0
  let seed=index(id)
  if seed==0 {return 0}
  queue[0]=seed
  prev[seed]=0
  visited[seed]=stamp
  var tail=1
  var head=0
  while head<tail {
    let r=queue[head]
    head+=1
    // Compact the result into the part of the queue already consumed.
    if (!forward || r!=seed) && (!roots || parents[r]==0) {queue[hits]=r;hits+=1}
    var e=if forward {children[r]} else {parents[r]}
    while e!=0 {
      let arc=edges[e]
      let k=if forward {arc.child} else {arc.parent}
      if visited[k]!=stamp {
        prev[k]=r
        visited[k]=stamp
        queue[tail]=k
        tail+=1
      }
      e=if forward {arc.down} else {arc.up}
    }
  }
  return hits
}
@discard
pub fn trace(id:i32)->i32{return walk(id,false,false)}
@discard
pub fn origins(id:i32)->i32{return walk(id,false,true)}
@discard
pub fn descendants(id:i32)->i32{return walk(id,true,false)}
pub fn count()->i32{return hits}
pub fn result(n:i32)->i32 {
  if n<0 || n>=hits {return 0}
  return rows[queue[n]].id
}
pub fn via(id:i32)->i32 {
  let r=index(id)
  if r==0 || stamp==0 || visited[r]!=stamp {return 0}
  return rows[prev[r]].id
}

// Binding lifetime and record lifetime are independent. A recycled view
// key must advance generation. Resolution always checks the exact tuple.
pub const MODEL:i32=1
pub const PARTICLE:i32=2
pub const INSTANCE:i32=3
pub const TEXT:i32=4
pub const CHART:i32=5
pub const NODE:i32=6
pub const TABLE:i32=7
pub const TAG:i32=8
pub struct View {scene:i32=0,kind:i32=0,key:i32=0,generation:i32=0}
struct Link {view:View=View{},owner:i32=0,next:i32=0,sibling:i32=0}
state links:[Link;BINDINGS+1]=[Link{};BINDINGS+1]
state heads:[i32;BINDINGS]=[0;BINDINGS]
state bindings:[i32;RECORDS+1]=[0;RECORDS+1]
state high:i32=0
state free:i32=0
fn chain(v:View)->i32 {
  return ((v.key+v.scene*31+v.kind*131+v.generation*8191)&0x7fffffff)%BINDINGS
}
fn lookup(v:View)->i32 {
  var k=heads[chain(v)]
  while k!=0 {
    let u=links[k].view
    if u.scene==v.scene && u.kind==v.kind && u.key==v.key && u.generation==v.generation {return k}
    k=links[k].next
  }
  return 0
}
pub fn resolve(v:View)->i32{return rows[links[lookup(v)].owner].id}
@discard
pub fn bind(id:i32,v:View)->bool {
  let r=index(id)
  if r==0 || v.scene<0 || v.kind<=0 || v.generation<0 {return false}
  let owner=resolve(v)
  if owner!=0 {return owner==id}
  var k=free
  if k!=0 {free=links[k].next}
  else {
    if high>=BINDINGS {return false}
    high+=1
    k=high
  }
  let b=chain(v)
  links[k]=Link{view:v,owner:r,next:heads[b],sibling:bindings[r]}
  bindings[r]=k
  heads[b]=k
  return true
}
@discard
pub fn unbind(v:View)->bool {
  let k=lookup(v)
  if k==0 {return false}
  let b=chain(v)
  let r=links[k].owner
  if heads[b]==k {heads[b]=links[k].next}
  else {
    var i=heads[b]
    while links[i].next!=k {i=links[i].next}
    links[i].next=links[k].next
  }
  if bindings[r]==k {bindings[r]=links[k].sibling}
  else {
    var i=bindings[r]
    while links[i].sibling!=k {i=links[i].sibling}
    links[i].sibling=links[k].sibling
  }
  links[k]=Link{next:free}
  free=k
  return true
}
/// Return the nth binding in one scene, or all scenes when scene is -1.
pub fn locate(id:i32,scene:i32,n:i32)->View {
  var k=bindings[index(id)]
  var rank=0
  while k!=0 {
    let v=links[k].view
    if v.scene==scene || scene== -1 {
      if rank==n {return v}
      rank+=1
    }
    k=links[k].sibling
  }
  return View{}
}

pub struct Interaction {selected:bool=false,flags:i32=0,data:vec4=vec4(0.0)}
state states:[Interaction;RECORDS+1]=[Interaction{};RECORDS+1]
state focusId:i32=0
pub fn interaction(id:i32)->Interaction{return states[index(id)]}
pub fn focused()->i32{return focusId}
@discard
pub fn focus(id:i32)->bool {
  if id!=0 && !has(id) {return false}
  focusId=id
  return true
}
@discard
pub fn update(id:i32,item:Interaction)->bool {
  let r=index(id)
  if r==0 {return false}
  states[r]=item
  return true
}
@discard
pub fn select(id:i32,active:bool)->bool {
  let r=index(id)
  if r==0 {return false}
  states[r].selected=active
  return true
}
/// Create a child with a value copy of the parent's measurements and
/// interaction. Focus and representation bindings stay with the parent.
@discard
pub fn inherit(id:i32,ancestor:i32,operation:i32)->bool {
  if !derive(id,ancestor,operation,get(ancestor).value) {return false}
  return update(id,interaction(ancestor))
}
