package com.linus.lismstudio;

import android.app.PendingIntent;
import android.content.*;
import android.hardware.usb.*;
import android.os.*;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.*;
import java.util.concurrent.*;

/** One Android USB host session. Claim only the two interfaces of Studio CDC.
 * All ownership changes and callbacks run on main. Only the worker touches the port. */
final class StudioUsb {
    interface Listener {
        void opened();
        void received(byte[] bytes);
        void written(int id);
        void failed(String reason);
    }
    static final class Port {
        final UsbInterface control, data;
        final UsbEndpoint in, out;
        Port(UsbInterface c, UsbInterface d, UsbEndpoint i, UsbEndpoint o) {
            control=c; data=d; in=i; out=o;
        }
    }
    // Verified against both R15 and R16 linked USB descriptors. CDC #0 is the
    // updater and #1 is logging. HID is interleaved and must stay with Android.
    static Port studioPort(int vid, int pid, String name, List<UsbInterface> interfaces) {
        if (vid != 0x1d50 || pid != 0x615e || !"LisM".equals(name)) return null;
        int ordinal = 0;
        for (UsbInterface c : interfaces) {
            if (c.getAlternateSetting()!=0 || c.getInterfaceClass()!=UsbConstants.USB_CLASS_COMM ||
                c.getInterfaceSubclass()!=2 || ++ordinal!=3) continue;
            if (c.getId()!=5) return null;
            for (UsbInterface d : interfaces) {
                if (d.getAlternateSetting()!=0 || d.getId()!=c.getId()+1 ||
                    d.getInterfaceClass()!=UsbConstants.USB_CLASS_CDC_DATA) continue;
                UsbEndpoint in=null, out=null;
                for (int k=0;k<d.getEndpointCount();k++) {
                    UsbEndpoint e=d.getEndpoint(k);
                    if (e.getType()!=UsbConstants.USB_ENDPOINT_XFER_BULK) continue;
                    if (e.getDirection()==UsbConstants.USB_DIR_IN) in=e; else out=e;
                }
                if (in!=null && out!=null) return new Port(c,d,in,out);
            }
        }
        return null;
    }
    // Serial execution also guarantees that the previous DTR drop and interface
    // releases finish before a quick subsequent open, even on Activity recreation.
    private static final ExecutorService PORT_IO = Executors.newSingleThreadExecutor();
    private final Context app;
    private final UsbManager manager;
    private final Listener listener;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final String permissionAction;
    private UsbDevice device;
    private Port port;
    private PendingIntent permission;
    private boolean registered;
    private volatile boolean stopped, transferring;
    void transferActive(boolean active) { transferring=active; }
    private static final class Write {
        final int id; final byte[] bytes;
        Write(int id,byte[] bytes) { this.id=id; this.bytes=bytes; }
    }
    private final BlockingQueue<Write> queue = new ArrayBlockingQueue<>(1);

