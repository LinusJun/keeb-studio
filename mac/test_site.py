"""Local test-only transport. Return each tested Studio frame for a browser fixture."""
import asyncio
from pathlib import Path
from local_server import create_site
from aiohttp import web

class Fixture:
    def open(self,cb):
        self.cb=cb
        self.timer=asyncio.get_running_loop().call_later(.35,cb,'ready',None)
    def write(self,raw):
        self.cb('data',raw)
        self.cb('ack',None)
    def close(self):
        self.timer.cancel()

async def run():
    runner=web.AppRunner(create_site('../ui/dist',Fixture,4186),access_log=None)
    await runner.setup()
    try:
        await web.TCPSite(runner,'127.0.0.1',4186).start()
        for _ in range(480):
            if Path('../STOP-GIF').exists():break
            await asyncio.sleep(1)
    finally:
        await runner.cleanup()

if __name__=='__main__':
    asyncio.run(run())
