package com.linus.lismstudio;

import android.Manifest;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.os.Looper;
import java.time.Duration;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import org.robolectric.util.ReflectionHelpers;
import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class StudioSessionTest {
    private BluetoothGatt install(MainActivity a) {
        shadowOf(a.getApplication()).grantPermissions(
                Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_SCAN);
        BluetoothGatt gatt = BluetoothAdapter.getDefaultAdapter()
                .getRemoteDevice("02:00:00:00:00:01").connectGatt(a, false, new BluetoothGattCallback() {});
        assertNotNull(gatt);
        ReflectionHelpers.setField(a, "gatt", gatt);
        return gatt;
    }
    private BluetoothGatt current(MainActivity a) { return ReflectionHelpers.getField(a, "gatt"); }

    @Test public void briefSwitchKeepsTheSameConnectionAndCancelsTimer() {
        try (var c = Robolectric.buildActivity(MainActivity.class).setup()) {
            MainActivity a = c.get();
            BluetoothGatt original = install(a);
            c.pause().stop();
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(30));
            assertSame(original, current(a));
            c.restart().start().resume();
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(121));
            assertSame(original, current(a));
        }
    }
    @Test public void backgroundExpirationClosesWithoutReopening() {
        try (var c = Robolectric.buildActivity(MainActivity.class).setup()) {
            MainActivity a = c.get();
            install(a);
            c.pause().stop();
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(121));
            assertNull(current(a));
            c.restart().start().resume();
            assertNull(current(a));
        }
    }
    @Test public void backgroundNeverRetainsDiscoveryOrUpdate() {
        for (boolean updating : new boolean[]{true,false}) {
            try (var c = Robolectric.buildActivity(MainActivity.class).setup()) {
                MainActivity a = c.get();
                install(a);
                if (updating) ReflectionHelpers.setField(a, "updating", true);
                else ReflectionHelpers.setField(a, "connecting", 3);
                c.pause().stop();
                assertNull(current(a));
            }
        }
    }
    @Test public void permissionRevokedWhileAwayClosesGatt() {
        try (var c = Robolectric.buildActivity(MainActivity.class).setup()) {
            MainActivity a = c.get();
            install(a);
            c.pause().stop();
            shadowOf(a.getApplication()).denyPermissions(Manifest.permission.BLUETOOTH_CONNECT);
            c.restart().start().resume();
            assertNull(current(a));
        }
    }

    @Test public void negotiatedFrameSizeAppliesOnlyToTheMatchingSession() {
        try (var c = Robolectric.buildActivity(MainActivity.class).setup()) {
            MainActivity a=c.get();
            BluetoothGatt first=install(a), live=install(a);
            BluetoothGattCallback callback=ReflectionHelpers.getField(a, "callbacks");
            ReflectionHelpers.setField(a, "connecting", 19);
            ReflectionHelpers.setField(a, "waitingForStudioMtu", true);
            callback.onMtuChanged(first, 65, BluetoothGatt.GATT_SUCCESS);
            shadowOf(Looper.getMainLooper()).idle();
            assertEquals(19,(int)ReflectionHelpers.getField(a, "connecting"));
            callback.onMtuChanged(live, 517, BluetoothGatt.GATT_SUCCESS);
            shadowOf(Looper.getMainLooper()).idle();
            assertEquals(-1,(int)ReflectionHelpers.getField(a, "connecting"));
            assertEquals(62,(int)ReflectionHelpers.getField(a, "negotiatedPayload"));
            assertFalse((boolean)ReflectionHelpers.getField(a,"waitingForStudioMtu"));
            first.close();
        }
    }
    @Test public void missingMtuCallbackFallsBackWithoutHanging() {
        try (var c = Robolectric.buildActivity(MainActivity.class).setup()) {
            MainActivity a=c.get();
            BluetoothGatt live=install(a);
            ReflectionHelpers.setField(a, "connecting", 20);
            ReflectionHelpers.callInstanceMethod(a, "negotiateStudioPayload",
                ReflectionHelpers.ClassParameter.from(BluetoothGatt.class, live));
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(MainActivity.MTU_GRACE_MS+1));
            assertEquals(-1,(int)ReflectionHelpers.getField(a, "connecting"));
            assertEquals(20,(int)ReflectionHelpers.getField(a, "negotiatedPayload"));
            assertSame(live,current(a));
        }
    }
}
