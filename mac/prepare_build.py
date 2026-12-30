import importlib.util
from pathlib import Path
f=Path(importlib.util.find_spec("py2app").origin).parent/"build_app.py"
assert Path(".venv").resolve() in f.resolve().parents
text=f.read_text()
target='            self.copy_file(zlib.__file__, os.path.dirname(arcdir))'
if target in text and "if hasattr(zlib," not in text:
    f.write_text(text.replace(target,'            if hasattr(zlib, "__file__"):\n    '+target))
