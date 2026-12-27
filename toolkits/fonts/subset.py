"""Offline WOFF2 subset for a declared repertoire. Keep the original license next to it."""
import argparse
import hashlib
import json
from pathlib import Path
from fontTools import __version__, subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('font', type=Path)
    cli.add_argument('output', type=Path)
    cli.add_argument('--text', type=Path, required=True, action='append', help='source, script or extra text, UTF-8')
    cli.add_argument('--weight', type=int, default=400)
    cli.add_argument('--family', required=True)
    cli.add_argument('--license', type=Path, required=True)
    cli.add_argument('--extra', default='')
    args = cli.parse_args()
    if args.output.suffix != '.woff2' or args.output.resolve() == args.font.resolve():
        cli.error('choose a distinct .woff2 file')
    notice = args.license.read_text(encoding='utf8')
    if not notice.strip():
        cli.error('missing distribution terms')
    requested = set(range(32,127))
    for path in args.text:
        requested.update(ord(c) for c in path.read_text(encoding='utf8') if c.isprintable())
    requested.update(map(ord,args.extra))
    font = TTFont(args.font, recalcTimestamp=False)
    if 'fvar' in font:
        limits = {axis.axisTag:axis.defaultValue for axis in font['fvar'].axes}
        if 'wght' in limits:
            limits['wght'] = args.weight
        instantiateVariableFont(font, limits, inplace=True, optimize=True)
    options = subset.Options()
    options.name_IDs = ['*']
    options.layout_features = ['*']
    options.hinting = True
    options.notdef_outline = True
    sub = subset.Subsetter(options=options)
    sub.populate(unicodes=requested)
    sub.subset(font)
    # Give derivatives their own family, retaining copyright and licensing records.
    for item in list(font['name'].names):
        if item.nameID in [1,2,3,4,6,16,17,21,22,25]:
            font['name'].names.remove(item)
    family = args.family
    style = 'Bold' if args.weight>=650 else 'Regular'
    postscript = ''.join(c for c in family if c.isalnum() and c.isascii())+'-'+style
    for nameID,value in [(1,family),(2,style),(3,postscript),(4,family+' '+style),(6,postscript)]:
        font['name'].setName(value,nameID,3,1,0x409)
    font.flavor = 'woff2'
    args.output.parent.mkdir(exist_ok=True,parents=True)
    font.save(args.output)
    loaded = TTFont(args.output)
    chars = sorted(loaded.getBestCmap().keys())
    result = dict(family=family,weight=args.weight,src=args.output.name,tool='fonttools '+__version__,
                  source=args.font.name,sha256=hashlib.sha256(args.font.read_bytes()).hexdigest(),
                  bytes=args.output.stat().st_size,coverage=''.join(map(chr,chars)),
                  missing=''.join(map(chr,sorted(requested-set(chars)))),notice=args.license.name)
    args.output.with_suffix('.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(f"{args.output}: {result['bytes']} bytes, {len(chars)} codepoints, missing {result['missing']!r}")
if __name__ == '__main__':
    main()
