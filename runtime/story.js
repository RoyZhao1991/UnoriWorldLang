// One controller per Wasm instance. Commands apply between fixed steps, never during drawing.
// All mutable simulation memory and queued key/pointer messages stay inside the host.
export function createStory(spec,{io,ledger,bridge,validate,buildIdentity}){
  if(buildIdentity!==undefined&&(typeof buildIdentity!=='string'||!buildIdentity))
    throw TypeError('Invalid story build identity');
  const {controls,chapters,objects}=spec;
  const clone=structuredClone, entries=Object.entries;
  const marks=new Map(), branches=new Map(),claims=new Map(),grants=new Set();
  const ids=new Map(),audit=[],events=[],bindings=[],trackControls=new Set();
  const reserved=new Set();
  const subscriptions=new Set();
  let extension;
  const own=(obj,k)=>Object.hasOwn(obj,k);
  const valid=id=>typeof id==='string'&&/^[a-zA-Z_][\w-]{0,63}$/.test(id)&&!(id in Object.prototype);
  const fail=(code,message)=>{throw Object.assign(Error(message),{code});};
  const requireId=id=>{if(!valid(id))fail('ID','Expected identifier');return id;};
  const append=(a,x,n=512)=>{if(a.length>=n)a.shift();a.push(x);};
  const index=id=>{const i=chapters.findIndex(c=>c.id===id);if(i<0)fail('CHAPTER','Unknown chapter '+id);return i;};
  const names=chapters.map(c=>c.id),start=[0];
  for(const c of chapters)start.push(start.at(-1)+c.duration);
  let generation=1,revision=0,serial=0,step=0,elapsed=0,sim=0,chapter=0,paused=!spec.autoplay,speed=1;
  let values={},filter={},focus=null,selected=null,branch='main',baseline,overrides={},lastStep=0;
  let aspect=16/9,blocked=false,alive=true,observer=null,issue=null;
  const playing=()=>!paused&&!blocked;
  const clock=()=>({index:chapter,elapsed,time:start[chapter]+elapsed,simulation:sim,progress:elapsed/chapters[chapter].duration,paused:!playing(),aspect});
  const props=()=>({...io.inputs(),...clone(values),...ledger?.params});
  function validateView(data,where){
    data.totals(where);
    if(baseline)baseline.compare(data,where);
    for(const dimension of dimensions)data.groups(dimension,where);
  }
  const dimensions=new Set();
  function collect(nodes){
    for(const n of nodes??[]){
      if(n.kind==='chart'){
        if(n.group)dimensions.add(n.group);
        for(const k of n.drill??[])dimensions.add(k);
      }
      if(n.nodes)collect(n.nodes);
    }
  }
  for(const c of chapters)collect(c.nodes);
  function sync(){
    if(!bindings.length)return;
    const t=clock(),batch={};
    for(const [key,bind] of bindings)batch[key]=t[bind];
    io.prepare(batch,'auto')();
  }
  for(const [key,f] of entries(controls)){
    if(f.bind)bindings.push([key,f.bind]);
    else if(f.domain==='local')values[key]=f.value;
    else if(f.domain==='input'&&f.value!==undefined)io.api.write({[key]:f.value});
  }
  for(const t of spec.tracks??[]){
    const track=io.api.track(t.control,{limit:Math.max(t.keys.length,256),clock:t.clock??'story',mode:t.mode});
    track.append(t.keys);trackControls.add(t.control);
  }
  const owner=name=>claims.get(name)??(trackControls.has(name)||controls[name]?.bind?'auto':null);
  const owners=()=>Object.fromEntries(Object.keys(controls).map(k=>[k,owner(k)]));
  function check(k,source,claim=false){
    requireId(k);
    const f=controls[k];
    if(!f||f.bind||f.readonly)fail('READ_ONLY',k+' is not writable');
    const current=owner(k);
    if(current&&current!==source&&!(claim&&(source==='user'||current==='auto')))fail('CONFLICT',current+' controls '+k);
    if(source==='ai'&&!grants.has(k)&&!grants.has('*'))fail('DENIED','AI needs a grant for '+k);
    return f;
  }
  function apply(batch,source,units,data,version){
    if(!batch||typeof batch!=='object'||Array.isArray(batch))fail('TYPE','Expected changes');
    const params={},cells={},locals={};
    for(const [k,v] of entries(batch)){
      const f=check(k,source);
      if(f.unit&&source!=='auto'&&units?.[k]!==f.unit)fail('UNIT',k+' expects '+f.unit);
      validate(k,f,v);
      (f.domain==='ledger'?params:f.domain==='input'?cells:locals)[k]=v;
    }
    const write=io.prepare(cells,source);
    if(data||Object.keys(params).length){
      if(!ledger)fail('NO_DATA','No declared dataset');
      if(data){
        if(source==='ai'&&!grants.has('data')&&!grants.has('*'))fail('DENIED','Dataset needs a grant');
        if('params' in data)fail('FIELD','Use changes for parameters');
      }
      const updates={...data,params};
      const filtered=Object.keys(filter).length>0;
      const review=(dimensions.size||baseline||filtered)?trial=>{
        validateView(trial,filter);
        // Returning to the unfiltered chapter must stay possible after a feed edit.
        if(filtered&&(dimensions.size||baseline))validateView(trial,{});
      }:undefined;
      if(version)ledger.push(version,updates,review);else ledger.update(updates,review);
    }
    write();Object.assign(values,clone(locals));
  }
  function log(type,id){append(events,{type,id,chapter:names[chapter],time:start[chapter]+elapsed});}
  function nextChapter(c){
    const next=c.when&&props()[c.when.control]===c.when.equals?c.when.then:c.next;
    return next?index(next):(chapter+1)%names.length;
  }
  function enter(i,at=0,automatic=false){
    const c=chapters[i];
    if(!c||!Number.isFinite(at)||at<0||at>c.duration)fail('RANGE','Invalid chapter time');
    const batch=Object.fromEntries(entries(c.set??{}).filter(([k])=>!claims.has(k)));
    apply(batch,'auto');
    chapter=i;elapsed=at;blocked=false;selected=null;focus=c.focus??null;issue=null;
    if(!automatic)io.seekStory(start[i]+at);
    if(c.clearFilter)filter={};
    log('enter',c.id);sync();
  }
  function advance(dt){
    if(!alive)return;
    const before=playing()?dt*speed:0;
    let remaining=before;
    ++step;sim+=dt;
    while(remaining>0){
      const c=chapters[chapter],old=elapsed;
      const delta=Math.min(remaining,c.duration-elapsed);
      remaining-=delta;elapsed+=delta;
      let target;
      try{
        for(const cue of c.cues??[])if(cue.at>old&&cue.at<=elapsed){
          target=cue.id;
          if(cue.set)apply(Object.fromEntries(entries(cue.set).filter(([k])=>!claims.has(k))),'auto');
          log('cue',cue.id);revision++;
        }
        if(elapsed<c.duration-1e-9)break;
        elapsed=c.duration;revision++;
        if(c.wait){blocked=true;break;}
        const jump=c.when&&props()[c.when.control]===c.when.equals?c.when.then:c.next;
        if(!jump&&!spec.loop&&chapter===names.length-1){paused=true;break;}
        const next=jump?index(jump):(chapter+1)%names.length;
        target=names[next];enter(next,0,true);
      }catch(e){
        // A live dataset can invalidate a once-valid automation. Do not
        // terminate the canvas or re-apply an already consumed cue.
        paused=true;revision++;
        issue={target,step,code:e.code??'AUTO',reason:e.message};
        log('rejected',target);break;
      }
    }
    io.advance(dt,before-remaining);
    if(before>0&&elapsed<before)io.seekStory(start[chapter]+elapsed);
    sync();
  }
  function capture(){
    const saved={version:1,/*portlayout:start*/layout:io.layout,/*portlayout:end*/branch,chapter,elapsed,sim,speed,paused,blocked,step,baseline,
      view:clone({values,focus,selected,filter,overrides,events,issue}),data:ledger?.snapshot(),inputs:io.save(),machine:bridge?.save()};
    if(buildIdentity!==undefined){
      saved.buildIdentity=buildIdentity;
      if(bridge)saved.machine={...saved.machine,buildIdentity,snapshotFormat:bridge.snapshotFormat};
    }
    return saved;
  }
  // The world preflights embedded bookmarks before restoring any GPU state.
  function validateSnapshot(s){
    if(!s||s.version!==1||s.buildIdentity!==buildIdentity||
       (buildIdentity!==undefined&&!!bridge!==!!s.machine)||
       ((bridge||s.machine)&&s.machine?.buildIdentity!==buildIdentity)||
       s.machine?.snapshotFormat!==bridge?.snapshotFormat
       /*portlayout:start*/||s.layout!==io.layout/*portlayout:end*/)fail('VERSION','Incompatible snapshot');/*touch:start*/
    bridge?.validateTouches?.(s.machine);/*touch:end*/
  }
  function load(s,target=s?.branch){
    validateSnapshot(s);
    const v=clone(s.view);
    if(ledger){
      if(target===ledger.branch)ledger.restore(s.data);
      else ledger=ledger.fork(target,s.data);
    }
    bridge?.restore(s.machine);
    io.restore(s.inputs);claims.clear();grants.clear();
    ({chapter,elapsed,sim,speed,paused,blocked,step}=s);
    ({values,focus,selected,filter,overrides,issue}=v);
    events.splice(0,events.length,...v.events);
    extension?.reset();baseline=s.baseline;branch=target;generation++;sync();
  }
  function mark(k){
    requireId(k);
    if(marks.size>=32&&!marks.has(k))fail('LIMIT','Remove an old bookmark');
    marks.set(k,capture());
  }
  function get(map,name){if(!map.has(name))fail('MISSING','Unknown point '+name);return map.get(name);}
  function swap(target){
    if(target===branch)return;
    const state=get(branches,target);branches.set(branch,capture());branches.delete(target);
    load(state);
  }
  const state=()=>({version:spec.version??1,protocol:1,revision,generation,branch,step,chapter:names[chapter],...clock(),speed,blocked,
    selected,focus,filter:{...filter},values:props(),outputs:io.api.read(),owners:owners(),overrides:clone(overrides),issue:clone(issue),
    marks:[...marks.keys()],branches:[branch,...branches.keys()],grants:[...grants],
    tracks:Object.fromEntries([...trackControls].map(k=>[k,io.api.status(k).track])),
    source:ledger?.source,dataVersion:ledger?.version,totals:ledger?.totals(filter),
    compare:ledger&&baseline?baseline.compare(ledger,filter):undefined});
  function inspect(){
    return clone({...state(),capabilities:{controls,objects,outputs:io.api.schema,chapters:names,schema:ledger?.schema,actions,
      requires:{ai:'user grant',mutate:'matching revision, branch, generation, id, source and expires, units for measured controls',track:'claim before set',restore:'existing bookmark'}}});
  }
  function setFocus(k){
    if(k!==null&&(!valid(k)||!objects[k]))fail('OBJECT','Unknown object '+k);
    focus=k;
  }
  function reconcileSelection(){
    if(selected==null||!ledger||own(objects,selected))return;
    const text=Object.keys(spec.ledger.columns).filter(k=>spec.ledger.columns[k].type==='text');
    if(!ledger.rows({where:filter}).some(row=>text.some(k=>row[k]===selected)))selected=null;
  }
  const actions=['pause','resume','next','back','jump','speed','claim','release','grant','revoke','set','update','disconnect','select','focus','filter','save','restore','forget','fork','switch','drop','reset','cancel','object'];
  const cancelled=new Set();
  if(spec.extension)actions.push('extend','rollback');
  function execute(m){
    const {action,source,key,value,changes,units}=m;
    if(!actions.includes(action))fail('ACTION','Unsupported action '+action);
    if(source==='ai'&&!['claim','release','set','update'].includes(action)&&!grants.has('*')&&!grants.has(action))fail('DENIED','AI needs permission for '+action);
    switch(action){
      case 'pause':paused=true;break;
      case 'resume':
        if(blocked||elapsed>=chapters[chapter].duration)enter(nextChapter(chapters[chapter]));
        paused=false;issue=null;break;
      case 'next':enter(nextChapter(chapters[chapter]));break;
      case 'back':enter((chapter+names.length-1)%names.length);break;
      case 'jump':enter(index(key),m.at??0);break;
      case 'speed':if(!Number.isFinite(value)||value<0.05||value>8)fail('RANGE','speed 0.05–8');speed=value;break;
      case 'grant':case 'revoke':{
        if(source!=='user'||!(key==='*'||key==='data'||actions.includes(key)||valid(key)&&own(controls,key)))fail('DENIED','Only user grants declared actions');
        if(action==='grant')grants.add(key);
        else{
          if(key==='*')grants.clear();else grants.delete(key);
          for(const [k,a] of claims)if(a==='ai'&&(key==='*'||key===k)){
            if(controls[k].domain==='input')io.api.release(k,a);
            claims.delete(k);
          }
        }
        break;
      }
      case 'claim':
        if(check(key,source,true).domain==='input')io.api.claim(key,source);
        claims.set(key,source);break;
      case 'release':
        if(claims.get(key)!==source)fail('CONFLICT','No matching claim on '+key);
        if(controls[key].domain==='input')io.api.release(key,source);
        claims.delete(key);break;
      case 'set':case 'update':
        if(!changes&&!m.data)fail('TYPE','Expected change list');
        apply(changes??{},source,units,m.data,m.sourceVersion);
        if(m.data)reconcileSelection();
        break;
      case 'disconnect':if(!ledger)fail('NO_DATA','No feed');ledger.disconnect();break;
      case 'focus':setFocus(key);break;
      case 'select':
        if(key!==null&&(typeof key!=='string'||key.length>256))fail('OBJECT','Invalid selection');
        if(changes)apply(changes,source,units);
        selected=key;break;
      case 'object':{
        if(!valid(key)||!objects[key])fail('OBJECT','Unknown object '+key);
        if(!changes||typeof changes!=='object')fail('TYPE','Object changes missing');
        const fields={visible:'bool',opacity:'f32',position:'vec2',angle:'f32',scale:'f32',text:'text',type:'text'};
        for(const [k,v] of entries(changes)){
          if(!own(fields,k)||!objects[key].writable?.includes(k))fail('FIELD','Unsupported property '+key+'.'+k+'; check writable and controls');
          if(k==='type'&&!objects[key].chartTypes?.includes(v))fail('FIELD','Unsupported chart mapping for '+key+'; choose '+objects[key].chartTypes?.join(', '));
          validate(k,{type:fields[k],...k==='opacity'?{min:0,max:1}:k==='scale'?{min:0.001,max:100}:{}},v);
        }
        overrides[key]={...overrides[key],...clone(changes)};break;
      }
      case 'filter':
        if(!ledger)fail('NO_DATA','No dataset');
        validateView(ledger,value);filter={...value};
        reconcileSelection();
        break;
      case 'save':if(key==='start')fail('RESERVED','start is the immutable initial state');mark(key);break;
      case 'restore':case 'reset':{
        const s=get(marks,action==='reset'?'start':key);load(s);branches.clear();break;
      }
      case 'forget':if(key==='start'||!marks.delete(key))fail('MISSING','Unknown or reserved point');break;
      case 'fork':{
        requireId(key);
        if(key===branch||branches.has(key)||branches.size>=8)fail('BRANCH','Choose a new branch, limit 8');
        const s=m.from?get(marks,m.from):capture();
        branches.set(branch,capture());
        const comparison=ledger?.fork('__reference_'+(++serial),s.data);
        load(s,key);baseline=comparison;break;
      }
      case 'switch':swap(key);break;
      case 'drop':if(!branches.delete(key))fail('MISSING','Unknown or active branch');if(!branches.size)baseline=null;break;
      case 'cancel':
        if(reserved.has(key)){extension?.cancel(key);break;}
        if(typeof key!=='string'||!key||ids.has(key))fail('CANCEL','Unknown or already applied');
        if(cancelled.size>=1024)fail('LIMIT','Cancellation limit');
        cancelled.add(key);break;
      case 'extend':fail('PROTOCOL','Use the asynchronous extend method');break;
      case 'rollback':
        extension?.rollback();revokeTemporary();break;
    }
    sync();revision++;
  }
  function command(m){
    const started=performance.now();
    let result,duplicate=false;
    try{
      if(!alive)fail('CLOSED','Retired instance');
      if(!m||typeof m.id!=='string'||!m.id||m.id.length>128||!['user','ai'].includes(m.source))fail('REQUEST','Missing id or source');
      if(m.generation!==generation||m.branch!==branch)fail('STALE','Branch or generation changed');
      if(ids.has(m.id)||reserved.has(m.id)){duplicate=true;fail('DUPLICATE','Already received');}
      if(cancelled.has(m.id))fail('CANCELLED','Cancelled');
      if(!Number.isFinite(m.expires)||Date.now()>m.expires)fail('EXPIRED','Missing or expired deadline');
      if(m.revision!==revision)fail('STALE','State revision changed');
      execute(m);
      result={status:'applied',values:props(),totals:ledger?.totals(filter),point:m.action==='save'?m.key:undefined};
    }catch(e){result={status:e.code==='CANCELLED'?'cancelled':'rejected',code:e.code??'INVALID',reason:e.message};}
    Object.assign(result,{id:m?.id,branch,generation,revision,step,elapsedMs:performance.now()-started});
    if(!duplicate&&typeof m?.id==='string'&&!ids.has(m.id)){
      if(ids.size>=2048)ids.delete(ids.keys().next().value);ids.set(m.id,clone(result));
    }
    append(audit,{request:clone(m),result:clone(result)});
    if(result.status==='applied'){observer?.();notify('command',m.id);}
    return result;
  }
  function send(action,args={}){
    const units=Object.fromEntries(Object.keys(args.changes??{}).map(k=>[k,controls[k]?.unit]));
    return command({source:'user',id:'ui-'+(++serial),branch,generation,revision,action,expires:Date.now()+60000,units,...args});
  }
  function subscribe(paths,callback){
    if(!alive||!Array.isArray(paths)||!paths.length||paths.length>64||typeof callback!=='function')fail('SUBSCRIBE','Supply 1–64 public state paths and a callback');
    const access=paths.map(path=>{
      if(typeof path!=='string')fail('SUBSCRIBE','Invalid path');
      const parts=path.split('.');
      return s=>parts.reduce((v,k)=>v!=null&&own(v,k)?v[k]:undefined,s);
    });
    const sample=s=>Object.fromEntries(access.map((get,i)=>[paths[i],get(s)]));
    const item={sample,callback,last:sample(state())};
    if(Object.values(item.last).includes(undefined))fail('SUBSCRIBE','Unknown or unavailable state path');
    subscriptions.add(item);
    return ()=>subscriptions.delete(item);
  }
  function notify(origin='frame',id){
    if(!subscriptions.size)return;
    const s=state();
    for(const item of subscriptions){
      const current=item.sample(s),previous=item.last;
      if(JSON.stringify(previous)===JSON.stringify(current))continue;
      item.last=current;
      const change=clone({origin,id,previous,current,branch,generation,revision,step});
      queueMicrotask(()=>{
        if(alive&&generation===change.generation&&subscriptions.has(item)){
          try{item.callback(change);}catch(e){console.warn('State subscriber failed',e.message);}
        }
      });
    }
  }
  const api=Object.freeze({describe:inspect,state,command,subscribe,read:io.api.read,schema:io.api.schema,
    result:id=>clone(ids.get(id)),history:()=>clone(audit),events:()=>clone(events),
    query({op='totals',key,where=filter,sort,desc}={}){
      if(!ledger)fail('NO_DATA','No ledger');
      if(op==='totals')return ledger.totals(where);
      if(op==='rows')return ledger.rows({where,sort,desc});
      if(op==='groups')return ledger.groups(key,where);
      if(op==='trace')return ledger.trace(key,where);
      fail('QUERY','Unknown query');
    }});
  function revokeTemporary(){
    generation++;grants.clear();
    for(const [k,a] of claims)if(a==='ai'){
      if(controls[k].domain==='input')io.api.release(k,a);
      claims.delete(k);
    }
  }
  enter(0);mark('start');
  return {api,send,spec,clock,advance,capture,load,buildIdentity,validateSnapshot,/*inkmotion:start*/get generation(){return generation;},/*inkmotion:end*/get ledger(){return ledger;},get revision(){return revision;},
    get chapter(){return chapters[chapter];},get rate(){return speed;},
    readInputs(keys){const v=io.inputs();return keys.map(k=>v[k]);},
    accepts:t=>alive&&t.generation===generation&&t.revision===revision&&t.branch===branch,
    attach(slot){extension=slot;},
    reserve(id){
      if(ids.has(id)||reserved.has(id)||cancelled.has(id))return false;
      if(reserved.size>=1024)reserved.delete(reserved.keys().next().value);
      reserved.add(id);return true;
    },
    permitted:(actor,op)=>actor==='user'||actor==='ai'&&(grants.has('*')||grants.has(op)),
    invalidate(){revokeTemporary();revision++;},
    setAspect(n){aspect=n;sync();},
    frameDelta(){const dt=sim-lastStep;lastStep=sim;return Math.max(0,Math.min(dt,0.25));},
    notify,observe(f){observer=f;},destroy(){alive=false;observer=null;subscriptions.clear();marks.clear();branches.clear();}};
}
