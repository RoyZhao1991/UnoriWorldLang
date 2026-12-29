"""Extract exact Unori Sans v0.201 static faces from the project release, offline."""
import hashlib
import json
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile
import sys

from fontTools import __version__, subset
from fontTools.ttLib import TTFont

HERE=Path(__file__).resolve().parent
BASE='https://github.com/RoyZhao1991/unori-sans/releases'
RELEASE='UnoriSans-0.201'
EXPECTED='14a18fd666f3a2e7e3292152b7e543f3c2236e19860fa2b7c1d7bc20f668d4e9'

def sha(data):
    return hashlib.sha256(data).hexdigest()

def glyph(font,name):
    points,ends,flags=font['glyf'][name].getCoordinates(font['glyf'])
    return {'points':[list(p) for p in points],'onCurve':[int(f)&1 for f in flags],
            'contourEnds':list(ends),'metrics':list(font['hmtx'][name])}

def sample(font,chars):
    cmap=font.getBestCmap()
    sub={g:t for lk in font['GSUB'].table.LookupList.Lookup for st in lk.SubTable for g,t in st.mapping.items()}
    items={ch:glyph(font,cmap[ord(ch)]) for ch in chars}
    for ch in '0123456789':
        items[ch+'.tnum']=glyph(font,sub[cmap[ord(ch)]])
    return items

def features(font):
    return {t:[x.FeatureTag for x in font[t].table.FeatureList.FeatureRecord] for t in ('GSUB','GPOS')}

def build(raw,style,weight,chars):
    basename='UnoriSans02-'+style
    out=HERE/(basename+'.woff2')
    family='Unori Sans 02'
    font=TTFont(BytesIO(raw),recalcTimestamp=False)
    assert font['name'].getDebugName(16)==family
    assert font['name'].getDebugName(17)==style
    assert font['OS/2'].usWeightClass==weight
    assert font['name'].getDebugName(5)=='Version 0.201'
    assert 'fvar' not in font
    missing=set(chars)-set(map(chr,font.getBestCmap()))
    if missing:
        raise ValueError('Missing in '+basename+': '+str(sorted(missing)))
    expected=sample(font,chars)
    opts=subset.Options()
    opts.name_IDs=['*']
    opts.name_languages=['*']
    opts.layout_features=['*']
    opts.hinting=True
    opts.notdef_outline=True
    opts.glyph_names=True
    sub=subset.Subsetter(options=opts)
    sub.populate(unicodes=set(map(ord,chars)))
    sub.subset(font)
    font.flavor='woff2'
    font.save(out)
    loaded=TTFont(out)
    original=TTFont(BytesIO(raw))
    for id in (0,1,2,4,5,6,13,14,16,17):
        assert loaded['name'].getDebugName(id)==original['name'].getDebugName(id),id
    assert features(original)==features(loaded)
    assert loaded['head'].unitsPerEm==original['head'].unitsPerEm
    assert loaded['OS/2'].usWeightClass==weight
    assert (loaded['hhea'].ascent,loaded['hhea'].descent)==(original['hhea'].ascent,original['hhea'].descent)
    coverage=''.join(map(chr,sorted(loaded.getBestCmap())))
    assert coverage==chars
    actual=sample(loaded,chars)
    evidence={}
    for key,ref in expected.items():
        assert actual[key]==ref,key
        evidence[key]=[len(ref['contourEnds']),len(ref['points']),*ref['metrics'],
                       sha(json.dumps(ref,separators=(',',':'),sort_keys=True).encode())]
    result=dict(family=family,weight=weight,src=out.name,tool='fonttools '+__version__,
        source=basename+'.ttf',sha256=sha(raw),bytes=out.stat().st_size,coverage=coverage,
        missing='',notice='OFL.txt',postscriptName=loaded['name'].getDebugName(6),
        release=BASE+'/tag/v0.201',archive=BASE+'/download/v0.201/'+RELEASE+'.zip',
        archiveSha256=EXPECTED,version=loaded['name'].getDebugName(5),
        woff2Sha256=sha(out.read_bytes()),unitsPerEm=loaded['head'].unitsPerEm,
        hhea=[loaded['hhea'].ascent,loaded['hhea'].descent],features=features(loaded),
        sourceCodepoints=len(original.getBestCmap()),codepoints=len(coverage),
        glyphFields=['contours','points','advance','lsb','sourceAndSubsetOutlineAndMetricsSHA256'],
        glyphs=evidence)
    out.with_suffix('.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(out.name,len(coverage),result['bytes'],result['woff2Sha256'])

if __name__=='__main__':
    if not __debug__:
        raise RuntimeError('Run Python without -O to require all checks')
    if len(sys.argv) not in (2,3):
        raise SystemExit('rebuild.py UnoriSans-0.201.zip [directory-with-repertoire.txt]')
    archive=Path(sys.argv[1])
    if len(sys.argv)==3:
        HERE=Path(sys.argv[2]).resolve()
    chars=(HERE/'repertoire.txt').read_text(encoding='utf8').rstrip('\r\n')
    if sha(archive.read_bytes())!=EXPECTED:
        raise ValueError('Not the published v0.201 release')
    with ZipFile(archive) as package:
        def read(name):
            return package.read(RELEASE+'/'+name)
        checks={f:h for h,f in (r.split() for r in read('SHA256SUMS.txt').decode().splitlines())}
        for style,weight in [('B',500),('C',550)]:
            name='UnoriSans02-'+style+'.ttf'
            body=read(name)
            assert sha(body)==checks[name]
            build(body,style,weight,chars)
        for name in ['NOTICE.txt','OFL.txt','OFL-manrope.txt','OFL-notosanssc.txt','OFL-plangothic.txt']:
            (HERE/name).write_bytes(read(name))
