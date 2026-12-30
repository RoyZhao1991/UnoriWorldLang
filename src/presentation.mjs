import {validClock,mergeInput,checkProposal} from './input-controls.mjs';
import {domainHint,domainScalar,scalarField} from './domains.mjs';
import {decimalF32} from './types.mjs';
import {readFileSync} from 'node:fs';
import {dirname,resolve,extname} from 'node:path';
import {createLedger} from '../runtime/ledger.js';
import {checkValue} from '../runtime/values.js';
import {decimalLiteral} from '../runtime/decimal-display.js';
const kinds='text metric image chart group control action source list comparison label'.split(' ');
const charts='column bar line area pie donut scatter bubble radar heatmap waterfall funnel sankey tree network flow timeline map table kpi'.split(' ');
const record=v=>v&&typeof v==='object'&&!Array.isArray(v);
const valid=id=>typeof id==='string'&&/^[a-zA-Z_][\w-]*$/.test(id)&&!(id in Object.prototype);
// The in-memory compiler accepts the same byte sources as the preview.
// Byte offsets matter when a host returns a slice of a larger allocation.
export function assetBytes(raw){
  if(ArrayBuffer.isView(raw))return Buffer.from(raw.buffer,raw.byteOffset,raw.byteLength);
  if(raw instanceof ArrayBuffer)return Buffer.from(raw);
  throw new TypeError('expected binary asset bytes');
}
// Bake and final layout each bind a new presentation. Use one binary
// snapshot per compile, including aliases referring to the same path.
export function presentationAssets(read=readFileSync){
  const encoded=new Map(),fonts=new Map();
  function font(file){
    if(!fonts.has(file)){
      const uri=encoded.get(file);
      fonts.set(file,uri?Buffer.from(uri.slice(uri.indexOf(',')+1),'base64'):Buffer.from(assetBytes(read(file))));
    }
    return fonts.get(file);
  }
  function asset(file,ref){
    const mime={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.mp3':'audio/mpeg','.wav':'audio/wav','.ogg':'audio/ogg','.woff2':'font/woff2','.ttf':'font/ttf','.woff':'font/woff'}[extname(ref).toLowerCase()];
    if(!mime)throw Error('Unsupported asset '+ref);
    if(encoded.has(file))return encoded.get(file);
    const bytes=fonts.get(file)??assetBytes(read(file));
    if(mime==='image/svg+xml'&&/<script|<foreignObject|(?:href\s*=\s*['"]|url\()['"]?(?:https?:|\/\/)/i.test(bytes.toString()))throw Error('SVG must be self contained');
    const result='data:'+mime+';base64,'+bytes.toString('base64');
    encoded.set(file,result);
    return result;
  }
  asset.font=font;
  return asset;
}
// A program's vector labels are independent of any chapter or toolbar.
// Use the normal asset reader so preview, watch and the two compile passes
// observe one binary snapshot, including virtual input byte slices.
export function checkVectorFont(value,m,asset=presentationAssets(),diags){
  const fail=message=>diags.error('E0496',value.sp,message,
    'set the program font to a literal local .woff2, .woff or .ttf file');
  const ref=value.k==='str'&&value.parts.length===1&&value.parts[0].lit;
  if(!ref||value.v.includes('\\')||/[\0\r\n\\?#]|^(?:[\w+.-]+:|\/)/.test(ref)||!/\.(woff2?|ttf)$/i.test(ref))
    return fail('expected a local font path');
  try{
    const format=extname(ref).slice(1).toLowerCase();
    const bytes=asset.font(resolve(dirname(m.path),ref));
    const [tag,size,minEntry]={
      woff2:[0x774f4632,48,2],woff:[0x774f4646,44,20],ttf:[0x00010000,12,16]
    }[format]??[];
    const count=size&&bytes.length>=size?bytes.readUInt16BE(format==='ttf'?4:12):0;
    if(!count||count>4095||size+count*minEntry>bytes.length||bytes.readUInt32BE(0)!==tag||
       (format!=='ttf'&&bytes.readUInt32BE(8)!==bytes.length))
      return fail('invalid '+format+' font header in '+ref);
    return {bytes,format};
  }catch(e){return fail('cannot read program font '+value.v+' ('+e.message+')');}
}

export function checkPresentation(d,m,readFile,diags,ports,asset=presentationAssets()){
  function error(path,msg,help='Edit this presentation field'){
    let p=path;
    while(p&&!d.spans.has(p))p=p.split('.').slice(0,-1).join('.');
    diags.error('E0270',d.spans.get(p)??d.sp,(path||'presentation')+' — '+msg,help);
  }
  const local=p=>resolve(dirname(m.path),p);
  let pendingAsset;
  const read=p=>JSON.parse(readFile(local(p)),(k,v)=>{
    if(k in Object.prototype)throw Error('Unsafe field '+k);
    return v;
  });
  try{
    const s=d.file?read(d.file):d.value;
    if(!record(s)||!Array.isArray(s.chapters)||!s.chapters.length)throw Error('expected at least one chapter');
    const known='version theme lang brand subtitle accent background foreground font fonts ledger controls objects chapters sources autoplay loop tracks contracts media toolbar extension seed'.split(' ');
    for(const k of Object.keys(s))if(!known.includes(k))error(k,'unknown presentation setting',known.join(', '));
    for(const k of ['autoplay','loop','toolbar','extension'])if(k in s&&typeof s[k]!=='boolean')error(k,'expected bool');
    for(const [path,u] of d.units)if(/\.(duration|delay|start|end|at)$/.test(path)&&!['s','ms'].includes(u))error(path,'time needs s or ms, got '+u);
    let data;
    if(s.ledger)try{
      if(typeof s.ledger==='string')s.ledger=read(s.ledger);
      data=createLedger(s.ledger);
    }catch(e){error('ledger',e.message,'Check local dataset, units, dependencies and keys');return null;}
    const outputs=new Map(ports.filter(p=>p.mode==='output').map(p=>[p.name,p.decl]));
    // Inspect each bindable string even after the final attribute was
    // removed. No label should rely on another node mentioning it first.
    function bindHints(n,key){
      function scan(v,suffix){
        if(typeof v!=='string'||!v.includes('{'))return;
        const path=key+'.'+suffix;
        for(const [,ref] of v.matchAll(/\{((?:outputs|values)\.\w+\.\w+)\}/g)){
          const [from,name,field]=ref.split('.');
          const decl=(from==='values'?inputs:outputs).get(name);
          let value;
          if(scalarField(field)){
            const raw=domainScalar(decl,field);
            if(raw===undefined){
              error(path,'cannot derive '+ref,'check the field on the '+(from==='values'?'input':'output')+' declaration');
              continue;
            }
            const number=field!=='count'&&decl.e.ty?.name==='f32'?decimalF32(raw):raw;
            value=String(number);
          }else{
            if(!(from==='values'?['label','unit']:['keys','label','reset']).includes(field))continue;
            value=domainHint(decl?.domain??decl?.inputHints,field);
          }
          if(value===undefined){
            error(path,'cannot derive '+ref,from==='values'?'declare '+field+' on input '+name:'check output and domain attributes');continue;
          }
          (s.outputHints??={})[ref]=value;
          (decl.presentationUses??=[]).push({id:n.id,field,sp:d.spans.get(path)??d.sp});
        }
      }
      for(const field of ['text','title','body','value','label','unit','note'])scan(n[field],field);
      if(Array.isArray(n.items))n.items.forEach((v,i)=>scan(v,'items.'+i));
      if(Array.isArray(n.rows))n.rows.forEach((row,i)=>{
        for(const [k,v] of Object.entries(row??{}))scan(v,'rows.'+i+'.'+k);
      });
    }
    const controls={},inputs=new Map();
    for(const {name,type,mode,decl} of ports)if(mode==='input'){
      inputs.set(name,decl);
      controls[name]={type,domain:'input',...decl?.domain?.control};
    }
    for(const [name,p] of Object.entries(s.ledger?.params??{})){
      if(controls[name])error('ledger','duplicate parameter '+name);
      controls[name]={...p,domain:'ledger',unit:p.type==='percent'?'%':p.unit};
    }
    for(const [name,p] of Object.entries(s.controls??{})){
      const path='controls.'+name;
      if(!valid(name)||!record(p))throw Error('Invalid control '+name);
      const orig=controls[name];
      if(orig&&p.type&&orig.type!==p.type)error(path,'type disagrees with '+orig.type);
      if(p.bind&&(orig?.domain!=='input'||!validClock(orig.type,p.bind)))error(path,'invalid clock binding or port type');
      mergeInput(inputs.get(name),orig?.type,p,d,(...args)=>diags.error(...args));
      const f=controls[name]={...orig,...p,domain:orig?.domain??'local',type:orig?.type??p.type};
      if(f.domain!=='ledger'&&((f.min!==undefined&&!Number.isFinite(f.min))||(f.max!==undefined&&!Number.isFinite(f.max))||f.min>f.max))error(path,'invalid bounds');
      if(!orig&&['percent','decimal'].includes(p.type))error(path,'decimal controls must use a ledger parameter');
      if(!orig||p.value!==undefined)try{checkValue(name,f,f.value);}catch(e){error(path,e.message);}
    }
    for(const [name,d] of inputs)if(d&&!d.control)d.inputHints={control:controls[name],keys:[]};
    s.controls=controls;
    const tracked=new Set();
    for(const [i,t] of (s.tracks??[]).entries()){
      if(tracked.has(t.control))error('tracks.'+i+'.control','duplicate track for '+t.control);
      tracked.add(t.control);
    }
    const dimensions=new Set();
    const picture=(ref,path)=>{
      pendingAsset=path+'.src';
      if(!ref||typeof ref!=='string')throw Error('expected a local asset');
      const encoded=asset(local(ref),ref);
      pendingAsset=undefined;
      return encoded;
    };
    for(const [i,item]of (s.fonts??[]).entries())item.src=picture(item.src,'fonts.'+i);
    let totals;
    function numericReading(path){
      if(/^(?:step|index|elapsed|time|simulation|progress|aspect|speed|revision|generation)$/.test(path))return true;
      const [,domain,field]=path.match(/^(outputs|values|totals|compare\.(?:base|target|delta))\.([\w-]+)$/)??[];
      if(!domain)return false;
      if(domain==='outputs')return ports.some(o=>o.mode==='output'&&o.name===field&&['i32','f32'].includes(o.type));
      if(domain==='values')return ['f32','i32','integer','decimal','percent'].includes(controls[field]?.type);
      // Comparison fields use the same ledger measures as the current totals.
      totals??=data?.totals()??{};
      return Object.hasOwn(totals,field);
    }
    function fixedFormat(f,at){
      const places=f.decimals,p=at+'.format.';
      if(!Number.isInteger(places)||places<0||places>24||d.units.has(p+'decimals'))
        error(p+'decimals','expected a constant number of decimal places from 0 to 24');
      if(f.minDigits!==undefined&&(!Number.isInteger(f.minDigits)||f.minDigits<0||f.minDigits>places||d.units.has(p+'minDigits')))
        error(p+'minDigits','minimum fraction digits cannot exceed fixed decimals');
      if(f.group!==undefined&&typeof f.group!=='boolean')error(p+'group','expected bool');
      for(const field of ['prefix','suffix'])if(f[field]!==undefined&&typeof f[field]!=='string')
        error(p+field,'expected text');
      if(f.locale!==undefined){
        let ok=false;
        try{ok=typeof f.locale==='string'&&Intl.NumberFormat.supportedLocalesOf([f.locale]).length===1;}catch{}
        if(!ok)error(p+'locale','expected a supported locale such as zh-CN or de-DE');
      }
      s.fixedDecimals=true;
    }
    function fixedRun(n,r,at){
      if(n.kind!=='text')error(at,'fixed precision needs a text run');
      fixedFormat(r.format,at);
      const match=typeof r.text==='string'&&r.text.match(/^\{([\w.-]+)\}$/);
      if(!match&&!decimalLiteral(r.text))error(at+'.text','expected one numeric binding or a decimal literal');
      if(match&&!numericReading(match[1]))error(at+'.text','unknown or nonnumeric reading '+r.text);
      if(n.flow?.keepUnits)r.nowrap??=true;
    }
    // A callout's constraint is a point in normalized stage coordinates.
    // Resolve its type and target here, including declarations after the pin.
    function projection(value,size,path){
      if(typeof value==='string'){
        if(!ports.some(p=>p.mode==='output'&&'outputs.'+p.name===value&&p.type==='vec'+size))
          error(path,'expected a vec'+size+' output binding in stage coordinates');
      }else if(!Array.isArray(value)||value.length!==size||
          value.some((x,i)=>!Number.isFinite(x)||x<0||x>1||d.units.has(path+'.'+i))||
          size===4&&(!(value[2]>0&&value[3]>0)||value[0]+value[2]>1||value[1]+value[3]>1))
        error(path,size===4?'expected [x,y,width,height] inside the stage':'expected [x,y] in normalized stage coordinates');
    }
    function callouts(c,path){
      const groups=new Map(),targets=[];
      if(c.callouts!==undefined){
        const base=path+'.callouts';
        if(!record(c.callouts)||!Object.keys(c.callouts).length)error(base,'expected named callout groups');
        else for(const [id,g] of Object.entries(c.callouts)){
          const at=base+'.'+id;
          if(!valid(id)||!record(g)){error(at,'expected a named callout group');continue;}
          for(const name of Object.keys(g))if(!['bounds','side','gap'].includes(name))
            error(at+'.'+name,'unknown callout setting','bounds, side, gap');
          projection(g.bounds,4,at+'.bounds');
          if(!['left','right'].includes(g.side))error(at+'.side','expected left or right');
          if(g.gap!==undefined&&(!Number.isFinite(g.gap)||!Number.isFinite(Math.fround(g.gap))||g.gap<0||d.units.has(at+'.gap')))
            error(at+'.gap','expected a nonnegative spacing in CSS pixels');
          groups.set(id,0);
        }
      }
      return {
        pin(n,key,parent,obj){
          const p=n.pin,at=key+'.pin';
          if(!record(p)){error(at,'expected a callout anchor');return;}
          if(parent||!['label','text'].includes(n.kind)||n.position||n.path||n.vertical||n.flow?.avoid||
              n.kind==='label'&&n.rich)
            error(at,'pin needs a top-level horizontal text or plain label without fixed positioning');
          if(!Array.isArray(n.rich)&&typeof n.text!=='string')error(at,'expected text or rich text');
          for(const field of Object.keys(p))if(!['group','at','key','chart'].includes(field))
            error(at+'.'+field,'unknown pin setting','group, at, key, chart');
          if(!groups.has(p.group))error(at+'.group','unknown callout group');
          else{
            const count=groups.get(p.group)+1;
            groups.set(p.group,count);
            if(count>16)error(at+'.group','std/labels supports at most 16 items per group','split annotations into several areas');
          }
          projection(p.at,2,at+'.at');
          if(p.key!==undefined&&(typeof p.key!=='string'||!p.key.trim()||p.key.length>256))error(at+'.key','expected a selection key');
          if(p.chart!==undefined)targets.push({p,at});
          obj.writable=['visible','opacity'];
          obj.pin={...p};
        },
        finish(seen,objects){
          for(const {p,at} of targets)if(!p.key||!seen.has(p.chart)||objects[p.chart]?.kind!=='chart')
            error(at+'.chart','expected a chart in the same chapter and a pin key');
          for(const [id,count] of groups)if(!count)error(path+'.callouts.'+id,'unused callout group');
          if(groups.size)s.hasCallouts=true;
        }
      };
    }
    const objects={},chapters=new Set();
    function add(o,path,parent){
      if(!valid(o?.id))throw Error(path+' needs a stable identifier');
      const {id,kind}=o,old=objects[id];
      if(old&&kind!==old.kind)error(path,'object '+id+' cannot change kind');
      if(o.control&&!controls[o.control])error(path+'.control','unknown control '+o.control);
      objects[id]={...old,id,kind,parent:o.parent??parent??null,anchor:o.anchor??[0,0],position:o.position??[0,0],visible:o.visible??true,controls:o.controls??[],...o.properties};
      for(const ref of objects[id].controls)if(!controls[ref])error(path,'unknown control '+ref);
    }
    for(const [i,o] of (s.objects??[]).entries())add(o,'objects.'+i);
    for(const [i,c] of s.chapters.entries()){
      const path='chapters.'+i;
      if(!valid(c?.id)||chapters.has(c.id))throw Error(path+' needs a unique identifier');
      chapters.add(c.id);
      if(typeof c.title!=='string')error(path+'.title','expected title text');
      c.duration??=10;
      if(!Number.isFinite(c.duration)||c.duration<0.001||c.duration>86400)error(path+'.duration','duration must be in [0.001,86400] seconds');
      bindHints(c,path);
      const seen=new Set(),notes=callouts(c,path);
      function visit(nodes,base,parent){
        for(const [j,n] of nodes.entries()){
          const key=base+'.nodes.'+j;
          if(!kinds.includes(n.kind))error(key,'unknown node kind',kinds.join(', '));
          if(seen.has(n.id))error(key,'duplicate object '+n.id);
          seen.add(n.id);add(n,key,parent);
          bindHints(n,key);
          const obj=objects[n.id];
          obj.writable=['visible','opacity','position','angle','scale'];
          if(n.pin!==undefined)notes.pin(n,key,parent,obj);
          if(n.kind==='chart')obj.writable.push('type');
          if(n.kind==='label'||n.kind==='text'&&!n.rich&&!n.path&&!n.flow&&!n.motion&&!n.vertical)obj.writable.push('text');
          if(n.kind==='image')n.src=picture(n.src,key);
          if(Array.isArray(n.rich))for(const [index,run] of n.rich.entries()){
            if(run)bindHints({...run,id:n.id},key+'.rich.'+index);
            if(run?.format?.decimals!==undefined)
              fixedRun(n,run,key+'.rich.'+index);
            const digits=run?.reserveDigits;
            if(digits===undefined)continue;
            if(n.kind!=='text'||n.path||!Number.isInteger(digits)||digits<1||digits>32)
              error(key+'.rich.'+index+'.reserveDigits','expected 1 to 32 digits in a paragraph run');
          }
          if(n.flow?.keepUnits!==undefined||n.flow?.units!==undefined){
            if(n.kind!=='text'||n.path)error(key+'.flow','keepUnits needs a text paragraph without a path');
            if(typeof n.flow.keepUnits!=='boolean')error(key+'.flow.keepUnits','expected bool');
            const units=n.flow.units;
            if(units!==undefined&&(!n.flow.keepUnits||!Array.isArray(units)||
                units.some(u=>typeof u!=='string'||!u.trim()||u!==u.trim()||/[\r\n]/.test(u))))
              error(key+'.flow.units','expected a list of unit names with keepUnits enabled');
          }
          for(const a of n.flow?.avoid??[])if(a.bounds){
            const port=ports.find(p=>p.mode==='output'&&'outputs.'+p.name===a.bounds);
            if(port?.type!=='vec4'||a.id)error(key+'.flow.avoid','bounds needs a vec4 output and no id');
          }
          if(n.maxHeight!==undefined){
            if(n.kind!=='chart'||!Number.isFinite(n.maxHeight)||n.maxHeight<=0||n.maxHeight>1)
              error(key+'.maxHeight','chart height must be a fraction of the viewport in (0, 1]');
            else s.cappedCharts=true;
          }
          if(d.file&&n.history!==undefined)error(key+'.history','declare chart history in an inline WL presentation');
          if(n.kind==='chart'){
            if(n.format?.decimals!==undefined)fixedFormat(n.format,key);
            if(!charts.includes(n.type))error(key+'.type','invalid chart type',charts.join(', '));
            const family=[['column','bar','line','area','table','kpi','heatmap'],['pie','donut']].find(group=>group.includes(n.type))??[n.type];
            if(obj.chartTypes&&!obj.chartTypes.includes(n.type))error(key+'.type','object reused with incompatible chart schema');
            obj.chartTypes=family;
            if((n.group||n.dataset||n.drill)&&!data)error(key,'data chart requires a ledger');
            if(data)for(const field of [...(n.drill??[]),n.group])if(field&&!dimensions.has(field)){
              try{data.groups(field);dimensions.add(field);}catch(e){error(key,e.message);}
            }
            if(n.select){
              const def=controls[n.select.control];
              if(!def||def.bind||def.readonly||typeof n.select.field!=='string')error(key+'.select','expected a writable control and a data field');
            }
            if(!Array.isArray(n.rows)&&!n.dataset&&!n.group&&!n.fields)error(key,'chart needs rows, fields, group or dataset');
          }
          checkProposal(n,key,inputs,controls,error);
          if(n.kind==='control'&&!controls[n.control])error(key,'unknown control '+n.control);
          if(n.kind==='source'&&n.url&&!/^https:\/\//.test(n.url))error(key,'expected https source');
          if(n.nodes)visit(n.nodes,key,n.id);
        }
      }
      visit(c.nodes??[],path);
      notes.finish(seen,objects);
      const params={};
      for(const [k,v] of Object.entries(c.set??{})){
        try{
          checkValue(k,controls[k],v);
          if(tracked.has(k))throw Error('Track controls '+k+'; use a keyframe');
          if(controls[k].bind||controls[k].readonly)throw Error('read only control');
          if(controls[k].domain==='ledger')params[k]=v;
        }catch(e){error(path+'.set.'+k,e.message);}
      }
      if(Object.keys(params).length)try{data.update({params});}catch(e){error(path+'.set',e.message);}
    }
    for(const [i,c] of s.chapters.entries()){
      if(c.focus&&!objects[c.focus])throw Error('Unknown focus '+c.focus);
      if(c.next&&!chapters.has(c.next))throw Error('Unknown next chapter '+c.next);
      if(c.when){
        if(!chapters.has(c.when.then))throw Error('Unknown target '+c.when.then);
        checkValue(c.when.control,controls[c.when.control],c.when.equals);
      }
      let previous=-1;
      for(const [j,cue] of (c.cues??[]).entries()){
        const where='chapters.'+i+'.cues.'+j+'.set';
        if(!valid(cue.id)||!(cue.at>previous&&cue.at>0&&cue.at<=c.duration))throw Error('Invalid cue in '+c.id);
        previous=cue.at;
        const params={};
        for(const [key,value] of Object.entries(cue.set??{})){
          try{
            checkValue(key,controls[key],value);
            if(tracked.has(key))throw Error('Track controls '+key+'; use a keyframe');
            if(controls[key].bind||controls[key].readonly)throw Error('Read only cue control '+key);
            if(controls[key].domain==='ledger')params[key]=value;
          }catch(e){error(where+'.'+key,e.message);}
        }
        if(Object.keys(params).length)try{data.update({params});}catch(e){error(where,e.message);}
      }
    }
    const resources=new Set(),length=s.chapters.reduce((a,c)=>a+c.duration,0);
    for(const [i,item]of (s.media??[]).entries()){
      if(!valid(item.id)||resources.has(item.id))throw Error('Duplicate or invalid media id '+item.id);
      resources.add(item.id);
      if(!['voice','ambient','effect','caption'].includes(item.kind))throw Error('Unknown media lane '+item.kind);
      if(item.chapter&&!chapters.has(item.chapter))throw Error('Missing chapter for '+item.id);
      if(!Number.isFinite(item.start)||!Number.isFinite(item.end)||item.start<0||item.start>=item.end||
        item.end>(item.chapter?s.chapters.find(c=>c.id===item.chapter).duration:length))throw Error('Invalid media range '+item.id);
      if(item.volume!=null&&!(item.volume>=0&&item.volume<=1))throw Error('Invalid volume '+item.id);
      if(item.kind!=='caption'){
        item.src=picture(item.src,'media.'+i);
        if(!item.src.startsWith('data:audio/'))throw Error('Expected an audio clip for '+item.id);
      }
    }
    for(const o of Object.values(objects)){
      let p=o.parent;
      const seen=new Set([o.id]);
      while(p){
        if(!objects[p]||seen.has(p))throw Error('Invalid or circular parent '+p+' for '+o.id);
        seen.add(p);p=objects[p].parent;
      }
    }
    s.objects=objects;
    if(Object.values(objects).some(o=>o.kind==='chart'))s.chartTypes=charts;
    for(const [i,t] of (s.tracks??[]).entries()){
      const def=controls[t.control];
      if(def?.domain!=='input'||def.bind||def.readonly||!Array.isArray(t.keys)||!t.keys.length)throw Error('Invalid track '+i);
      if(!['story','simulation'].includes(t.clock??'story')||!['linear','smooth','step'].includes(t.mode??'linear')||(['i32','bool'].includes(def.type)&&t.mode!=='step'))throw Error('Invalid clock or interpolation '+i);
      let last=-1;
      for(const [time,v] of t.keys){
        if(!Number.isFinite(time)||time<0||time<=last)throw Error('Track keys must increase');
        checkValue(t.control,def,v);last=time;
      }
    }
    return s;
  }catch(e){error(pendingAsset??'',e.message,'Check identifiers, fields, local files and port declarations');return null;}
}
