"""LisM Studio for Apple Silicon. Localhost only, no background Bluetooth scanning."""
import sys
from pathlib import Path
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent/'ssl_resources'))
import ssl
import asyncio
import threading
from aiohttp import web
import objc
from Foundation import NSObject, NSBundle, NSURL
from AppKit import NSApplication, NSStatusBar, NSMenu, NSMenuItem, NSWorkspace, NSAlert
from PyObjCTools import AppHelper
from local_server import create_site
from receiver import NativeLink

port=4178
if '--self-test' in sys.argv:
    port=4189

def launch_editor():
    NSWorkspace.sharedWorkspace().openURL_(NSURL.URLWithString_(f'http://localhost:{port}/lism'))

def port_conflict():
    alert=NSAlert.alloc().init()
    alert.setMessageText_("LisM Studio 未启动")
    alert.setInformativeText_("本机 4178 端口不可用。请先退出之前的 LisM 网页服务，再打开此应用。")
    alert.runModal()
    app.terminate_(None)

class Menu(NSObject):
    @objc.python_method
    def show(self):
        self.bar=NSStatusBar.systemStatusBar().statusItemWithLength_(-1.0)
        self.bar.button().setTitle_('LisM')
        self.menu=NSMenu.alloc().init()
        for label,action in [('打开 LisM 配置','openEditor:'),('退出 LisM Studio','quit:')]:
            item=NSMenuItem.alloc().initWithTitle_action_keyEquivalent_(label,action,'')
            item.setTarget_(self)
            self.menu.addItem_(item)
        self.bar.setMenu_(self.menu)

    def openEditor_(self,sender):
        launch_editor()

    def quit_(self,sender):
        loop.call_soon_threadsafe(stop.set)

async def serve():
    root=Path(NSBundle.mainBundle().resourcePath())/'web'
    runner=web.AppRunner(create_site(root,NativeLink,port),access_log=None,shutdown_timeout=3)
    await runner.setup()
    try:
        await web.TCPSite(runner,'127.0.0.1',port).start()
        if '--no-open' not in sys.argv and port==4178:
            AppHelper.callAfter(launch_editor)
        if port==4189:
            await asyncio.sleep(8)
        else:
            await stop.wait()
    except OSError:
        if port==4178 and '--no-open' not in sys.argv:
            return False
    finally:
        await runner.cleanup()

def worker():
    try:
        result=loop.run_until_complete(serve())
    except Exception:
        result=False
    if result is False and '--no-open' not in sys.argv and port==4178:
        AppHelper.callAfter(port_conflict)
    else:
        AppHelper.callAfter(app.terminate_,None)

if __name__=='__main__':
    app=NSApplication.sharedApplication()
    loop=asyncio.new_event_loop()
    stop=asyncio.Event()
    menu=Menu.alloc().init()
    if port==4178:
        menu.show()
    threading.Thread(target=worker,daemon=True).start()
    AppHelper.runEventLoop(installInterrupt=False)
