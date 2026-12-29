// Host and render code never exchange raw addresses. No wall clock or second loop.
export function ports(prog) {
  const fields=new Map(), tracks=new Map(), owners=new Map();
  for(const {key,name,mode} of prog.meta.ports??[]){
    const {addr,type,words}=prog.meta.state[key];
    const buffer=type==='bool'||type==='i32'?prog.i32:prog.f32;
    const cell=buffer.subarray(addr>>2,(addr>>2)+words);
    fields.set(name,{name,type,mode,cell,initial:cell.slice()});
  }
  function get(name,mode){
    const f=fields.get(name);
    if(f?.mode!==mode)throw TypeError('Unknown '+mode+' '+name);
    return f;
  }
  function encode(f,v){
    const values=f.cell.length===1?[v]:v;
    if((!Array.isArray(values)&&!ArrayBuffer.isView(values))||values.length!==f.cell.length)
      throw TypeError(f.name+' expects '+f.type);
    for(const x of values){
      if(f.type==='bool'?typeof x!=='boolean':f.type==='i32'?x!==(x|0):!Number.isFinite(x)||!Number.isFinite(Math.fround(x)))
        throw TypeError(f.name+' expects '+f.type);
    }
    return f.cell.constructor.from(values);
  }
  function time(t){
    if(!Number.isFinite(t)||t<0)throw RangeError('Expected a timestamp in seconds');
    return t;
  }
  function checkOwner(name,actor){
    const owner=owners.get(name);
    if(owner && owner!==actor)throw Error(owner+' controls '+name);
  }
  function authorize(actor){
    if(actor!=='user'&&actor!=='ai')throw TypeError('Expected user or ai');
  }
  function track(name,{mode='linear',limit=256,clock='simulation'}={}){
    const f=get(name,'input');
    checkOwner(name);
    if(!['simulation','story'].includes(clock))throw TypeError('Invalid clock');
    if(!['step','linear','smooth'].includes(mode)|| (f.cell instanceof Int32Array&&mode!=='step'))throw TypeError('Invalid interpolation for '+f.type);
    if(!Number.isInteger(limit)||limit<2||limit>65536)throw RangeError('Invalid track length');
    if(tracks.has(name))throw Error('Clear the previous track with close() before replacing it');
    const keys=new Array(limit);
    let first=0,length=0,position=0,playing=true;
    const at=i=>keys[(first+i)%limit];
    function reset(){keys.fill(undefined);first=length=0;}
    function check(){if(tracks.get(name)!==impl)throw Error('Closed track');checkOwner(name);}
    function sample(){
      if(!length)return;
      let lo=0,hi=length;
      while(lo+1<hi){const mid=(lo+hi)>>1;if(at(mid)[0]<=position)lo=mid;else hi=mid;}
      const [a,p]=at(lo),next=lo+1<length?at(lo+1):null;
      if(!next||position<=a||mode==='step'){f.cell.set(p);return;}
      const [b,q]=next;
      let u=(position-a)/(b-a);
      if(mode==='smooth')u=u*u*(3-2*u);
      for(let i=0;i<p.length;i++)f.cell[i]=p[i]+u*(q[i]-p[i]);
    }
    const impl={sample,clock,
      seek(t){if(!owners.has(name)){position=time(t);sample();}},
      advance(dt){if(playing&&length&&!owners.has(name)){position+=dt;sample();}},
      status(){return {clock,mode,limit,position,playing,length};},
      save(){return {...impl.status(),keys:Array.from({length},(_,i)=>{const [t,v]=at(i);return [t,f.type==='bool'?!!v[0]:v.length===1?v[0]:[...v]];})};}};
    tracks.set(name,impl);
    return Object.freeze({
      get time(){return position;},get length(){return length;},get paused(){return !playing;},
      append(rows){
        check();
        if(!Array.isArray(rows)||rows.length>limit)throw RangeError('Invalid frame batch');
        let prev=length?at(length-1)[0]:-1;
        const batch=rows.map(([t,v])=>{
          if(time(t)<=prev)throw RangeError('Timestamps must increase');
          prev=t;return [t,encode(f,v)];
        });
        for(const pair of batch){
          keys[(first+length)%limit]=pair;
          if(length<limit)length++;
          else first=(first+1)%limit;
        }
        sample();
      },
      pause(){check();playing=false;},resume(){check();playing=true;},
      seek(t){check();position=time(t);sample();},
      clear(){check();position=0;reset();f.cell.set(f.initial);},
      close(){check();tracks.delete(name);playing=false;reset();}
    });
  }
  const inputs=()=>Object.fromEntries([...fields].filter(([,f])=>f.mode==='input').map(([name,{cell,type}])=>
    [name,type==='bool'?!!cell[0]:cell.length>1?[...cell]:cell[0]]));
  function prepare(batch,actor){
    const values=Object.entries(batch).map(([key,v])=>{
      const f=get(key,'input');
      checkOwner(key,actor);
      if(tracks.has(key)&&!owners.has(key))throw Error('Track controls '+key+'; claim before writing');
      return [f.cell,encode(f,v)];
    });
    return ()=>{for(const [cell,data] of values)cell.set(data);};
  }
  const api=Object.freeze({track,
      claim(name,actor='user'){
        get(name,'input');authorize(actor);
        if(actor!=='user')checkOwner(name,actor);
        owners.set(name,actor);
      },
      release(name,actor='user'){
        authorize(actor);
        if(owners.get(name)!==actor)throw Error('No matching claim on '+name);
        owners.delete(name);tracks.get(name)?.sample();
      },
      status(name){
        get(name,'input');
        const t=tracks.get(name);
        return {owner:owners.get(name)??(t?'auto':null),track:t?.status()??null};
      },
      schema:Object.freeze(Object.fromEntries([...fields].map(([name,{type,mode}])=>[name,Object.freeze({type,mode})]))),
      write(batch,actor='user'){authorize(actor);prepare(batch,actor)();},
      read(...names){
        if(!names.length)names=[...fields.values()].filter(f=>f.mode==='output').map(f=>f.name);
        return Object.fromEntries(names.map(key=>{
          const {cell,type}=get(key,'output');
          return [key,type==='bool'?!!cell[0]:cell.length>1?Array.from(cell):cell[0]];
        }));
      }
    });
  return {/*portlayout:start*/
    layout:prog.meta.ports&&JSON.stringify(prog.meta.ports.map(({name,mode,key})=>{
      const {type,addr,words}=prog.meta.state[key];
      return [name,mode,key,type,addr,words];
    })),/*portlayout:end*/
    seekStory(t){for(const x of tracks.values())if(x.clock==='story')x.seek(t);},
    advance(dt,storyDt=dt){for(const x of tracks.values())x.advance(x.clock==='story'?storyDt:dt);},
    prepare,inputs,api,
    save(){return {values:inputs(),tracks:[...tracks].map(([k,t])=>[k,t.save()]),owners:[...owners]};},
    restore(snapshot){
      // Only trusted internal snapshots. Invalidate handles, never transfer an old lease.
      tracks.clear();owners.clear();
      for(const [name,t] of snapshot.tracks){
        const next=track(name,t);
        next.append(t.keys);next.seek(t.position);if(!t.playing)next.pause();
      }
      for(const [name,value] of Object.entries(snapshot.values)){
        const f=get(name,'input');f.cell.set(encode(f,value));
      }
    }
  };
}
