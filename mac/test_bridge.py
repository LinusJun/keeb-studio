import asyncio, unittest, types
from pathlib import Path
from unittest.mock import Mock
import aiohttp
from aiohttp import web
from local_server import create_site,is_studio_frame
from receiver import Receiver,uuid,SERVICE,CHAR,connected_lism,CB
from Foundation import NSData

class PeerTest(unittest.TestCase):
    def test_00_directed_discovery(self):
        manager=Mock()
        peripheral=Mock()
        peripheral.name.return_value='LisM Home'
        other=Mock()
        other.name.return_value='Mouse'
        manager.retrieveConnectedPeripheralsWithServices_.side_effect=[[other], [other,peripheral,peripheral], [peripheral]]
        self.assertEqual(connected_lism(manager),[peripheral])
        manager.scanForPeripheralsWithServices_options_.assert_not_called()
        self.assertEqual(manager.retrieveConnectedPeripheralsWithServices_.call_args_list[0].args[0],[uuid(SERVICE)])

    def test_01_gatt(self):
        for name in ['LisM Home','LisM Work']:
            obj=Receiver.alloc().init()
            cb=Mock()
            cb.state.return_value=CB.CBManagerStatePoweredOn
            peer=Mock()
            peer.name.return_value=name
            svc=Mock()
            svc.UUID.return_value=uuid(SERVICE)
            char=Mock()
            char.UUID.return_value=uuid(CHAR)
            char.properties.return_value=CB.CBCharacteristicPropertyWrite|CB.CBCharacteristicPropertyIndicate
            peer.services.return_value=[svc]
            peer.maximumWriteValueLengthForType_.return_value=20
            svc.characteristics.return_value=[char]
            cb.retrieveConnectedPeripheralsWithServices_.return_value=[peer]
            signals=[]
            obj.closed=obj.ready=obj.writing=False
            obj.peer=obj.char=None
            obj.manager=cb
            obj.deliver=lambda k,d: signals.append((k,d))
            obj.centralManagerDidUpdateState_(cb)
            obj.centralManager_didConnectPeripheral_(cb,peer)
            obj.peripheral_didDiscoverServices_(peer,None)
            obj.peripheral_didDiscoverCharacteristicsForService_error_(peer,svc,None)
            obj.peripheral_didUpdateNotificationStateForCharacteristic_error_(peer,char,None)
            self.assertEqual(signals,[('ready',None)])
            raw=bytes(range(54))
            obj.write(raw)
            for i in range(3):
                self.assertEqual(peer.writeValue_forCharacteristic_type_.call_count,i+1)
                obj.peripheral_didWriteValueForCharacteristic_error_(peer,char,None)
            self.assertEqual(b''.join(bytes(r.args[0])for r in peer.writeValue_forCharacteristic_type_.call_args_list),raw)
            self.assertEqual(signals[-1],('ack',None))
            char.value.return_value=NSData.dataWithBytes_length_(raw,len(raw))
            obj.peripheral_didUpdateValueForCharacteristic_error_(peer,char,None)
            self.assertEqual(signals[-1],('data',raw))
            obj.end()
            obj.peripheral_didUpdateValueForCharacteristic_error_(peer,char,None)
            self.assertEqual(len(signals),3)
            cb.cancelPeripheralConnection_.assert_called_once_with(peer)
            peer.setNotifyValue_forCharacteristic_.assert_called_with(False,char)

    def test_02_frame(self):
        self.assertTrue(is_studio_frame(b'\xab\xac\xad\xad'))
        for b in (b'',b'\xab\xad',b'\xab\xac\xad',b'\xab\x00\xad\xab\xad',b'\xab\xac\x12\xad',b'\xab'+bytes(4096)+b'\xad'):
            self.assertFalse(is_studio_frame(b))

class Loopback:
    def __init__(self):
        self.closed=False
    def open(self,cb):
        self.cb=cb
        cb('ready',None)
    def write(self,raw):
        self.cb('data',raw)
        self.cb('ack',None)
    def close(self):
        self.closed=True

class SocketTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.links=[]
        def factory():
            self.links.append(Loopback())
            return self.links[-1]
        self.runner=web.AppRunner(create_site('../ui/dist',factory,4191),access_log=None)
        await self.runner.setup()
        await web.TCPSite(self.runner,'127.0.0.1',4191).start()
        self.s=aiohttp.ClientSession()
        self.url='http://localhost:4191'
        self.h={'Origin':self.url,'X-LisM-Client':'studio-mac-1'}
    async def asyncTearDown(self):
        await self.s.close()
        await self.runner.cleanup()
    async def ticket(self):
        async with self.s.post(self.url+'/_lism/session',headers=self.h)as r:
            self.assertEqual(r.status,200)
            return await r.text()
    async def test_03_auth(self):
        for h in ({},{'Origin':'null'},{'Origin':'https://example.com'},{'Origin':self.url},{**self.h,'Host':'malicious.example'},{**self.h,'Sec-Fetch-Site':'cross-site'}):
            async with self.s.post(self.url+'/_lism/session',headers=h) as r:
                self.assertEqual(r.status,403)
        for key,origin in [('invalid',self.url),(await self.ticket(),'null'),(await self.ticket(),'https://other.invalid')]:
            with self.assertRaises(aiohttp.WSServerHandshakeError):
                await self.s.ws_connect(self.url+'/_lism/ble',origin=origin,protocols=[key])
        self.assertEqual(len(self.links),0)
    async def test_04_disconnect_reopen(self):
        first=None
        for i in (1,2):
            key=await self.ticket()
            async with self.s.ws_connect(self.url+'/_lism/ble',origin=self.url,protocols=[key]) as ws:
                self.assertEqual(await ws.receive_json(),{'ready':True})
                self.assertEqual(len(self.links),i)
                async with self.s.post(self.url+'/_lism/session',headers=self.h) as r:
                    self.assertEqual(r.status,409)
                if first:first.cb('data',b'late')
                data=b'\xab\x01\xac\xab\xad'
                await ws.send_bytes(data)
                self.assertEqual(await ws.receive_bytes(),data)
                self.assertEqual(await ws.receive_json(),{'ack':True})
                first=self.links[-1]
            await asyncio.sleep(.04)
            self.assertTrue(first.closed)
            with self.assertRaises(aiohttp.WSServerHandshakeError):
                await self.s.ws_connect(self.url+'/_lism/ble',origin=self.url,protocols=[key])

if __name__=='__main__':
    unittest.main(verbosity=2)
