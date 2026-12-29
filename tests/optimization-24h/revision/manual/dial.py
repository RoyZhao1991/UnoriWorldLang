# Reconstruct the independent dial components only when an SVG compound path
# consists solely of the three straight, axis-aligned drawing commands below.
# No evaluator edits, rasterization, or execution of any submission.
from details import *
def segments(path):
    tokens=re.findall(r'[Mhv]|-?\d+(?:\.\d+)?',path)
    assert ''.join(tokens)==re.sub(r'[\s,]','',path)
    p=iter(tokens)
    out=[]
    for cmd in p:
        if cmd=='M':x=float(next(p));y=float(next(p));continue
        assert cmd in {'h','v'}
        d=float(next(p))
        assert d>0
        out.append([x,y,d if cmd=='h'else 0,d if cmd=='v'else 0])
        if cmd=='h':x+=d
        else:y+=d
    return out
def projection(files):
    if 'index.html'not in files:return None
    html=files['index.html']
    elements=re.findall(r'<path\b[^>]*\bd="([^"]+)"',html)
    assert len(elements)==1
    assert not re.search(r'transform\s*(?:=|:)|viewBox\s*=',html)
    assert 'stroke="currentColor"'in html
    assert not re.search(r'stroke-(?:opacity|width)|stroke-dasharray|opacity\s*[:=]|mask\s*[:=]',html)
    assert not re.search(r'setAttribute\([\x27"]d[\x27"]',html)
    lines=segments(elements[0])
    lo=[min(r[j] for r in lines)for j in [0,1]]
    size=[max(r[j]+r[j+2]for r in lines)-lo[j]for j in [0,1]]
    return {'origin':lo,'size':size,'parts':len(lines),'lines':[[x-lo[0],y-lo[1],w,h]for x,y,w,h in lines]}
def assess(frame,pr):
    s=frame['shapes'];runs=frame['runs']
    if pr:
        b=[p for p in s if p['tag']=='path']
        assert len(b)==1
        x,y,w,h=[b[0][k]for k in ['x','y','w','h']]
        assert [w,h]==pr['size']
        lines=[[x+a,y+b,c,d]for a,b,c,d in pr['lines']]
    else:
        lines=[[p[k]for k in ['x','y','w','h']]for p in s if p['tag']in {'line','path'}]
    assert len(lines)==4
    axis=[l for l in lines if l[2]>l[3]]
    assert len(axis)==1
    left,y,w,h=axis[0]
    assert abs(w-200)<=1 and h<=5
    center=y+h/2
    ticks=sorted(l for l in lines if l[3]>l[2])
    assert len(ticks)==3
    for i,(x,y,w,h)in enumerate(ticks):
        assert w<=5 and h>=3 and y<=center<=y+h and abs(x+w/2-left-100*i)<=1
    circles=[p for p in s if p['round'] and abs(p['w']-8)<=1 and abs(p['h']-8)<=1]
    assert len(circles)==1
    c=circles[0]
    d=f32(frame['state'][8]-frame['state'][0]);err=abs(c['x']+c['w']/2-left-(1+d)*100)
    assert err<=1 and abs(c['y']+c['h']/2-center)<=1
    assert ticks[1][3]>c['h']
    labels=[r for r in runs if fmt(r['s']) in {'-1','0','1'}]
    assert [fmt(r['s'])for r in labels]==['-1','0','1']
    for i,r in enumerate(labels):
        x,y,w,h=r['boxes'][0];assert abs(x+w/2-left-i*100)<2 and y>center+4
    full=fmt(''.join(r['s']for r in runs))
    measurement=float(re.search(r'角差[=：:]?([-+]?\d+\.\d{3})rad',full).group(1))
    assert abs(measurement-d)<=.0005002
    return d,err
def main():
    report={}
    for p in sorted(log.glob('16-*')):
        if not p.is_dir():continue
        base,versions=restore(p)
        pr=projection(versions[-1][1]);print(p.name,pr)
        if not (p/'review-gpu.json').exists():continue
        summary={}
        for group,frames in readframes(p):
            rows=[assess(f,pr)for f in frames]
            summary[group]={'frames':len(rows),'maxErrorPx':max(r[1]for r in rows),'negativeZeroPositive':[sum((r[0]>0)-(r[0]<0)==n for r in rows)for n in [-1,0,1]]}
        report[p.name]={'projection':pr,'summary':summary}
        print(summary)
    if report:Path('dial.json').write_text(json.dumps(report,indent=2)+'\n')
if __name__=='__main__':main()
