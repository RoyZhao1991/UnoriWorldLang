import json,hashlib,gzip,re,sys,os,math
from pathlib import Path
from difflib import unified_diff
src=Path('../ab02-frozen')
log=Path('../ab02-log')
def get(p):return json.loads(Path(p).read_text('utf8'))
def sha(b):return hashlib.sha256(b).hexdigest()
manifest=get(src/'evidence/optimization-24h/trials/manifest.json')
def restore(dir):
    prefix=manifest['input']['three'if dir.name.endswith('-T')else'world']+'/'
    initial={p[len(prefix):]:(src/p).read_text('utf8')for p,h in manifest['sha256'].items() if p.startswith(prefix)}
    assert all(sha(b.encode())==manifest['sha256'][prefix+p] for p,b in initial.items())
    edits=list(map(json.loads,(dir/'events.ndjson').open()))
    files=initial.copy();versions=[]
    for ix,row in enumerate(edits):
        if row['kind']=='snapshot':
            assert {f:sha(t.encode())for f,t in files.items()}==row['files']
            versions.append((row['revision'],files.copy()))
            continue
        if row['kind']!='request':continue
        req=json.loads(row['request'])
        if req.get('op')!='edit' or json.loads(edits[ix+1]['reply']).get('ok')!=True:continue
        f=req['file']
        if 'text'in req:
            if req['text']==None:del files[f]
            else:files[f]=req['text']
        else:
            start=files[f];ranges=[]
            for a,b in req['replace']:
                assert start.count(a)==1
                i=start.index(a);ranges.append((i,i+len(a),b))
            for l,h,b in sorted(ranges,reverse=True):start=start[:l]+b+start[h:]
            files[f]=start
    assert len(versions)>0
    return initial,versions
def diff(dir):
    initial,versions=restore(dir)
    print('\n'+dir.name,len(versions))
    last=initial
    for name,files in versions:
      for f in sorted(set(files)|set(last)):
        if files.get(f)==last.get(f):continue
        print(f)
        dd=unified_diff(last.get(f,'').splitlines(),files.get(f,'').splitlines(),n=0)
        print('\n'.join(l for l in dd if l.startswith('+') and not l.startswith('+++')))
      last=files
def geometry(f):
    runs=f['runs'];poly=f['shapes'];width=f['width'];height=f['height']
    text=[b for r in runs for b in r['boxes']]
    shapes=[[p['x'],p['y'],p['w'],p['h']]for p in poly if p['w']>0 and p['h']>0]
    boxes=text+shapes
    def gap(a,b):
      x,y,w,h=a;u,v,s,t=b
      return max(x-u-s,u-x-w,y-v-t,v-y-h)
    def padding(t,p):
      x,y,w,h=t;a,b,c,d=p
      return min(x-a,y-b,a+c-x-w,b+d-y-h)
    return {
      'type':min([r['size']for r in runs],default=1e6),
      'margin':min([min(x,y,width-x-w,height-y-h)for x,y,w,h in boxes],default=1e6),
      'hub':min([gap(a,[384,216,512,288])for a in boxes],default=1e6),
      'textGap':min([gap(a,b)for i,a in enumerate(text)for b in text[i+1:]],default=1e6),
      'within':min([max([padding(a,p)for p in shapes],default=-1e6)for a in text],default=1e6),
      'shapeGap':min([gap(a,p)for a in text for p in shapes if padding(a,p)<0],default=1e6)
    }
def review(dir):
    initial,versions=restore(dir)
    out={'name':dir.name,'revisions':len(versions),'first':versions[0][0],'final':versions[-1][0]}
    if not (dir/'review-gpu.json').exists():return out
    gpu=get(dir/'review-gpu.json')
    samples={};mins={};seen=set();rows=0;view=0;failures=[]
    for e in gpu['entries']:
      if e['result'] in seen: continue
      seen.add(e['result'])
      g=json.load(gzip.open(dir/e['result']))
      assert g['revision']==out[e['stage']]
      if g.get('failed'):failures.append([e['stage'],e['group'],'build'])
      if e['stage']=='first' and not gpu['same']:continue
      if g.get('failed'):continue
      sim=g.get('simulation')
      if sim:view+=sim['views']
      obs=g['observed'];fr=obs['frames'];rows+=len(fr)
      if not g['automatic']:failures.append([e['stage'],e['group'],'auto',len(obs['bad']),obs['bad'][0]if obs['bad']else None])
      assert len(fr)==g['steps']
      for i,f in enumerate(fr):
        sign=str([f['runs'],f['shapes']])
        if sign not in samples:samples[sign]=geometry(f)
        for k,v in samples[sign].items():
            if k not in mins or v<mins[k][0]:mins[k]=[v,e['group'],i+1]
    out.update({'frames':rows,'views':view,'minimum':mins,'failures':failures})
    return out
def work():
    args=sys.argv[2:]
    dirs=[p for p in sorted(log.glob('??-*')) if p.is_dir() and (not args or p.name[:2]in args or p.name in args)]
    sel=sys.argv[1]
    if sel=='diff':
        for p in dirs:diff(p)
    else:
        out=[]
        for p in dirs:
            row=review(p);out.append(row)
            print(row['name'],row.get('frames'),row.get('views'),[round(v[0],2)if abs(v[0])<1e5 else None for k,v in row.get('minimum',{}).items()],str(row.get('failures',''))[:136])
        Path('review-'+'-'.join(args)+'.json').write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n')
if __name__=='__main__':work()
