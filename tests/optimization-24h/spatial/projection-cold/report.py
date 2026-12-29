"""Pair each fresh process with its three neighbours; do not discard outliers."""
import collections
import hashlib
import json
import math
import statistics
import sys
from pathlib import Path
median=statistics.median
path=Path(sys.argv[1])
plan=json.loads((path/'plan.json').read_text())
samples=(path/'samples.jsonl').read_bytes()
assert plan['digest']==hashlib.sha256(samples).hexdigest()
rows=[json.loads(s) for s in samples.splitlines()]
assert len(rows)==plan['samples'] and all(r['ordinal']==i for i,r in enumerate(rows))
assert len({r['flags'] for r in rows})==1
assert len({r['version'] for r in rows})==1
assert {r['cacheDir'] for r in rows}=={None}
ARMS='ABCD'
PAIRS=('AD','AB','DB','AC','DC','BC')
def bucket(xs):
 return {'median':median(xs),'min':min(xs),'max':max(xs)}
def ratio(v):
 return round(median(v),5)
def panel(ordered,fn):
 values={arm:[fn(row[arm]) for row in ordered] for arm in ARMS}
 out={'raw':{arm:bucket(x) for arm,x in values.items()}}
 if not all(all(v>0 for v in seq) for seq in values.values()):return out
 k=len(ordered)//2
 for a,b in PAIRS:
  seq=[u/v for u,v in zip(values[a],values[b])]
  out[a+b]={**bucket(seq),'halves':[ratio(seq[:k]),ratio(seq[k:])],
     'wins':sum(x>1 for x in seq),
     'secondPosition':[ratio([x for r,x in zip(ordered,seq) if r[b]['position']==idx]) for idx in range(4)],
     'secondBefore':ratio([x for r,x in zip(ordered,seq) if r[b]['position']<r[a]['position']]),
     'secondAfter':ratio([x for r,x in zip(ordered,seq) if r[b]['position']>r[a]['position']])}
 return out

def allMetrics(row):
 m={}
 for block in ['wall','thread','compiler','resource']:
  for k,v in row[block].items():
   if isinstance(v,(float,int)):m[block+'.'+k]=v
 m['elapsed']=row['elapsedMs']
 return m

out={}
for label in plan['labels']:
 matches=[row for row in rows if row['label']==label]
 blocks=collections.defaultdict(dict)
 for row in matches:
  assert plan['packets'][label]==row['sha']['stdin']
  assert row['arm'] not in blocks[row['block']]
  blocks[row['block']][row['arm']]=row
 ordered=[r for _,r in sorted(blocks.items())]
 assert len(ordered)==max(1,plan['blocks'])
 assert all(set(row)==set(ARMS) for row in ordered)
 assert all(len({row[arm]['sha']['state'] for arm in ARMS})==1 for row in ordered)
 assert all(len({row[arm]['sha']['wgsl'] for arm in ARMS})==1 for row in ordered)
 by={a:r for a,r in ordered[0].items()}
 assert all(all(row[a]['sha']==by[a]['sha'] for a in ARMS) for row in ordered)
 descriptor={a:{k:by[a][k] for k in ['size','sha','structure','ir']} for a in ARMS}
 d=out[label]={'program':descriptor}
 d['sameWasm']=len({by[a]['sha']['wasm'] for a in ARMS})==1
 d['sameStandard']=len({by[a]['sha']['standard'] for a in ARMS})==1
 print(label,'full',d['sameWasm'],'standard',d['sameStandard'],'reused',
       [len(by[a]['structure']['projections']) for a in ARMS])
 if plan['mode']=='functional':continue
 for arm in ARMS:
  freq=collections.Counter(row[arm]['position'] for row in ordered)
  assert [freq[j] for j in range(4)]==[len(ordered)//4]*4
 pairs=collections.Counter()
 for row in ordered:
  pattern=''.join(a for a in sorted(ARMS,key=lambda a:row[a]['position']))
  pairs.update(pattern[k:k+2] for k in range(3))
 assert len(pairs)==12 and all(count==len(ordered)//4 for count in pairs.values())
 metrics=allMetrics(by['A'])
 for a in ARMS:assert metrics.keys()==allMetrics(by[a]).keys()
 d['metrics']={name:panel(ordered,lambda row:allMetrics(row)[name]) for name in metrics}
 for name in ['wall.ready','thread.compile','compiler.lower','compiler.optimize','resource.peakRssKiB']:
  if name not in metrics:continue
  p=d['metrics'][name]
  print(' ',name,'ABCD',','.join('%.2f'%p['raw'][a]['median'] for a in ARMS),
    ' '.join(key+'=%.3f'%p[key]['median'] for key in PAIRS if key in p))
(path/'summary.json').write_text(json.dumps(out,separators=(',',':'))+'\n')
