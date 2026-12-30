"""Build the offline authoring kit from the checked-in public snapshot."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

root = Path(__file__).resolve().parents[1]
dest = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else root / 'releases'
dest.mkdir(exist_ok=True, parents=True)
package = json.loads((root / 'package.json').read_bytes())
version = package['version']
name = 'WorldLang-' + version + '-SDK'
out = dest / (name + '.zip')
stamp = (2026, 12, 30, 15, 32, 31)
engine = 'a7e98f4bfd03fe55bb4ff70d1fb162c2ff0784d1'
include = [
    'src', 'runtime', 'lib', 'verify', 'docs', 'examples', 'wl.mjs',
    'LICENSE', 'LICENSE-EXCEPTION', 'NOTICE', 'TRADEMARKS.md',
    'toolkits/assets', 'toolkits/fonts', 'toolkits/host', 'toolkits/materials',
    'toolkits/water', 'toolkits/ledger', 'toolkits/gnm', '.agents/skills/worldlang-story',
    'acceptance'
]
tracked = subprocess.check_output(
    ['git', 'ls-files', '-z', '--', *include], cwd=root
).decode('utf-8').split('\0')
inputs = {}
for rel in sorted(filter(None, tracked)):
    p = root / rel
    if p.is_symlink() or not p.is_file() or 'node_modules' in p.parts:
        raise ValueError(rel)
    inputs[rel] = p.read_bytes()
for path in ('wl.mjs', 'src/compile.mjs', 'lib/rt.wl', 'runtime/host.js',
             'verify/index.mjs', 'examples/equation-orbit/main.wl', 'LICENSE'):
    if path not in inputs:
        raise ValueError('Missing ' + path)
# Only include commands whose entry points ship with the authoring kit.
package['scripts'] = {k: v for k, v in package['scripts'].items()
                      if not k.startswith('test') and k != 'bench'}
package['scripts']['test'] = 'npm run verify'
inputs['package.json'] = (json.dumps(package, ensure_ascii=False, indent=2) + '\n').encode()
inputs['README.md'] = (root / 'releases/SDK.md').read_bytes()
inputs['RELEASE.md'] = (root / 'releases/README.md').read_bytes()
manifest = {
    'version': version, 'engine': engine,
    'files': {k: {'bytes': len(v), 'sha256': hashlib.sha256(v).hexdigest()}
              for k, v in sorted(inputs.items())}
}
inputs['manifest.json'] = (json.dumps(manifest, indent=2, ensure_ascii=False) + '\n').encode()
with ZipFile(out, 'w') as archive:
    for key, data in sorted(inputs.items()):
        item = ZipInfo(name + '/' + key, stamp)
        item.create_system = 3
        item.external_attr = (0o100755 if key == 'wl.mjs' else 0o100644) << 16
        archive.writestr(item, data, compress_type=ZIP_DEFLATED, compresslevel=9)
with ZipFile(out) as archive:
    if archive.testzip():
        raise ValueError('Invalid ZIP')
    for key, info in manifest['files'].items():
        if hashlib.sha256(archive.read(name + '/' + key)).hexdigest() != info['sha256']:
            raise ValueError('Bad digest for ' + key)
digest = hashlib.sha256(out.read_bytes()).hexdigest()
out.with_suffix('.zip.sha256').write_text(digest + '  ' + out.name + '\n', encoding='ascii')
print(out.name, digest, out.stat().st_size, len(inputs), 'files')
