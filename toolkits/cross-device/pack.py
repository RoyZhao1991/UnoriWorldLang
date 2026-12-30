"""Package the verified local kit. No downloads or source checkout changes."""
from hashlib import sha256
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo
import json

here = Path(__file__).resolve().parent
version = json.loads((here / 'package.json').read_text(encoding='utf-8'))['version']
name = 'WorldLang-' + version
source = here / 'build' / name
manifest = json.loads((source / 'manifest.json').read_text(encoding='utf-8'))
if manifest['version'] != version:
    raise ValueError('Wrong kit version')
dest = here.parent.parent / 'releases'
dest.mkdir(exist_ok=True)
output = dest / (name + '.zip')
with ZipFile(output, 'w', compression=ZIP_DEFLATED, compresslevel=9) as archive:
    for rel in sorted(list(manifest['files']) + ['manifest.json']):
        data = (source / rel).read_bytes()
        if rel != 'manifest.json' and sha256(data).hexdigest() != manifest['files'][rel]['sha256']:
            raise ValueError('Unverified output ' + rel)
        info = ZipInfo(name + '/' + rel, (2026, 12, 30, 15, 32, 31))
        info.external_attr = 0o100644 << 16
        archive.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=9)
with ZipFile(output) as archive:
    if archive.testzip():
        raise ValueError('Bad ZIP')
digest = sha256(output.read_bytes()).hexdigest()
output.with_suffix('.zip.sha256').write_text(digest + '  ' + output.name + '\n', encoding='ascii')
print(output.name, digest, output.stat().st_size)
