"""Serve the bundled editor only on this computer. Requires Python 3."""
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from urllib.parse import urlsplit
import sys,subprocess
import argparse,webbrowser,threading
p=argparse.ArgumentParser();p.add_argument('--update',action='store_true');p.add_argument('--no-open',action='store_true');p.add_argument('--port',type=int,default=4178);a=p.parse_args()
root=Path(__file__).resolve().parent
web=root/'web'
if not web.is_dir():web=root.parent/'dist'
assert (web/'index.html').is_file(),'Missing web/index.html'
class Handler(SimpleHTTPRequestHandler):
 def __init__(self,*args,**kw):super().__init__(*args,directory=str(web),**kw)
 def end_headers(self):
  self.send_header('Cache-Control','no-store')
  self.send_header('X-Content-Type-Options','nosniff')
  self.send_header('X-Frame-Options','DENY')
  self.send_header('Referrer-Policy','no-referrer')
  super().end_headers()
 def list_directory(self,path):
  self.send_error(404);return None
 def do_GET(self):
  if self.headers.get('Host') not in (f'127.0.0.1:{a.port}',f'localhost:{a.port}'):
   self.send_error(403);return
  path=urlsplit(self.path).path
  if path in ('/update','/update/'):
   self.send_response(302);self.send_header('Location','/update/index.html');self.end_headers();return
  if not Path(path).suffix and not path.startswith(('/assets/','/update/')):self.path='/index.html'
  return super().do_GET()
server=ThreadingHTTPServer(('127.0.0.1',a.port),Handler)
url=f'http://localhost:{a.port}'+('/update/index.html' if a.update else '/lism')
print('LisM Studio: '+url+' (open in desktop Chrome; Ctrl+C to stop)',flush=True)
def show():
 if sys.platform=='darwin' and Path('/Applications/Google Chrome.app').exists():
  if subprocess.run(['open','-a','Google Chrome',url]).returncode==0:return
 if sys.platform=='win32' and a.update:
  try:
   import os
   os.startfile('microsoft-edge:'+url);return
  except OSError:pass
 webbrowser.open(url)
if not a.no_open:threading.Timer(.2,show).start()
try:server.serve_forever()
except KeyboardInterrupt:pass
finally:server.server_close()
