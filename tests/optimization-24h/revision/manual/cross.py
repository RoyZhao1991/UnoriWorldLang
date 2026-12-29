from details import *
from itertools import combinations
def solution(phase,k,fifth):
    q=phase/math.pi
    u=q-2*math.floor((q+1)/2)
    n=5 if fifth else 3
    y=(1+k)*abs(u)
    # Monotone nonnegative branch. f'' >= 0, f' >= 1.
    # Start at right endpoint and stay above the root.
    x=1.
    for i in range(12):
        f=x+k*x**n-y
        if abs(f)<1e-15:break
        x-=f/(1+n*k*x**(n-1))
    assert 0<=x<=1 and abs(x+k*x**n-y)<1e-13
    return phase+math.pi*(math.copysign(x,u)-u),1+n*k*x**(n-1)
def compare(tag):
    rows=[];cases=['W0','W1','T'];stations=[log/(tag+'-'+k)for k in cases]
    if not all((p/'review-gpu.json').exists() for p in stations):return None
    results={};tot=0
    groups=[dict(readframes(p))for p in stations]
    for group,trial in groups[0].items():
        acc=[{'theta':0,'slope':0,'residual':0,'iterations':0}for p in stations]
        diffs=Counter()
        count=len(trial);tot+=count
        assert all(len(s[group])==count for s in groups)
        bypass=False
        for i in range(count):
            frames=[s[group][i]for s in groups]
            assert all(f['key']==frames[0]['key'] for f in frames)
            if tag=='11'and frames[0]['key']=='KeyB':bypass=not bypass
            for j,f in enumerate(frames):
                t,y,z,light,live,direction,k,fifth,theta,slope,residual,status,steps=f['state']
                a,s=solution(t,0 if bypass else k,fifth)
                assert abs(theta-a)<4e-6 and abs(slope-s)<8e-6
                assert abs(residual)<=5e-7 and status==0 and int(steps)==steps and 0<=steps<=8
                for k,v in zip(acc[j],[abs(theta-a),abs(slope-s),abs(residual),steps]):
                    acc[j][k]=max(acc[j][k],v)
                assert f['samples']==4 and f['hdrFormat']=='rg11b10ufloat' and f['canvasFormat']=='bgra8unorm'
            for a,b in combinations(range(3),2):
                for k in ('state','hdr','rgba'):
                    if frames[a][k]!=frames[b][k]:diffs[cases[a]+'/'+cases[b]+'.'+k]+=1
        results[group]={'rows':count,'errors':dict(zip(cases,acc)),'differences':dict(diffs)}
    print(tag,tot,'max',*[float(f"{max(r[k] for item in results.values() for r in item['errors'].values()):.5g}")for k in acc[0]],'diff',sum(sum(item['differences'].values()) for item in results.values()))
    return results
if __name__=='__main__':
    each={tag:compare(tag)for tag in sys.argv[1:]}
    Path('cross-'+'-'.join(sys.argv[1:])+'.json').write_text(json.dumps(each,indent=2)+'\n')
