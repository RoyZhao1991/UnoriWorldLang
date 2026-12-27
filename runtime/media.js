// The browser decodes embedded audio. The common story clock provides the authoritative cursor.
export function storyMedia(root,story){
  const caption=document.createElement('div'),tracks=[],events=[];
  caption.className='subtitle';caption.hidden=true;caption.setAttribute('aria-live','polite');root.append(caption);
  let closed=false,muted=false,last=0;
  function add(row,live=false){
    const el=row.kind==='caption'?null:new Audio(row.src);
    if(el){el.preload='auto';el.loop=!!row.loop;el.volume=row.volume??1;el.muted=muted;}
    tracks.push({row,el,live,active:false,serial:0,peak:0,drift:null,blocked:false,error:null});
  }
  for(const row of story.spec.media??[])add(row);
  function dispose(t){if(t.el){t.el.pause();t.el.removeAttribute('src');t.el.load();}}
  function log(event,id,time){
    if(events.length>=128)events.shift();
    events.push({event,id,time});
  }
  function frame(){
    if(closed)return;
    const c=story.clock(),sub=[],speed=story.rate;
    const discontinuity=c.time<last||c.time-last>0.21;
    last=c.time;
    for(let i=tracks.length-1;i>=0;i--){
      const t=tracks[i],{row,el}=t,at=row.chapter?c.elapsed:c.time;
      const active=(!row.chapter||row.chapter===story.chapter.id)&&at>=row.start&&at<row.end;
      if(active!==t.active){
        log(active?'start':'end',row.id,c.time);
        t.active=active;t.serial++;t.blocked=false;
      }
      if(!active){
        if(el&&!el.paused)el.pause();
        if(t.live&&at>=row.end){dispose(t);tracks.splice(i,1);}
        continue;
      }
      if(row.text)sub.unshift(row.text);
      if(!el)continue;
      if(el.error){t.error=el.error.message;continue;}
      const span=el.duration,delta=at-row.start;
      const target=el.loop&&span>0?delta%span:delta;
      const seek=discontinuity||Math.abs(el.currentTime-target)>(c.paused?0.022:0.070);
      if(span>0&&seek)el.currentTime=Math.min(target,span);
      if(el.playbackRate!==speed)el.playbackRate=speed;
      if(c.paused||target>=span){if(!el.paused)el.pause();}
      else if(el.paused&&!t.blocked){
        const serial=t.serial;
        el.play().catch(e=>{if(t.serial===serial&&e.name!=='AbortError')t.blocked=true;});
      }
      if(span>0&&target<span){
        t.drift=Math.abs(el.currentTime-target);t.peak=Math.max(t.peak,t.drift);
      }
    }
    const text=sub.join('\n');
    if(caption.textContent!==text){caption.textContent=text;caption.hidden=!text;}
  }
  const unlock=()=>{for(const t of tracks)t.blocked=false;frame();};
  root.ownerDocument.addEventListener('pointerdown',unlock,true);
  function resetLive(){
    for(let i=tracks.length-1;i>=0;i--)if(tracks[i].live){dispose(tracks[i]);tracks.splice(i,1);}
  }
  return {frame,resetLive,
    api:{
      media:()=>({muted,subtitle:caption.textContent,events:structuredClone(events),tracks:tracks.map(t=>({id:t.row.id,
        active:t.active,blocked:t.blocked,paused:t.el?.paused,time:t.el?.currentTime,peak:t.peak,drift:t.drift,error:t.error}))}),
      mute(value){muted=!!value;for(const t of tracks)if(t.el)t.el.muted=muted;},
      feedback({generation,branch,revision,id,src,text,duration}){
        if(closed||!story.accepts({generation,branch,revision}))throw Error('Stale live feedback');
        if(typeof id!=='string'||!id||tracks.some(t=>t.row.id===id)||!(duration>0&&duration<=180)||
          (src&&!/^data:audio\/(mpeg|ogg|wav);base64,[A-Za-z0-9+/]+=*$/.test(src))||(!src&&typeof text!=='string'))throw Error('Invalid live feedback');
        resetLive();const start=story.clock().time;
        add({kind:src?'voice':'caption',id,src,text,start,end:start+duration},true);
        frame();return id;
      }
    },
    destroy(){closed=true;root.ownerDocument.removeEventListener('pointerdown',unlock,true);for(const t of tracks)dispose(t);tracks.length=0;caption.remove();}
  };
}
