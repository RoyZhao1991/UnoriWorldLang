"""In-memory only. Verify against existing project test tooling."""
import base64,json,sys
from fontTools.ttLib import TTFont
from io import BytesIO
from pathlib import Path
def converted(file):
    raw=file.read_bytes()
    font=TTFont(BytesIO(raw),recalcTimestamp=False)
    result={'chars':sorted(font.getBestCmap()),'tables':[t.format for t in font['cmap'].tables if t.isUnicode()]}
    for name,kind in [('ttf',None),('woff','woff')]:
        out=BytesIO()
        font.flavor=kind
        font.save(out)
        encoded=out.getvalue()
        check=TTFont(BytesIO(encoded),recalcTimestamp=False)
        assert check.getBestCmap()==font.getBestCmap()
        result[name]=base64.b64encode(encoded).decode()
    return result
print(json.dumps({key:converted(Path(sys.argv[1])/('UnoriSans02-'+key+'.woff2')) for key in ('B','C')}))
