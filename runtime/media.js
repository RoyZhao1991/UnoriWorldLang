// The browser decodes embedded audio. The common story clock provides the authoritative cursor.
export function storyMedia(root,story,{away=false,frozen=false}={}){
  const doc=root.ownerDocument,caption=doc.createElement('div'),tracks=[],events=[];
  caption.className='subtitle';caption.hidden=true;caption.setAttribute('aria-live','polite');root.append(caption);
  const retry=doc.createElement('button');
  retry.type='button';retry.hidden=true;retry.className='notice media-retry';
  retry.textContent='播放声音';
  retry.style.cssText='bottom:auto;top:max(12px,env(safe-area-inset-top));min-height:44px;z-index:3;background:var(--paper);border:1px solid currentColor';
  root.append(retry);
  let closed=false,muted=false,last=0,suspended=away||frozen||!!doc.hidden,listening=false;
  function add(row,live=false){
    const el=row.kind==='caption'?null:new Audio(row.src);
    if(el){el.preload='auto';el.loop=!!row.loop;el.volume=row.volume??1;el.muted=muted;}
    tracks.push({row,el,live,active:false,serial:0,peak:0,drift:null,pending:false,requested:false,blocked:false,failure:null,error:null});
  }
  for(const row of story.spec.media??[])add(row);
  function stop(t){
    t.requested=false;
    if(t.el&&(t.pending||!t.el.paused)){t.serial++;t.pending=false;t.el.pause();}
  }
  function dispose(t){
    t.serial++;t.pending=t.requested=false;
    if(t.el){t.el.pause();t.el.removeAttribute('src');t.el.load();}
  }
  function prompt(){
    const hidden=closed||suspended||muted||story.clock().paused||!tracks.some(t=>t.active&&t.blocked&&!t.error);
    if(retry.hidden!==hidden)retry.hidden=hidden;
  }
  let gestureID=0,contacts=suspended?new Set():null,released=null;
  function begin(e){
    if(!e.isTrusted)return;
    gestureID++;
    // A trusted release (or its button click) can cross a page suspension.
    // After a boundary, require a fresh contact in the visible document.
    if(!contacts||suspended||!e.pointerType||e.pointerType==='mouse')return;
    if(e.type==='pointerdown'){contacts.add(e.pointerId);released=null;}
    if(e.type==='pointerup')released=contacts.delete(e.pointerId)?e.pointerId:null;
    if(e.type==='pointercancel'){contacts.delete(e.pointerId);released=null;}
  }
  function play(t){
    t.lastAttempt=gestureID;
    const serial=++t.serial;
    t.pending=t.requested=true;t.failure=null;
    function failed(e){
      if(closed||serial!==t.serial)return;
      t.pending=t.requested=false;
      // Host-initiated cancellation already invalidated the serial.
      t.failure={name:e?.name??'Error',message:e?.message??String(e)};
      if(e?.name==='NotSupportedError')t.error=t.failure.message;
      else t.blocked=true;
      prompt();
    }
    try{
      Promise.resolve(t.el.play()).then(()=>{
        if(!closed&&serial===t.serial)t.pending=false;
        // A retired play may start late. Never pause a newer play on the same element.
        else if(!t.requested&&!t.el.paused)t.el.pause();
      },failed);
    }catch(e){failed(e);}
  }
  function log(event,id,time){
    if(events.length>=128)events.shift();
    events.push({event,id,time});
  }
  function frame(){
    if(closed)return;
    // The view registers its own keyboard shortcuts before the first frame.
    // Observe the resulting pause/resume in that same trusted dispatch.
    if(!listening){listening=true;doc.addEventListener('keydown',gesture);}
    const c=story.clock(),sub=[],speed=story.rate;
    const discontinuity=c.time<last||c.time-last>0.21;
    last=c.time;
    for(let i=tracks.length-1;i>=0;i--){
      const t=tracks[i],{row,el}=t,at=row.chapter?c.elapsed:c.time;
      const active=(!row.chapter||row.chapter===story.chapter.id)&&at>=row.start&&at<row.end;
      if(active!==t.active){
        log(active?'start':'end',row.id,c.time);
        t.active=active;t.blocked=false;t.failure=null;
      }
      if(!active){
        stop(t);
        if(t.live&&at>=row.end){dispose(t);tracks.splice(i,1);}
        continue;
      }
      if(row.text)sub.unshift(row.text);
      if(!el)continue;
      if(suspended){stop(t);continue;}
      if(el.error||t.error){t.error=el.error?.message||t.error||'Media error';stop(t);continue;}
      const span=el.duration,delta=at-row.start;
      const target=el.loop&&span>0?delta%span:delta;
      const seek=discontinuity||Math.abs(el.currentTime-target)>(c.paused?0.022:0.070);
      if(span>0&&seek)el.currentTime=Math.min(target,span);
      if(el.playbackRate!==speed)el.playbackRate=speed;
      if(c.paused||target>=span)stop(t);
      else if(el.paused&&!t.blocked&&!t.pending)play(t);
      if(span>0&&target<span){
        t.drift=Math.abs(el.currentTime-target);t.peak=Math.max(t.peak,t.drift);
      }
    }
    const text=sub.join('\n');
    if(caption.textContent!==text){caption.textContent=text;caption.hidden=!text;}
    prompt();
  }
  function gesture(e){
    if(!e.isTrusted||closed||suspended||e.repeat||e.ctrlKey||e.altKey||e.metaKey||story.clock().paused)return;
    if(contacts&&e.pointerType&&e.pointerType!=='mouse'&&e.pointerId!==released)return;
    const control=e.target?.closest?.('button,input,textarea,select,a,[contenteditable]');
    if(e.type==='keydown'&&(control||['Escape','Shift','Control','Alt','Meta','Tab'].includes(e.key)))return;
    if(e.type==='pointerdown'&&(control||e.pointerType!=='mouse'))return;
    if(e.type==='pointerup'&&(control||e.pointerType==='mouse'))return;
    if(e.type==='click'&&!control&&e.detail>0)return;
    let changed=false;
    for(const t of tracks)if(t.active&&t.blocked&&t.lastAttempt!==gestureID){
      t.blocked=false;changed=true;
    }
    if(changed)frame();
  }
  function lifecycle(e){
    if(e.type==='pagehide')away=true;
    if(e.type==='pageshow')away=false;
    if(e.type==='freeze')frozen=true;
    if(e.type==='resume')frozen=false;
    if(closed)return;
    if(away||frozen||doc.hidden){
      suspended=true;
      (contacts??=new Set()).clear();released=null;
      for(const t of tracks)stop(t);
      prompt();
    }else if(suspended){suspended=false;frame();}
  }
  const view=doc.defaultView;
  const input=['pointerdown','pointerup','click'];
  // A rejected toolbar command may settle before the same click bubbles.
  // Reserve a single retry per event, regardless of promise timing.
  const capture=[...input,'keydown','pointercancel'],activity=['visibilitychange','freeze','resume'];
  for(const k of capture)doc.addEventListener(k,begin,true);
  for(const k of input)doc.addEventListener(k,gesture);
  for(const k of activity)doc.addEventListener(k,lifecycle);
  view?.addEventListener('pagehide',lifecycle);
  view?.addEventListener('pageshow',lifecycle);
  function dropLive(){
    for(let i=tracks.length-1;i>=0;i--)if(tracks[i].live){dispose(tracks[i]);tracks.splice(i,1);}
  }
  return {frame,resetLive(){dropLive();for(const t of tracks)if(t.pending)stop(t);},
    api:{
      media:()=>({muted,suspended,subtitle:caption.textContent,events:structuredClone(events),tracks:tracks.map(t=>({id:t.row.id,
        active:t.active,blocked:t.blocked,pending:t.pending,failure:t.failure&&{...t.failure},paused:t.el?.paused,time:t.el?.currentTime,peak:t.peak,drift:t.drift,error:t.error}))}),
      mute(value){muted=!!value;for(const t of tracks)if(t.el)t.el.muted=muted;prompt();},
      feedback({generation,branch,revision,id,src,text,duration}){
        if(closed||!story.accepts({generation,branch,revision}))throw Error('Stale live feedback');
        if(typeof id!=='string'||!id||tracks.some(t=>t.row.id===id)||!(duration>0&&duration<=180)||
          (src&&!/^data:audio\/(mpeg|ogg|wav);base64,[A-Za-z0-9+/]+=*$/.test(src))||(!src&&typeof text!=='string'))throw Error('Invalid live feedback');
        dropLive();const start=story.clock().time;
        add({kind:src?'voice':'caption',id,src,text,start,end:start+duration},true);
        frame();return id;
      }
    },
    destroy(){
      closed=true;
      for(const k of capture)doc.removeEventListener(k,begin,true);
      for(const k of input)doc.removeEventListener(k,gesture);
      doc.removeEventListener('keydown',gesture);
      for(const k of activity)doc.removeEventListener(k,lifecycle);
      view?.removeEventListener('pagehide',lifecycle);
      view?.removeEventListener('pageshow',lifecycle);
      for(const t of tracks)dispose(t);
      tracks.length=0;caption.remove();retry.remove();
    }
  };
}
