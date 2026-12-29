"""Summarise paired trials without dropping outliers. No wall/single-call mixing."""
from pathlib import Path
from statistics import median
from math import ceil
import hashlib, json,sys,gzip
d=Path(sys.argv[1] if len(sys.argv)>1 else 'performance')
manifest=json.loads((d/'manifest.json').read_text())
def read(name):
 p=d/(name+'.json')
 raw=p.read_bytes() if p.exists() else gzip.decompress(p.with_suffix('.json.gz').read_bytes())
 rec=next(r for r in manifest['runs'] if r['name']==name)
 assert rec['status']==0 and hashlib.sha256(raw).hexdigest()==rec['sha']
 return json.loads(raw)
def q(v,p): return sorted(v)[ceil(len(v)*p)-1]
def stats(xs): return [median(xs),q(xs,.95),q(xs,.99)]
def bypair(x,y): return [a/b for a,b in zip(x,y)]
def addrow(rows,name,v,label):
 if v not in rows: rows[v]={}
 rows[v][name]=label
def summarize(series):
 x,y=series
 assert len(x)==len(y)
 return {'ratio':sum(x)/sum(y),'paired':median(bypair(x,y)),
         'wins':sum(a>b for a,b in zip(x,y)),'n':len(x),
         'q':list(map(stats,series))}
def aggregate(cases,idx):
 series=[[],[]]
 for t in cases:
  for j in (0,1):
   series[j].extend(u*1e6/t['count'] for u in t[idx][j])
 return summarize(series)
def merge_ticks(cases):
 if not all(t.get('calls') for t in cases):return None
 out=[]
 for j in (0,1):
  xs=[]
  for t in cases:
   for delay,count in t['calls'][j]['bins']: xs.extend([delay]*count)
  out.append(stats(xs))
 return out
def phase(name,runs):
 rows={};build={}
 for heading in runs:
  data=read(heading)
  for item in data['cases']:
   label=item['label']
   a,b=item['builds']
   assert a['stateBytes']==b['stateBytes'] and a['memory']==b['memory']
   assert a['srcSha']==b['srcSha']
   desc={'equalCode':a['standardSha']==b['standardSha'],'baseBytes':a['standardBytes'],
     'deltaBytes':b['standardBytes']-a['standardBytes'],
     'stateBytes':b['stateBytes'],'wasmPages':b['memory']//65536,
     'deltaRelationWords':b['relationWords']+len(b['cohorts'])-a['relationWords']-len(a['cohorts']),
     'cohorts':b['cohorts']}
   if label in build:assert build[label]==desc
   build[label]=desc
   for t in item['trials']:
    key=label+' '+json.dumps(t['controls'],separators=(',',':'))
    rows.setdefault(key,[]).append(t)
 result={}
 print(name,'runs',len(runs),'programs',len(build),'rows',len(rows))
 for key,inputs in rows.items():
  assert len(inputs)==len(runs)
  assert all(t['stateSha']==inputs[0]['stateSha'] and t['finalSha']==inputs[0]['finalSha'] for t in inputs)
  assert all(t['start'][0]==t['start'][1] and t['end'][0]==t['end'][1] for t in inputs)
  assert all(t['count']==inputs[0]['count'] for t in inputs)
  start,end=inputs[0]['start'][0],inputs[0]['end'][0]
  summed=sum(y-x for x,y in zip(start,end))
  nInputs=inputs[0]['count']*len(inputs[0]['raw'][0])
  assert summed>=0 and nInputs>0
  wall=aggregate(inputs,'raw');cpu=aggregate(inputs,'cpu')
  dirs=[{'wall':aggregate([t],'raw'),'cpu':aggregate([t],'cpu'),'tick':merge_ticks([t])} for t in inputs]
  singles=merge_ticks(inputs)
  reversals=[]
  for metric in ('wall','cpu','tick'):
   if metric=='tick' and not singles:continue
   for j,percentile in enumerate(['median','P95','P99']):
    qs=[t[metric] if metric=='tick' else t[metric]['q'] for t in dirs]
    if all(q[1][j]>q[0][j] for q in qs): reversals.append(metric+'.'+percentile)
  result[key]={'stepsPerBatch':inputs[0]['count'],'relationMissesPerTick':summed/nInputs,
    'wall':wall,'cpu':cpu,'tick':singles,'repeatedRegressions':reversals,'byDirection':dirs}
  symbol='=' if build[key.split(' ')[0]]['equalCode'] else '+' if build[key.split(' ')[0]]['cohorts'] else '-'
  a,b=wall['q']
  print(symbol,key,'ns %.2f/%.2f'%(a[0],b[0]),'throughput %.4f'%wall['ratio'],
    'paired '+','.join('%.4f'%t['wall']['paired'] for t in dirs),'CPU %.4f'%cpu['paired'],
    'P99 avg %.4f'%(a[2]/b[2]),
    ('P99 call %d/%d'%(singles[0][2],singles[1][2])) if singles else '',
    ','.join(reversals))
 return {'runs':runs,'build':build,'rows':result}
def cold():
 result={}
 for item in read('cold')['cases']:
  xs,ys=item['raw'];label=item['label'];n=len(xs)
  assert len(ys)==n and len(set(a['stateSha'] for a in xs+ys))==1
  assert len(set(a['memory'] for a in xs+ys))==1
  row={}
  for k in ['import','compile','wasm','init','tick','ready','elapsed','peakRssKiB']:
   series=[[r[k] for r in arr] for arr in [xs,ys]]
   row[k]={'median':[median(s) for s in series],'maximum':[max(s) for s in series],
           'pairedMedian':median(bypair(*series)),'n':n}
  result[label]=row
  print('cold',label,'ready, compile, tick, peakKiB, process',
    ['%.4f/%.4f'%tuple(row[k]['median']) for k in ['ready','compile','tick','peakRssKiB','elapsed']])
 return result
out={'timeUnits':'wall and CPU are ns per tick from batches, tick is rounded ns per instrumented call, cold phases are ms except peakRssKiB',
 'quantiles':['median','P95','P99'],'active':{}}
complete=[r['name'] for r in manifest['runs'] if r.get('status')==0]
for label in ['combined','guard','projection','sustained','ablation']:
 heads=[s for s in complete if s.startswith(label+'-')]
 if heads:out['active'][label]=phase(label,heads)
if 'cold' in complete:out['cold']=cold()
(d/'summary.json').write_text(json.dumps(out,separators=(',',':'))+'\n')
