# Collect the local, read-only assessment. Preserve the observer results,
# including the negative result that is independently adjudicated below.
from details import *
from collections import Counter
from cross import compare
from dial import assess,projection
def run():
    data=[]; pairs={}; gates={}
    for i in range(7,17):
        tag=f'{i:02d}'
        for arm in ('W0','W1','T'):
            p=log/(tag+'-'+arm)
            r=review(p)
            assert r['frames']>0
            assert r['views']==r['frames']*(0 if arm=='T' else 5)
            levels=get(p/'review-gpu.json')
            current=[]
            for entry in levels['entries']:
                raw=p/entry['result']
                g=json.load(gzip.open(raw))
                assert g['revision']==r[entry['stage']]
                assert g['version']==get(src/'trial-lock.json')['version']
                if not g.get('failed'):
                    if arm!='T':
                        assert g['simulation']['bad']==[]
                    assert g['observed']['device']['adapter']['isFallbackAdapter']==False
                    assert g.get('render',{}).get('bad',[])==[]
                    if p.name=='16-T':
                        assert not g['automatic']
                        assert len(g['observed']['bad'])==g['steps']
                        assert all(x['errors']==['dial cursor','dial ticks'] for x in g['observed']['bad'])
                    else: assert g['automatic']
                else:
                    assert p.name=='08-W1' and entry['stage']=='first'
                current.append({'stage':entry['stage'],'group':entry['group'],'file':entry['result'],'sha256':sha(raw.read_bytes()),'automatic':g.get('automatic',False)})
            assert len(current)==6
            r['automatic']={stage:all(e['automatic']for e in current if e['stage']==stage)for stage in ('first','final')}
            r['minimum']={k:(v if v[0]<1e5 else None) for k,v in r['minimum'].items()}
            gates[p.name]=current
            data.append(r)
        pairs[tag]=compare(tag)
        assert all(not s['differences']for s in pairs[tag].values())
    for tag in ('13','14','15','16'):
        for arm in ('W0','W1','T'):
            name=tag+'-'+arm;p=log/name
            if tag=='16':
                s=get('dial.json')[name]
                pr=projection(restore(p)[1][-1][1])
                assert s['projection']==pr
                for group,frames in readframes(p):
                    rows=[assess(f,pr)for f in frames]
                    assert s['summary'][group]['maxErrorPx']==max(r[1] for r in rows)
            else:
                s=get('detail'+tag+'.json')[name]
                for group,frames in readframes(p):
                    assert s[group]==globals()['check'+tag](frames)
    total={arm:sum(d['frames']for d in data if d['name'].endswith(arm))for arm in ['W0','W1','T']}
    areas={k:min(d['minimum'][k][0]for d in data)for k in ('type','margin','hub','textGap','within')}
    assert areas['type']>=14 and areas['margin']>=8 and all(v>=0 for v in areas.values())
    maxima={k:max(a[k]for g in pairs.values()for v in g.values()for a in v['errors'].values()) for k in ('theta','slope','residual','iterations')}
    report={'steps':total,'viewProbes':sum(d['views']for d in data),'minimum':areas,'maximum':maxima,
        'automaticFailures':{k:[d['name']for d in data if not d['automatic'][k]]for k in ('first','final')},
        'independentDialReview':'16-T: four valid segments in a single path; original automatic failures retained',
        'submissionVisualReview':'Source, run and shape geometry only. No font glyph or final composite pixel claim.',
        'entries':len(data)}
    for f,v in [('summary',report),('geometry',data),('cross',pairs),('observer-digests',gates)]:
        Path(f+'.json').write_text(json.dumps(v,indent=2,ensure_ascii=False)+'\n')
    print(report)
if __name__=='__main__':run()
