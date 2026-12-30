"""CoreBluetooth adapter. One object per local user-initiated Studio session."""
import re
import objc
import CoreBluetooth as CB
from Foundation import NSObject, NSData
from PyObjCTools import AppHelper

SERVICE = '00000000-0196-6107-c967-c5cfb1c2482a'
CHAR = '00000001-0196-6107-c967-c5cfb1c2482a'
def uuid(value):
    return CB.CBUUID.UUIDWithString_(value)

def connected_lism(manager):
    # Never scan, pair, or connect to an arbitrary peripheral supplied by a page.
    # Some macOS GATT caches know BAS, but haven't discovered Studio yet.
    found = {}
    for sid in (SERVICE, '180F', '1800'):
        for p in manager.retrieveConnectedPeripheralsWithServices_([uuid(sid)]):
            if re.match('^lism', str(p.name() or ''), flags=re.I):
                found[str(p.identifier().UUIDString())] = p
    return list(found.values())

class Receiver(NSObject):
    @objc.python_method
    def begin(self, deliver):
        self.deliver, self.closed = deliver, False
        self.manager = self.peer = self.char = None
        self.ready = self.writing = False
        self.pending = b''
        if CB.CBManager.authorization() in (CB.CBManagerAuthorizationRestricted,CB.CBManagerAuthorizationDenied):
            self.fail("请在 Mac 的系统设置 → 隐私与安全性 → 蓝牙中允许 LisM Studio，再重新连接。")
            return
        self.manager = CB.CBCentralManager.alloc().initWithDelegate_queue_options_(self,None,
            {CB.CBCentralManagerOptionShowPowerAlertKey:False})

    @objc.python_method
    def fail(self, reason):
        if not self.closed:
            self.deliver('error', reason)
            self.end()

    @objc.python_method
    def end(self):
        if getattr(self, 'closed', True):
            return
        self.closed = True
        if self.peer is not None:
            self.peer.setDelegate_(None)
            if self.char is not None and self.char.isNotifying():
                self.peer.setNotifyValue_forCharacteristic_(False,self.char)
            # Only release this process's reference. The system owns the HID connection.
            self.manager.cancelPeripheralConnection_(self.peer)
        if self.manager is not None:
            self.manager.setDelegate_(None)
        self.pending = b''
        self.peer = self.char = self.manager = self.deliver = None

    def centralManagerDidUpdateState_(self, manager):
        if self.closed:
            return
        state=manager.state()
        if state in (CB.CBManagerStateUnknown,CB.CBManagerStateResetting):
            return
        if state==CB.CBManagerStateUnauthorized:
            self.fail("LisM Studio 没有蓝牙权限，请在 Mac 的隐私与安全性设置中允许。")
        elif state!=CB.CBManagerStatePoweredOn:
            self.fail("请打开 Mac 的蓝牙，待 LisM 连接后重试。")
        elif self.peer is None:
            peers=connected_lism(manager)
            if not peers:
                self.fail("Mac 没有返回已连接的 LisM。请确认系统蓝牙中 LisM 已连接，接收器已切到 Mac 的 BLE 槽位。")
            elif len(peers)>1:
                self.fail("Mac 连着多个 LisM。请只保留目标设备处于连接状态，保留其他配对。")
            else:
                self.peer=peers[0]
                self.peer.setDelegate_(self)
                manager.connectPeripheral_options_(self.peer,None)

    def centralManager_didConnectPeripheral_(self, manager, peer):
        if not self.closed and peer==self.peer:
            peer.discoverServices_([uuid(SERVICE)])

    def centralManager_didFailToConnectPeripheral_error_(self, manager, peer, error):
        if not self.closed and peer==self.peer:
            self.fail("Mac 无法打开 LisM 的蓝牙配置连接。请先确认接收器在该 Mac 上能打字。")

    def centralManager_didDisconnectPeripheral_error_(self, manager, peer, error):
        if not self.closed and peer==self.peer:
            self.fail("Mac 与 LisM 的蓝牙配置连接已断开，请重新连接。")

    def peripheral_didDiscoverServices_(self, peer, error):
        if self.closed or peer!=self.peer:
            return
        svc=next((s for s in peer.services() or [] if s.UUID()==uuid(SERVICE)), None)
        if error or svc is None:
            self.fail("已连接的设备没有返回 Studio 服务。确认选择了 LisM 接收器，或使用 USB 配置。")
            return
        peer.discoverCharacteristics_forService_([uuid(CHAR)],svc)

    def peripheral_didDiscoverCharacteristicsForService_error_(self, peer, service, error):
        if self.closed or peer!=self.peer or service.UUID()!=uuid(SERVICE):
            return
        c=next((c for c in service.characteristics() or [] if c.UUID()==uuid(CHAR)),None)
        required=CB.CBCharacteristicPropertyWrite|CB.CBCharacteristicPropertyIndicate
        if error or c is None or c.properties() & required != required:
            self.fail("该连接没有提供 LisM 配置所需的写入和回执通道。")
            return
        self.char=c
        self.limit=min(62,int(peer.maximumWriteValueLengthForType_(CB.CBCharacteristicWriteWithResponse)))
        if self.limit<1:
            self.fail("Mac 返回的蓝牙传输长度无效。")
            return
        peer.setNotifyValue_forCharacteristic_(True,c)

    def peripheral_didUpdateNotificationStateForCharacteristic_error_(self, peer, char, error):
        if self.closed or peer!=self.peer or char!=self.char:
            return
        if error or not char.isNotifying():
            self.fail("无法订阅 LisM 配置回执。请先断开其他配置会话，再确认接收器上 BLE 高亮。")
        elif not self.ready:
            self.ready=True
            self.deliver('ready',None)

    def peripheral_didUpdateValueForCharacteristic_error_(self, peer, char, error):
        if self.closed or peer!=self.peer or char!=self.char:
            return
        if error:
            self.fail("读取蓝牙配置回执失败。")
        elif self.ready and char.value() is not None:
            self.deliver('data',bytes(char.value()))

    @objc.python_method
    def write(self,data):
        if self.closed:
            return
        if self.writing or not self.ready:
            self.fail("蓝牙配置通道尚未就绪。")
            return
        self.writing=True
        self.pending=data
        self.next_chunk()

    @objc.python_method
    def next_chunk(self):
        b,self.pending=self.pending[:self.limit],self.pending[self.limit:]
        self.peer.writeValue_forCharacteristic_type_(NSData.dataWithBytes_length_(b,len(b)),self.char,CB.CBCharacteristicWriteWithResponse)

    def peripheral_didWriteValueForCharacteristic_error_(self, peer, char, error):
        if self.closed or peer!=self.peer or char!=self.char or not self.writing:
            return
        if error:
            self.fail("接收器没有接受配置请求。请断开 USB 配置页，切到这台 Mac 的 BLE 槽位再试。")
        elif self.pending:
            self.next_chunk()
        else:
            self.writing=False
            self.deliver('ack',None)

class NativeLink:
    """Thread-safe dispatch to the Bluetooth manager's main queue."""
    def __init__(self):
        self.receiver=Receiver.alloc().init()

    def open(self, callback):
        AppHelper.callAfter(self.receiver.begin,callback)

    def write(self, data):
        AppHelper.callAfter(self.receiver.write,data)

    def close(self):
        AppHelper.callAfter(self.receiver.end)
