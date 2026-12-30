package com.linus.lismstudio;

import android.hardware.usb.*;
import android.os.*;
import java.io.*;
import java.nio.ByteBuffer;
import java.util.concurrent.TimeoutException;
import java.util.*;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import org.robolectric.util.ReflectionHelpers;
import static org.robolectric.util.ReflectionHelpers.ClassParameter.from;
import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class)
@Config(sdk=35)
public class StudioUsbTest {
    private static UsbInterface iface(int id,int cls,int subclass,int... endpoints) {
        UsbInterface i=ReflectionHelpers.callConstructor(UsbInterface.class,
            from(int.class,id),from(int.class,0),from(String.class,null),from(int.class,cls),
            from(int.class,subclass),from(int.class,0));
        Parcelable[] eps=new Parcelable[endpoints.length];
        for(int k=0;k<eps.length;k++)
            eps[k]=ReflectionHelpers.callConstructor(UsbEndpoint.class,from(int.class,endpoints[k]),
                from(int.class,2),from(int.class,64),from(int.class,0));
        ReflectionHelpers.callInstanceMethod(i,"setEndpoints",from(Parcelable[].class,eps));
        return i;
    }
    private List<UsbInterface> receiver() {
        return new ArrayList<>(Arrays.asList(iface(0,2,2),iface(1,10,0,129,1),iface(2,3,1),
             iface(3,2,2),iface(4,10,0,130,2),iface(5,2,2),iface(6,10,0,3,131)));
    }
    private StudioUsb.Port port(List<UsbInterface> is) {
        return StudioUsb.studioPort(0x1d50,0x615e,"LisM",is);
    }
    @Test @Config(sdk={26,35}) public void takesOnlyStudioPair() {
        var list=receiver();
        var p=port(list);
        assertNotNull(p);
        assertSame(list.get(5),p.control);
        assertSame(list.get(6),p.data);
        assertEquals(131,p.in.getAddress()); assertEquals(3,p.out.getAddress());
    }
    @Test public void refusesBootloaderOrUnrelatedComposite() {
        var list=receiver();
        assertNull(StudioUsb.studioPort(0x239a,0x0029,"LisM",list));
        assertNull(StudioUsb.studioPort(0x1d50,0x615e,"Other",list));
        assertNull(StudioUsb.studioPort(0x1d50,0x615e,null,list));
        list.remove(0);
        assertNull(port(list));
    }
    @Test public void refusesWrongClassOrMissingPipe() {
        var list=receiver();
        list.set(6,iface(6,10,0,129));
        assertNull(port(list));
        list.set(6,iface(6,3,1,3,131));
        assertNull(port(list));
        list.set(6,iface(7,10,0,3,131));
        assertNull(port(list));
        list.set(5,iface(5,2,1));
        assertNull(port(list));
    }
    @Test public void codingAndShortWrites() throws Exception {
        byte[] config=StudioUsb.coding();
        assertEquals(230400,java.nio.ByteBuffer.wrap(config).order(java.nio.ByteOrder.LITTLE_ENDIAN).getInt());
        assertEquals(7,config.length);assertEquals(8,config[6]);
        for(int n:new int[]{1,63,64,65,512,513,16384}) {
            byte[] data=new byte[n]; new Random(123).nextBytes(data);
            var sink=new ByteArrayOutputStream();
            StudioUsb.sendAll(data,(b,p,len)->{
                int count=Math.min(31,len);
                sink.write(b,p,count); return count;
            });
            assertArrayEquals(data,sink.toByteArray());
        }
    }
    @Test public void stopsOnInvalidWrite() {
        for(int err:new int[]{-1,0,9})
            assertThrows(IOException.class,()->StudioUsb.sendAll(new byte[8],(b,p,n)->err));
    }
    @Test public void missingDeviceReleasesSessionWithoutBluetooth() {
        try(var c=Robolectric.buildActivity(MainActivity.class).setup()) {
            MainActivity a=c.get();
            ReflectionHelpers.callInstanceMethod(a,"connectUsb",from(int.class,5));
            assertNull(ReflectionHelpers.getField(a,"usb"));
            assertNull(ReflectionHelpers.getField(a,"gatt"));
            assertEquals(-1,(int)ReflectionHelpers.getField(a,"connecting"));
            assertEquals(-1,(int)ReflectionHelpers.getField(a,"selecting"));
        }
    }
    @Test public void staleCancelCannotCloseNewUsbRequest() {
        try(var c=Robolectric.buildActivity(MainActivity.class).setup()) {
            MainActivity a=c.get();var port=new StudioUsb(a,null);
            ReflectionHelpers.setField(a,"usb",port);ReflectionHelpers.setField(a,"connecting",22);
            ReflectionHelpers.callInstanceMethod(a,"cancel",from(int.class,21));
            assertSame(port,ReflectionHelpers.getField(a,"usb"));
            ReflectionHelpers.callInstanceMethod(a,"cancel",from(int.class,22));
            assertNull(ReflectionHelpers.getField(a,"usb"));
            assertEquals(-1,(int)ReflectionHelpers.getField(a,"connecting"));
        }
    }
    @Test public void backgroundDeadlineAlsoClosesUSB() {
        try(var c=Robolectric.buildActivity(MainActivity.class).setup()) {
            MainActivity a=c.get();var port=new StudioUsb(a,null);
            ReflectionHelpers.setField(a,"usb",port);
            c.pause().stop();
            assertSame(port,ReflectionHelpers.getField(a,"usb"));
            org.robolectric.Shadows.shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(121));
            assertNull(ReflectionHelpers.getField(a,"usb"));
        }
    }
    @Test public void pollsOnlyBeforeDtrAndKeepsFirstFullReply() throws Exception {
        try(var c=Robolectric.buildActivity(MainActivity.class).setup()){
            for(int stale:new int[]{0,1,4,8}){
                var steps=new ArrayList<String>();var received=new ByteArrayOutputStream();
                var link=new StudioUsb(c.get(),new StudioUsb.Listener(){
                    public void opened(){steps.add("open");}
                    public void received(byte[] b){received.write(b,0,b.length);}
                    public void failed(String m){fail(m);}
                    public void written(int id){assertEquals(91,id);steps.add("written");}
                });
                final int[] before={0},after={0};
                final boolean[] dtr={false};
                link.write(91,new byte[]{1,2,3});
                link.exchange(64,(cmd,value,bytes)->{
                    if(cmd==0x20)assertArrayEquals(StudioUsb.coding(),bytes);
                    if(cmd==0x22)dtr[0]=value==3;
                    steps.add("ctrl"+cmd+"/"+value);
                },(buf,ms)->{
                    assertEquals(64,buf.length);
                    if(!dtr[0]){
                        assertEquals(20,ms);
                        Arrays.fill(buf,(byte)7);
                        return before[0]++<stale?64:0;
                    }
                    assertEquals(3,steps.size());
                    if(after[0]++==0){Arrays.fill(buf,(byte)9);return 64;}
                    if(after[0]==2){buf[0]=11;return 1;}
                    org.robolectric.Shadows.shadowOf(Looper.getMainLooper()).idle();
                    link.close();return -1;
                },(b,off,n)->{assertTrue(dtr[0]);assertEquals(3,n);return n;});
                assertEquals(Math.min(4,stale+1),before[0]);
                assertEquals(Arrays.asList("ctrl34/0","ctrl32/0","ctrl34/3","open","written"),steps);
                var expected=new byte[65];Arrays.fill(expected,(byte)9);expected[64]=11;
                assertArrayEquals(expected,received.toByteArray());
            }
        }
    }
    @Test public void cancellationDuringProbeStopsBeforeDtr() throws Exception {
        try(var c=Robolectric.buildActivity(MainActivity.class).setup()){
            StudioUsb link=new StudioUsb(c.get(),null);
            link.exchange(64,(cmd,value,bytes)->{assertEquals(0x22,cmd);assertEquals(0,value);},
                (buf,ms)->{link.close();return -1;},(b,off,n)->{fail("unexpected write");return n;});
        }
    }
    @Test public void usbOtaBindsGenerationAndStopsInBackground() {
        try(var c=Robolectric.buildActivity(MainActivity.class).setup()){
            MainActivity a=c.get();
            StudioUsb link=new StudioUsb(a,null);
            ReflectionHelpers.setField(a,"usb",link);
            ReflectionHelpers.setField(a,"generation",11);
            for(int session:new int[]{10,11}){
                boolean viaUsb=session!=11;
                ReflectionHelpers.callInstanceMethod(a,"transferMode",from(int.class,3),from(boolean.class,true),from(int.class,session),from(boolean.class,viaUsb));
                assertFalse((boolean)ReflectionHelpers.getField(a,"updating"));
            }
            for(boolean active:new boolean[]{true,false,true}){
                ReflectionHelpers.callInstanceMethod(a,"transferMode",from(int.class,4),from(boolean.class,active),from(int.class,11),from(boolean.class,true));
                assertEquals(active,(boolean)ReflectionHelpers.getField(a,"updating"));
                assertEquals(active,(boolean)ReflectionHelpers.getField(link,"transferring"));
                assertNull(ReflectionHelpers.getField(a,"gatt"));
                assertEquals(-1,(int)ReflectionHelpers.getField(a,"mtuRequest"));
            }
            c.pause().stop();
            assertTrue((boolean)ReflectionHelpers.getField(link,"stopped"));
            assertNull(ReflectionHelpers.getField(a,"usb"));
            assertFalse((boolean)ReflectionHelpers.getField(a,"updating"));
        }
    }

    private static final class TestPipe implements StudioUsb.InPipe {
        ByteBuffer buf;
        int submitted,waits,timeouts,cancels,reaps,releases;
        boolean refused,failed;
        byte[] next=new byte[0];
        public boolean queue(ByteBuffer target) {
            assertNull(buf);
            assertTrue(target.isDirect());
            assertEquals(0,target.position());
            assertEquals(64,target.remaining());
            if(refused)return false;
            submitted++;buf=target;return true;
        }
        public boolean complete(int ms) throws TimeoutException {
            waits++;
            assertNotNull(buf);
            if(cancels>0){reaps++;buf=null;return true;}
            if(failed)return false;
            if(timeouts>0){timeouts--;throw new TimeoutException();}
            buf.put(next);buf=null;return true;
        }
        public void cancel(){cancels++;assertNotNull(buf);}
        public void close(){assertNull(buf);releases++;}
    }

    @Test public void idleWaitsKeepExactRequestUntilCompletion() throws Exception {
        var pipe=new TestPipe();var block=new byte[64];var rng=new Random(251);
        try(var source=new StudioUsb.PendingRead(pipe,64)){
            for (int i=0;i<1500;i++){
                int len=i%65;
                byte[] payload=new byte[len];rng.nextBytes(payload);pipe.next=payload;
                int waits=i==0?50:i%5;
                pipe.timeouts=waits;
                for(int k=0;k<waits;k++){
                    assertEquals(-1,source.read(block,new int[]{2,6,80}[k%3]));
                    assertEquals(i+1,pipe.submitted);assertEquals(0,pipe.cancels);
                }
                assertEquals(len,source.read(block,6));
                assertArrayEquals(payload,Arrays.copyOf(block,len));
            }
        }
        assertEquals(1500,pipe.submitted);assertEquals(1,pipe.releases);assertEquals(0,pipe.cancels);
    }
    @Test public void closeReapsOnlyAnOutstandingRequestOnce() throws Exception {
        for (int mode=0;mode<3;mode++) {
            var pipe=new TestPipe();var source=new StudioUsb.PendingRead(pipe,64);
            pipe.timeouts=1;pipe.failed=mode==1;pipe.refused=mode==2;
            if(mode==0)assertEquals(-1,source.read(new byte[64],80));
            else assertThrows(IOException.class,()->source.read(new byte[64],6));
            source.close();source.close();
            assertEquals(mode==2?0:1,pipe.cancels);
            assertEquals(pipe.cancels,pipe.reaps);
            assertEquals(1,pipe.releases);
            assertThrows(IOException.class,()->source.read(new byte[64],80));
        }
    }
    @Test public void zeroLengthAndShortIdleCompletionsDoNotSimulateDetach() throws Exception {
        try(var c=Robolectric.buildActivity(MainActivity.class).setup()){
            var seen=new ArrayList<Integer>();
            var link=new StudioUsb(c.get(),new StudioUsb.Listener(){
                public void opened(){seen.add(-1);}
                public void received(byte[] b){seen.add((int)b[0]);}
                public void failed(String message){fail(message);}
                public void written(int id){seen.add(id);}
            });
            int[] turn={0};
            link.exchange(64,(cmd,value,b)->{},(b,ms)->{
                int t=turn[0]++;
                if(t==30)link.write(91,new byte[]{1,2});
                if(t<55)return 0;
                if(t<100)return -1;
                if(t==100){b[0]=33;return 64;}
                if(t==101){b[0]=44;return 1;}
                org.robolectric.Shadows.shadowOf(Looper.getMainLooper()).idle();
                link.close();return -1;
            },(b,off,len)->len);
            assertEquals(Arrays.asList(-1,91,33,44),seen);
        }
    }
}
