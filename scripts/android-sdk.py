"""Install pinned Android command-line tools from Google's signed HTTPS repository.

Run in the build container; downloaded archives stay in ignored .android-build.
The official repository checksum is checked before extraction.
"""
from pathlib import Path
import hashlib, json, urllib.request, xml.etree.ElementTree as ET, zipfile, shutil

base=Path('.android-build');base.mkdir(exist_ok=True)
sdk=base/'sdk';sdk.mkdir(exist_ok=True)
root=ET.fromstring(urllib.request.urlopen('https://dl.google.com/android/repository/repository2-1.xml',timeout=60).read())
package=next(p for p in root.findall('remotePackage') if p.attrib.get('path')=='cmdline-tools;19.0')
archive=next(a for a in package.findall('./archives/archive') if a.findtext('host-os')=='linux')
complete=archive.find('complete');filename=complete.findtext('url');checksum=complete.findtext('checksum')
assert filename and '/' not in filename and filename.endswith('.zip')
archive_path=base/filename
if not archive_path.exists():
    with urllib.request.urlopen('https://dl.google.com/android/repository/'+filename,timeout=120) as response, archive_path.open('wb') as output:
        shutil.copyfileobj(response,output)
assert hashlib.sha1(archive_path.read_bytes()).hexdigest()==checksum,'SDK checksum mismatch'
target=sdk/'cmdline-tools'/'19.0'
if not (target/'bin/sdkmanager').exists():
    staging=base/'sdk-staging';staging.mkdir(exist_ok=True)
    with zipfile.ZipFile(archive_path) as bundle:
        for info in bundle.infolist():
            assert not info.filename.startswith('/') and '..' not in Path(info.filename).parts
        bundle.extractall(staging)
    target.parent.mkdir(exist_ok=True);shutil.move(str(staging/'cmdline-tools'),str(target))
    for tool in (target/'bin').iterdir(): tool.chmod(0o755)
(base/'sdk-download.json').write_text(json.dumps({'package':'cmdline-tools;19.0','url':'https://dl.google.com/android/repository/'+filename,'sha1':checksum},indent=2)+'\n')
print('Verified Android SDK command-line tools 19.0')
