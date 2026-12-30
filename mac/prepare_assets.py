from pathlib import Path
import sys,shutil
from importlib.metadata import distributions

Path('Licenses').mkdir(exist_ok=True)
import ssl
ssl_dir=Path(ssl.__file__).parent
Path('ssl_resources').mkdir(exist_ok=True)
# This build of Python has trust resources adjacent to ssl.py. Keep both
# unchanged outside py2app's zip so the bundled interpreter can read them.
if (ssl_dir/'codex-rejected-cas.pem').exists():
    for name in ('ssl.py','codex-rejected-cas.pem'):
        shutil.copyfile(ssl_dir/name,Path('ssl_resources')/name)
shutil.copyfile(Path(sys.base_prefix)/'lib/python3.12/LICENSE.txt','Licenses/CPython.txt')
requirements=[]
for d in distributions():
    if d.name.lower() in ('websockets','pip','pyinstaller','pyinstaller-hooks-contrib'):
        continue
    requirements.append(f'{d.name}=={d.version}')
    for i,f in enumerate(d.files or []):
        if any(s in f.name.lower() for s in ('license','copying')):
            shutil.copyfile(d.locate_file(f),Path('Licenses')/f'{d.name}-{i}.txt')
Path('requirements.txt').write_text('\n'.join(sorted(requirements))+'\n')
shutil.copytree('../ui/dist','web',dirs_exist_ok=True)
assert not any(p.is_symlink() for p in Path('web').rglob('*'))