    StudioUsb(Context context, Listener listener) {
        app=context.getApplicationContext();
        this.listener=listener;
        manager=app.getSystemService(UsbManager.class);
        permissionAction=app.getPackageName()+".USB."+UUID.randomUUID();
    }
    boolean waitingPermission() { return permission!=null; }
    private boolean attached() {
        UsbDevice current = manager.getDeviceList().get(device.getDeviceName());
        return current!=null && device.getDeviceId()==current.getDeviceId() &&
            current.getVendorId()==device.getVendorId() && current.getProductId()==device.getProductId();
    }
    private final BroadcastReceiver receiver = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            if (stopped) return;
            try {
                if (UsbManager.ACTION_USB_DEVICE_DETACHED.equals(intent.getAction())) {
                    UsbDevice gone=intent.getParcelableExtra(UsbManager.EXTRA_DEVICE);
                    if ((gone!=null && device.equals(gone)) || !attached()) listener.failed("USB 已拔出，请重新连接接收器");
                } else if (permissionAction.equals(intent.getAction()) && waitingPermission()) {
                    permission.cancel(); permission=null;
                    // Ignore any supplied device/flag. Check the actual grant for the original target.
                    if (!attached()) listener.failed("接收器已拔出，请重新连接");
                    else if (!manager.hasPermission(device)) listener.failed("未获 USB 授权，请重试并选择允许");
                    else start();
                }
            } catch (RuntimeException e) { listener.failed("无法核对 USB 授权，请重新插入接收器"); }
        }
    };
    void open() {
        if (manager==null) { listener.failed("此手机不支持 USB 主机模式"); return; }
        for (UsbDevice d : manager.getDeviceList().values()) {
            if (d.getVendorId()!=0x1d50 || d.getProductId()!=0x615e) continue;
            ArrayList<UsbInterface> interfaces=new ArrayList<>();
            for (int k=0;k<d.getInterfaceCount();k++) interfaces.add(d.getInterface(k));
            Port p=studioPort(d.getVendorId(),d.getProductId(),d.getProductName(),interfaces);
            if (p==null) continue;
            if (device!=null) { listener.failed("请只接一只 Home 或 Work 接收器"); return; }
            device=d; port=p;
        }
        if (device==null) { listener.failed("未找到 LisM 接收器。请用支持数据的 USB 线或 OTG 转接头连接正常开机的 Home 或 Work。"); return; }
        IntentFilter filter=new IntentFilter(UsbManager.ACTION_USB_DEVICE_DETACHED);
        filter.addAction(permissionAction);
        if (Build.VERSION.SDK_INT>=33) app.registerReceiver(receiver,filter,Context.RECEIVER_NOT_EXPORTED);
        else app.registerReceiver(receiver,filter);
        registered=true;
        if (manager.hasPermission(device)) { start(); return; }
        permission=PendingIntent.getBroadcast(app,0,new Intent(permissionAction).setPackage(app.getPackageName()),
                PendingIntent.FLAG_ONE_SHOT|PendingIntent.FLAG_IMMUTABLE);
        manager.requestPermission(device,permission);
    }
    private void start() { PORT_IO.execute(this::run); }
    void write(int id,byte[] bytes) {
        if (stopped || !queue.offer(new Write(id,bytes))) listener.failed("USB 发送队列忙，请重新连接");
    }
    void close() {
        stopped=true;
        queue.clear();
        if (permission!=null) { permission.cancel(); permission=null; }
        if (registered) { app.unregisterReceiver(receiver); registered=false; }
    }
    interface Sink { int write(byte[] data,int offset,int count); }
    static void sendAll(byte[] bytes,Sink sink) throws IOException {
        int at=0;
        while (at<bytes.length) {
            int n=sink.write(bytes,at,bytes.length-at);
            if (n<=0 || n>bytes.length-at) throw new IOException("USB 发送失败，请重新连接");
            at+=n;
        }
    }
    static byte[] coding() { return new byte[]{0,(byte)0x84,3,0,0,0,8}; } // 230400 8N1
    private void control(UsbDeviceConnection c,int cmd,int value,byte[] data) throws IOException {
        int n=data==null?0:data.length;
        if (c.controlTransfer(0x21,cmd,value,port.control.getId(),data,n,500)!=n)
            throw new IOException("无法初始化 Studio 串口，请重新插入接收器");
    }
    private void run() {
        UsbDeviceConnection c=null;
        boolean control=false,data=false;
        try {
            if (stopped) return;
            c=manager.openDevice(device);
            if (c==null || !(control=c.claimInterface(port.control,true)) ||
                !(data=c.claimInterface(port.data,true))) throw new IOException("Studio 串口被占用，请关闭其他 USB 工具");
            final UsbDeviceConnection io=c;
            int size=port.in.getMaxPacketSize();
            try (PendingRead reader=PendingRead.open(io,port.in,size)) {
                exchange(size, (cmd,value,bytes)->control(io,cmd,value,bytes), reader,
                    (buf,off,len)->io.bulkTransfer(port.out,buf,off,len,1200));
            }
        } catch (IOException | RuntimeException ex) {
            String msg=ex instanceof IOException ? ex.getMessage() : "USB 连接中断，请拔插后重试";
            main.post(()->{ if(!stopped) listener.failed(msg); });
        } finally {
            if (c!=null) {
                if (control) try { control(c,0x22,0,null); } catch (Exception ignored) {}
                if (data) try { c.releaseInterface(port.data); } catch (RuntimeException ignored) {}
                if (control) try { c.releaseInterface(port.control); } catch (RuntimeException ignored) {}
                c.close();
            }
        }
    }
    interface Control { void set(int cmd, int value, byte[] data) throws IOException; }
    interface Source { int read(byte[] data, int timeout) throws IOException; }

    // Keep one IN request armed across poll timeouts. A short wait is just a
    // chance to service the write queue. It must never cancel a packet being
    // delivered by the kernel or reuse its buffer while the request is live.
    interface InPipe {
        boolean queue(ByteBuffer buf);
        boolean complete(int ms) throws TimeoutException;
        void cancel();
        void close();
    }
    static final class PendingRead implements Source, AutoCloseable {
        private final ByteBuffer buf;
        private final InPipe pipe;
        private boolean pending,closed;
        PendingRead(InPipe pipe,int size) {
            this.pipe=pipe;
            buf=ByteBuffer.allocateDirect(size);
        }
        static PendingRead open(UsbDeviceConnection io,UsbEndpoint ep,int size) throws IOException {
            UsbRequest request=new UsbRequest();
            if (!request.initialize(io,ep)) {
                request.close();
                throw new IOException("无法启动 USB 接收请求，请重新连接");
            }
            return new PendingRead(new InPipe(){
                public boolean queue(ByteBuffer data){return request.queue(data);}
                public boolean complete(int ms) throws TimeoutException {return io.requestWait(ms)==request;}
                public void cancel(){request.cancel();}
                public void close(){request.close();}
            },size);
        }
        @Override public int read(byte[] out,int ms) throws IOException {
            if (closed) throw new IOException("USB 已关闭");
            if (!pending) {
                buf.clear();
                if (!pipe.queue(buf)) throw new IOException("USB 未能提交接收请求，请重新连接");
                pending=true;
            }
            try {
                if (!pipe.complete(ms)) throw new IOException("USB 接收请求失败，请重新连接");
            } catch (TimeoutException idle) {return -1;}
            pending=false;
            int count=buf.position();
            buf.flip();
            buf.get(out,0,count);
            return count;
        }
        @Override public void close() {
            if (closed) return;
            closed=true;
            if (pending) {
                try {pipe.cancel();} catch (RuntimeException ignored) {}
                // Reap the cancelled request before releasing either interface.
                try {pipe.complete(250);} catch (TimeoutException | RuntimeException ignored) {}
            }
            pipe.close();
        }
    }

    void exchange(int packetSize, Control lines, Source source, Sink sink) throws IOException {
        // One packet per read also delivers a full reply without a terminating ZLP.
        byte[] block=new byte[packetSize];
        lines.set(0x22,0,null);
        SystemClock.sleep(80); // let the previous epoch expire even after a force-stop
        // Zephyr initially sends an empty IN packet and gates TX until polled.
        // Drain only Studio, only before DTR, and bound stale traffic to 4 x 20 ms.
        for(int i=0;i<4 && !stopped;i++) {
            if(source.read(block,20)<=0)break;
        }
        if(stopped)return;
        lines.set(0x20,0,coding());
        lines.set(0x22,3,null);
        SystemClock.sleep(150); // Studio transport handoff and CDC TX delay
        if(stopped)return;
        main.post(()->{ if(!stopped) listener.opened(); });
        int empty=0;
        // During a snapshot the next command follows each reply. Keep
        // idle wakeups low without adding 25 ms per 256-byte record.
        long fastUntil=SystemClock.elapsedRealtime()+1000;
        while (!stopped) {
            Write item=queue.poll();
            if (item!=null) {
                sendAll(item.bytes,(b,off,len)->stopped?-1:sink.write(b,off,len));
                main.post(()->{ if(!stopped) listener.written(item.id); });
            }
            long start=SystemClock.elapsedRealtime();
            int timeout=transferring ? 2 : (start<fastUntil ? 6 : 80);
            int n=source.read(block,timeout);
            if (n>0) {
                byte[] chunk=Arrays.copyOf(block,n);
                main.post(()->{ if(!stopped) listener.received(chunk); });
                fastUntil=SystemClock.elapsedRealtime()+500;
                empty=0;
            } else if (n==0) {
                // A zero-length completion (including the initial CDC ZLP) is
                // not an unplug. Throttle broken devices without a busy loop.
                if (++empty>=16) {
                    if (device!=null && !attached()) throw new IOException("USB 已拔出，请重新连接接收器");
                    SystemClock.sleep(10);
                }
            } else if (SystemClock.elapsedRealtime()==start) {
                SystemClock.sleep(1);
            }
        }
    }
}
