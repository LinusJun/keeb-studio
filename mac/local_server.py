"""Local editor. The native path has no public origin, arbitrary GATT, or pairing API."""
import asyncio
from pathlib import Path
import mimetypes
import secrets
import time

from aiohttp import web, WSMsgType

HEADERS={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
         'X-Frame-Options':'DENY','Referrer-Policy':'no-referrer',
         'Cross-Origin-Resource-Policy':'same-origin',
         'Content-Security-Policy':"frame-ancestors 'none'; object-src 'none'; base-uri 'none'"}

def is_studio_frame(data):
    if not 3<=len(data)<=4096 or data[0]!=171 or data[-1]!=173:
        return False
    esc=False
    for value in data[1:-1]:
        if esc:
            if value not in (171,172,173):
                return False
            esc=False
        elif value==172:
            esc=True
        elif value in (171,173):
            return False
    return not esc

def create_site(root, link_factory, port=4178):
    root=Path(root).resolve()
    assets={p.relative_to(root).as_posix():p for p in root.rglob('*')
            if p.is_file() and not p.is_symlink() and p.resolve().is_relative_to(root)}
    assert 'index.html' in assets
    host=f'localhost:{port}'
    origin='http://'+host
    grants={}
    active=asyncio.Lock()

    @web.middleware
    async def guard(req,handler):
        if req.remote!='127.0.0.1' or len(req.headers.getall('Host',[]))!=1:
            raise web.HTTPForbidden()
        if req.headers['Host'] not in (host,f'127.0.0.1:{port}'):
            raise web.HTTPForbidden()
        if req.path.startswith('/_lism/'):
            if (req.headers['Host']!=host or req.headers.getall('Origin',[])!=[origin] or
                req.query_string or req.headers.get('Sec-Fetch-Site','same-origin')!='same-origin'):
                raise web.HTTPForbidden()
        return await handler(req)

    async def page(req):
        name=req.path[1:]
        if name.startswith('_lism/') or '..' in name.split('/'):
            raise web.HTTPNotFound()
        if name in ('update','update/'):
            raise web.HTTPFound('/update/index.html')
        if not Path(name).suffix and not name.startswith(('assets/','update/')):
            name='index.html'
        p=assets.get(name)
        if not p:
            raise web.HTTPNotFound()
        if name=='index.html':
            html=p.read_text(encoding="utf-8")
            if req.headers['Host']==host:
                html=html.replace('<head>','<head><meta name="lism-corebluetooth" content="1">',1)
            return web.Response(text=html,content_type='text/html',headers=HEADERS)
        res=web.FileResponse(p,headers=HEADERS)
        res.content_type='text/javascript' if name.endswith('.js') else (mimetypes.guess_type(name)[0] or 'application/octet-stream')
        return res

    async def authorize(req):
        if req.headers.get('X-LisM-Client')!='studio-mac-1' or req.can_read_body:
            raise web.HTTPForbidden()
        now=time.monotonic()
        for key in list(grants):
            if grants[key]<=now:
                grants.pop(key,None)
        if active.locked():
            raise web.HTTPConflict()
        if len(grants)>=8:
            raise web.HTTPTooManyRequests()
        key='lism.'+secrets.token_urlsafe(32)
        grants[key]=now+12
        return web.Response(text=key,headers=HEADERS)

    async def connect(req):
        keys=req.headers.getall('Sec-WebSocket-Protocol',[])
        if len(keys)!=1 or grants.pop(keys[0],0)<=time.monotonic():
            raise web.HTTPForbidden()
        if active.locked():
            raise web.HTTPConflict()
        async with active:
            ws=web.WebSocketResponse(protocols=[keys[0]],compress=False,max_msg_size=4096,
                                     heartbeat=15,timeout=2)
            await ws.prepare(req)
            loop=asyncio.get_running_loop()
            link=link_factory()
            events=asyncio.Queue(maxsize=256)
            done=asyncio.Event()
            def emit(kind,data):
                if not done.is_set():
                    try:
                        events.put_nowait((kind,data))
                    except asyncio.QueueFull:
                        done.set()
            def deliver(kind,data):
                if not loop.is_closed():
                    loop.call_soon_threadsafe(emit,kind,data)
            async def listen():
                try:
                    async for m in ws:
                        if m.type!=WSMsgType.BINARY or not is_studio_frame(m.data):
                            break
                        emit('request',m.data)
                finally:
                    emit('end',None)
            reader=asyncio.create_task(listen())
            ready=False
            busy=False
            try:
                link.open(deliver)
                due=loop.time()+50
                while not done.is_set():
                    try:
                        kind,value=await asyncio.wait_for(events.get(),None if due is None else max(0,due-loop.time()))
                    except asyncio.TimeoutError:
                        await ws.send_json({'error':'接收器未确认写入，请重新连接并核对配置。' if busy else '蓝牙配置连接超时，请确认 Mac 已授权 LisM Studio，接收器已切到 BLE。'})
                        break
                    if kind=='end':
                        break
                    if kind=='error':
                        await ws.send_json({'error':value})
                        break
                    if kind=='ready' and not ready:
                        ready=True
                        await ws.send_json({'ready':True})
                        due=None
                    elif kind=='request' and ready and not busy:
                        busy=True
                        due=loop.time()+8
                        link.write(value)
                    elif kind=='ack' and busy:
                        busy=False
                        await ws.send_json({'ack':True})
                        due=None
                    elif kind=='data' and ready:
                        await ws.send_bytes(value)
                    else:
                        break
            finally:
                done.set()
                link.close()
                reader.cancel()
                await asyncio.gather(reader,return_exceptions=True)
                await ws.close()
            return ws

    app=web.Application(middlewares=[guard],client_max_size=1024)
    app.router.add_post('/_lism/session',authorize)
    app.router.add_get('/_lism/ble',connect,allow_head=False)
    app.router.add_get('/{path:.*}',page)
    return app
