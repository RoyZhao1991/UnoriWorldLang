// Only the device owner owns this pool. No module-level registry.
// Read-only grid matches check the descriptor and all decoded bytes.
function integer(n){if(!Number.isSafeInteger(n)||n<1)throw RangeError('positive safe integer required');return n;}
function sourceBytes(x){
  if(x instanceof ArrayBuffer)return new Uint8Array(x);
  if(!ArrayBuffer.isView(x)||!(x.buffer instanceof ArrayBuffer))throw TypeError('expected stable bytes');
  return new Uint8Array(x.buffer,x.byteOffset,x.byteLength);
}
function equal(a,b){
  if(a.length!==b.length)return false;
  for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false;
  return true;
}
// Query asynchronous WebGPU errors without holding a device scope across
// another scene's work. The observer always resolves to an error or null.
export function checkedAllocation(dev,run){
  const validations=[];let scopes=0,failure=null,value;
  try{
    for(const kind of ['out-of-memory','internal','validation']){
      dev.pushErrorScope(kind);scopes++;
    }
    value=run();
  }catch(err){failure=err??Error('allocation failed');}
  finally{
    while(scopes-->0)try{validations.push(dev.popErrorScope());}
    catch(err){failure??=err??Error('scope failed');}
  }
  const done=Promise.allSettled(validations).then(results=>{
    for(const result of results){
      if(result.status==='rejected')failure??=result.reason??Error('scope failed');
      else if(result.value)failure??=result.value;
    }
    return failure;
  });
  return {value,failure,done};
}
export function scenePool(dev,limit,hostLimit=limit){
  integer(limit); integer(hostLimit);
  const all=new Set(), buckets=new Map(), idle=new Set(), handles=new WeakMap();
  const holders=new Set(), fences=new Set(), pending=new Set(), drains=new Set();
  let bytes=0,host=0,closed=null;
  const stats={created:0,hits:0,evicted:0,refused:0,peak:0,peakHost:0,waits:0};
  function live(){if(closed)throw Error(closed);}
  function invalidate(reason,lost=false){
    if(closed==='lost')return;
    // Failed queue notification is not proof of a completed submission.
    // Keep accounting, block all old leases and wait for actual device loss.
    closed=reason;
    for(const fail of pending)fail(Error(reason));pending.clear();
    if(!lost)return;
    for(const e of all){e.data=null;e.view=null;e.texture=null;}
    all.clear();buckets.clear();idle.clear();holders.clear();fences.clear();bytes=host=0;
    // A snapshot already awaiting old fences must also be retired. A
    // failed notification alone cannot authorize release or end a wait.
    for(const finish of drains)finish([]);
    drains.clear();
  }

  function unlink(e){
    const b=buckets.get(e.key);
    if(b&&b.delete(e)&&!b.size)buckets.delete(e.key);
  }
  function drop(e){
    if(!all.has(e)||e.refs)throw Error('invalid drop');
    unlink(e);idle.delete(e);all.delete(e);
    bytes-=e.n;host-=e.data?.length??0;
    if(e.account)e.account.charged-=e.n;
    e.texture?.destroy();e.texture=null;e.view=null;e.data=null;
  }
  function reserve(n,cpu){
    integer(n);
    const fits=()=>n<=limit-bytes&&cpu<=hostLimit-host;
    if(!fits()){
      let spare=0;
      for(const e of idle)spare+=e.n;
      // Only immutable grid entries stay idle. Each has one CPU copy.
      if(n>limit-(bytes-spare)||cpu>hostLimit-(host-spare)){
        stats.refused++;
        const available=limit-bytes+spare,hostAvailable=hostLimit-host+spare;
        throw Object.assign(RangeError('budget unavailable'),{code:'BUDGET',
          details:{limit,charged:bytes,reclaimable:spare,available,required:n,
            shortfall:Math.max(0,n-available),hostLimit,hostCharged:host,hostAvailable,
            hostRequired:cpu,hostShortfall:Math.max(0,cpu-hostAvailable)}});
      }
      while(!fits()){drop(idle.values().next().value);stats.evicted++;}
    }
    bytes+=n;host+=cpu;stats.peak=Math.max(stats.peak,bytes);stats.peakHost=Math.max(stats.peakHost,host);
  }
  function hold(e){
    live();
    if(!all.has(e))throw Error('stale resource');
    e.refs++;e.serial++;idle.delete(e);
    if(e.state!=='creating')e.state='active';
  }
  function releaseMany(records){
    if(closed)return;
    const drained=[];
    for(const e of records){
      if(--e.refs<0)throw Error('underflow');
      if(!e.refs&&e.state!=='creating'){
        e.state='retiring';drained.push([e,e.serial]);
      }
    }
    if(!drained.length)return;
    stats.waits++;
    let wait;
    try{wait=dev.queue.onSubmittedWorkDone();}
    catch{invalidate('queue failed');return;}
    const job=wait.then(()=>{
      if(closed)return;
      for(const [e,serial] of drained){
        if(!all.has(e)||e.serial!==serial||e.refs)continue;
        if(!e.key||e.attachment||/*scenemaps:start*/e.image||/*scenemaps:end*/e.failed||!e.committed)drop(e);
        else{e.state='idle';idle.add(e);}
      }
    },()=>invalidate('queue failed')).finally(()=>fences.delete(job));
    fences.add(job);
  }
  function entry(n,key,data){
    reserve(n,data?.length??0);
    const e={n,key,refs:0,serial:0,state:'creating'};
    all.add(e);
    if(key){
      try{e.data=data.slice();}catch(err){all.delete(e);bytes-=n;host-=n;throw err;}
      if(!buckets.has(key))buckets.set(key,new Set());
      buckets.get(key).add(e);
    }
    return e;
  }
  async function upload(e,desc,row){
    const allocation=checkedAllocation(dev,()=>{
      e.texture=dev.createTexture(desc);
      dev.queue.writeTexture({texture:e.texture},e.data,row,desc.size);
      e.view=e.texture.createView();
    });
    const failure=await allocation.done;
    live();
    if(failure){e.failed=true;unlink(e);throw failure;}
    stats.created++;
  }
  function ensure(shape,source,check,claim){
    live();
    const vol=shape!=null;
    if(vol&&(!Array.isArray(shape)||shape.length!==3))throw TypeError('three dimensions required');
    const size=vol?Array.from(shape,integer):[32,32];
    const max=vol?dev.limits.maxTextureDimension3D:dev.limits.maxTextureDimension2D;
    if(size.some(x=>x>max))throw RangeError('device dimension limit');
    const n=integer(size.reduce((a,b)=>a*b,vol?4:2));
    const data=sourceBytes(source);
    if(data.byteLength!==n)throw RangeError('incorrect section size');
    const key=(vol?'rgba8unorm:3d:':'rg8unorm:2d:')+size.join('x');
    for(const e of buckets.get(key)??[]){
      if(!equal(e.data,data))continue;
      claim(e);stats.hits++;hold(e);return e;
    }
    const usage=GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST;
    const desc=vol?{dimension:'3d',size,format:'rgba8unorm',usage}:{size,format:'rg8unorm',usage};
    const row=vol?{bytesPerRow:size[0]*4,rowsPerImage:size[1]}:{bytesPerRow:64};
    // A world that cannot afford this resource must not evict another
    // world's idle grid, allocate a texture, or issue a doomed upload.
    check(n);
    const e=entry(n,key,data);claim(e);hold(e);
    const gate=Promise.withResolvers();
    pending.add(gate.reject);
    upload(e,desc,row).then(gate.resolve,gate.reject);
    e.ready=gate.promise.finally(()=>{pending.delete(gate.reject);e.state='active';});
    return e;
  }
  function scene(worldLimit=null){
    live();if(worldLimit!==null)integer(worldLimit);
    const account={charged:0},sharedInWorld=new Map();
    let published=false;
    function checkWorld(n){
      if(worldLimit===null||worldLimit-account.charged>=n)return;
      stats.refused++;
      throw Object.assign(RangeError('World budget unavailable'),{code:'WORLD_BUDGET',
        details:{worldLimit,worldCharged:account.charged,shortfall:n-(worldLimit-account.charged)}});
    }
    const leases=new Set();holders.add(leases);
    function current(){
      live();if(!holders.has(leases))throw Error('closed scene');
    }
    function lookup(h){current();if(!leases.has(h))throw Error('invalid lease');return handles.get(h);}
    function claim(e){
      const n=sharedInWorld.get(e)??0;
      if(!n){checkWorld(e.n);account.charged+=e.n;}
      sharedInWorld.set(e,n+1);
    }
    function unclaim(e){
      const n=sharedInWorld.get(e)-1;
      if(!n){sharedInWorld.delete(e);account.charged-=e.n;}
      else sharedInWorld.set(e,n);
    }
    function publish(e){
      const h=Object.freeze({
        get view(){return lookup(h).view;},
        get attachment(){const e=lookup(h);return e.attachment?e.texture:undefined;},
        /*scenemaps:start*/get image(){const e=lookup(h);return e.image?e.texture:undefined;},/*scenemaps:end*/
        release(){
          if(!leases.delete(h))return;
          if(e.key)unclaim(e);
          releaseMany([e]);
        }
      });
      handles.set(h,e);leases.add(h);return h;
    }
    // Move an already charged private texture into the live-owner table.
    // The last release still waits for commands submitted by all users.
    function promote(h,key,texture){
      if(closed||!leases.has(h))return;
      const e=lookup(h);
      if(e.key||e.refs!==1||e.deferred)throw Error('expected private texture');
      e.key=key;e.texture=texture;e.committed=published;
      e.account=null;sharedInWorld.set(e,1);
      if(!buckets.has(e.key))buckets.set(e.key,new Set());
      buckets.get(e.key).add(e);
      return e;
    }
    function scratch(key,n){
      current();
      for(const e of buckets.get('attachment:'+key)??[])
        if(e.attachment&&e.committed&&e.state==='active'&&e.n===n&&!sharedInWorld.has(e))return e;
    }
    /*scenemaps:start*/function image(key,n){
      current();
      for(const e of buckets.get('image:'+key)??[])
        if(e.image&&e.committed&&e.state==='active'&&e.n===n)return e;
    }/*scenemaps:end*/
    async function shared(shape,x){
      // DFG, lighting and transfer requests can all start before any
      // validation resolves. Charge each distinct entry before awaiting.
      current(); const e=ensure(shape,x,checkWorld,claim);
      try{await e.ready;current();return publish(e);}
      catch(err){
        if(holders.has(leases))unclaim(e);
        releaseMany([e]);throw err;
      }
    }
    return Object.freeze({
      dfg:x=>shared(null,x),
      volume:(shape,x)=>shape==null?Promise.reject(TypeError('missing volume dimensions')):shared(shape,x),
      hasAttachment:(key,n)=>!!scratch(key,n),
      publishAttachment(h,key,texture){
        const e=promote(h,'attachment:'+key,texture);
        if(!e)return false;
        e.attachment=true;
        return true;
      },
      attachment(key,n){
        const e=scratch(key,n);
        if(e){claim(e);hold(e);return publish(e);}
      },
      /*scenemaps:start*/
      // A published image is immutable, including every mip. Only live
      // owners share it. Its last release schedules retirement, never a
      // speculative idle allocation or a second host-side pixel copy.
      publishImage(h,key,texture){
        const e=promote(h,'image:'+key,texture);
        if(!e)return false;
        e.image=true;
        return true;
      },
      hasImage:(key,n)=>!!image(key,n),
      image(key,n){
        const e=image(key,n);
        if(e){claim(e);hold(e);return publish(e);}
      },
      /*scenemaps:end*/
      // Reservation only. The real private resource stays with its renderer.
      reserveLocal(n,deferred=false){
        current();checkWorld(n);const e=entry(n,null,null);e.account=account;account.charged+=n;e.state='active';e.deferred=deferred;hold(e);return publish(e);
      },
      // Deferred texture tickets have no GPU handle or submitted work.
      useTicket(h,discard=false){
        const e=lookup(h);
        if(e.key||e.refs!==1||!e.deferred)throw Error('not an unissued ticket');
        if(discard){leases.delete(h);e.refs=0;drop(e);}
        else e.deferred=false;
      },
      capacity(){
        current();const {idle,retiring,promised}=report();
        return {limit,charged:bytes,reclaimable:idle,retiring,promised,worldLimit,worldCharged:account.charged};
      },
      refuse(){current();stats.refused++;},
      // A renderer owns its views until release. The frame encoder and submit
      // execute synchronously. No encoded command escapes the private renderer.
      commit(){
        current();
        published=true;
        for(const h of leases)handles.get(h).committed=true;
      },
      retire(list){
        current();
        const records=[];
        for(const h of list){
          const e=lookup(h);leases.delete(h);
          if(e.attachment){
            // Charge the last owner through the queue fence, just as
            // when resizing a private attachment.
            if(e.refs===1){sharedInWorld.delete(e);e.account=account;}
            else unclaim(e);
          }
          records.push(e);
        }
        releaseMany(records);
      },
      close(){
        if(!holders.delete(leases))return;
        const records=[];
        for(const h of leases){
          const e=handles.get(h);
          if(e.deferred&&!closed){e.refs=0;drop(e);}
          else records.push(e);
        }
        leases.clear();sharedInWorld.clear();releaseMany(records);
      }
    });
  }
  function report(){
    const state={creating:0,active:0,idle:0,retiring:0};let refs=0,local=0,promised=0;
    for(const e of all){state[e.state]+=e.n;refs+=e.refs;if(!e.key)local+=e.n;if(e.deferred)promised+=e.n;}
    return {...stats,closed,entries:all.size,scenes:holders.size,refs,local,bytes,promised,host,...state};
  }
  function settled(){
    if(!fences.size)return Promise.resolve([]);
    const {promise,resolve,reject}=Promise.withResolvers();
    drains.add(resolve);
    Promise.all([...fences]).then(resolve,reject);
    return promise.finally(()=>drains.delete(resolve));
  }
  const pool=Object.freeze({limit,hostLimit,scene,report,
    invalidate:(reason='lost')=>invalidate(reason,true),
    trim(){live();for(const e of idle){drop(e);stats.evicted++;}},
    settled});
  return pool;
}
