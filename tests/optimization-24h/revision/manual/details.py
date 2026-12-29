from audit import *
from collections import Counter
import struct
from functools import lru_cache
f32=lambda x:struct.unpack('f',struct.pack('f',x))[0]
def fmt(s):return re.sub(r'\s+','',s).replace('−','-')
def tagged(s,marks):
    j=0
    for m in marks:
        q=s.find(m,j)
        if q<0:return False
        j=q+len(m)
    return True
def readframes(d):
    seen=set()
    for group in ['directed','boundary','mixed']:
        rec=get(d/'review-gpu.json')
        e=next(e for e in rec['entries']if e['stage']=='final'and e['group']==group)
        g=json.load(gzip.open(d/e['result']))
        assert g['revision']==restore(d)[1][-1][0]
        yield group,g['observed']['frames']
def check13(frames):
    hist=[];counts=Counter()
    for f in frames:
        live,k=f['state'][4],f['state'][6]
        if f['key']=='KeyX':hist.clear();counts['clear']+=1
        if live:hist=(hist+[0 if k<.5 else 1 if k<.75 else 2])[-60:]
        labels=[]
        rows=[p for p in f['shapes'] if 0<p['h']<30 and 0<=p['w']<=180]
        yy=sorted({p['y']for p in rows})
        assert len(yy)==3
        for i,y in enumerate(yy):
            level=[p for p in rows if p['y']==y]
            assert level[0]['w']==180 and 1<=len(level)<=2
            width=0 if len(level)==1 else level[1]['w']
            assert width==3*hist.count(i)
            if width:
                assert level[1]['x']==level[0]['x']and level[1]['fill']!=level[0]['fill']
            words=''.join(fmt(r['s']) for r in f['runs'] if any(a[0]>900 and abs(a[1]+a[3]/2-y-level[0]['h']/2)<10 for a in r['boxes']))
            assert words=='低中高'[i]+str(hist.count(i)),(words,i)
            counts['empty'if not width else'full'if width==180 else'partial']+=1
    return dict(counts)
def check14(frames):
    counts=Counter();en=False
    for f in frames:
        if f['key']=='KeyE':en=not en;counts['switch']+=1
        live,k,law=f['state'][4],f['state'][6],f['state'][7]
        s=fmt(''.join(r['s']for r in f['runs']))
        if en:
            assert tagged(s,['Quintic'if law else'Cubic','Running'if live else'Paused','k=','θ=','rad','MLaw','↑↓Stiffness','SpacePlay/Pause','0Reset','E中文']),s
            assert not re.search('[\u4e00-\u9fff]',s.replace('E中文','')),s
        else:
            assert tagged(s,['五次'if law else'三次','运行'if live else'暂停','k=','θ=','rad','M切换规律','↑↓','刚度','空格暂停或继续','0','复位' if '复位'in s else'重置规律和刚度','EEN']),s
            assert not re.search('Quintic|Cubic|Running|Paused|Play|Pause|Law|English',s)
        counts['en'if en else'zh']+=1
    return dict(counts)
def check15(frames):
    visible=True;counts=Counter()
    for f in frames:
        if f['key']=='KeyU':
            visible=not visible
            counts['show'if visible else'hide']+=1
        s=fmt(''.join(r['s'] for r in f['runs']))
        if visible:assert 'U隐藏面板'in s and 'U恢复面板'not in s
        else:
            assert s=='U恢复面板'and len(f['runs'])==1
            assert len(f['shapes'])==1
            b=f['shapes'][0];counts['hidden']+=1
            assert 0<b['w']<=180 and 0<b['h']<=72
            assert len(f['runs'][0]['boxes'])==1
            x,y,w,h=f['runs'][0]['boxes'][0]
            assert b['x']<=x and b['y']<=y and b['x']+b['w']>=x+w and b['y']+b['h']>=y+h
            if f['key']:counts['hiddenKeys']+=1
        if f['key']=='KeyU'and visible:
            k,angle=f['state'][6],f['state'][8]
            for label,v in [('k=',k),('θ=',angle)]:
                n=float(re.search(label+r'([+-]?\d+\.\d{3})',s).group(1))
                assert abs(n-v)<=.0005002
    return dict(counts)
if __name__=='__main__':
    for tag in sys.argv[1:]:
        results={}
        for p in sorted(log.glob(tag+'-*')):
            if not p.is_dir() or not (p/'review-gpu.json').exists():continue
            results[p.name]={}
            for group,frames in readframes(p):
                r=globals()['check'+tag](frames)
                results[p.name][group]=r
            print(p.name,results[p.name]['directed'])
        if results: Path('detail'+tag+'.json').write_text(json.dumps(results,indent=2)+'\n')
