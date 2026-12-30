package com.linus.lismstudio;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.bluetooth.*;
import android.bluetooth.le.*;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.*;
import android.util.Base64;
import android.webkit.*;
import android.widget.ArrayAdapter;
import java.io.*;
import java.util.*;
import java.util.concurrent.Executors;
import org.json.*;

/** Local editor UI and a bounded, serial GATT / USB byte transport. No keymap semantics here. */
public final class MainActivity extends Activity {
    private static final String ORIGIN = "https://lism.local";
    private static final UUID SERVICE = UUID.fromString("00000000-0196-6107-c967-c5cfb1c2482a");
    private static final UUID RPC = UUID.fromString("00000001-0196-6107-c967-c5cfb1c2482a");
    private static final UUID CCC = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");
    private static final int PERMISSIONS = 10, OPEN_FILE = 11, SAVE_FILE = 12;
    private final Handler main = new Handler(Looper.getMainLooper());
    private WebView web;
    private boolean previewOpen;
    private Runnable removePreviewBack;
    private void closePreview() {
        if (!destroyed && web != null && previewOpen) {
            web.evaluateJavascript("document.querySelector('dialog[data-receiver-preview][open]')?.close()", null);
            setPreviewVisible(false);
        }
    }
    // Scope Android's back gesture to the local preview. Leave the original
    // editor, GATT session, file chooser and USB navigation alone.
    @android.annotation.TargetApi(33)
    private Runnable listenForPreviewBack() {
        android.window.OnBackInvokedDispatcher dispatcher = getOnBackInvokedDispatcher();
        android.window.OnBackInvokedCallback callback = this::closePreview;
        dispatcher.registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, callback);
        return () -> dispatcher.unregisterOnBackInvokedCallback(callback);
    }
    void setPreviewVisible(boolean visible) {
        if (previewOpen == visible || (destroyed && visible)) return;
        previewOpen = visible;
        if (removePreviewBack != null) {
            removePreviewBack.run();
            removePreviewBack = null;
        }
        if (visible && Build.VERSION.SDK_INT >= 33) removePreviewBack = listenForPreviewBack();
    }
    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() {
        if (previewOpen) closePreview();
        else super.onBackPressed();
    }

    private EditorSurface editorSurface;
    private BluetoothAdapter adapter;
    private BluetoothGatt gatt;
    private StudioUsb usb;
    private boolean active() { return gatt!=null || usb!=null; }
    private void connectUsb(int id) {
        if (active() || selecting!=-1 || connecting!=-1) { fail(id,"请先关闭当前配置连接"); return; }
        selectedAddress=null;
        int session=++generation;
        connecting=id;
        usb=new StudioUsb(this,new StudioUsb.Listener() {
            private boolean current() { return session==generation && usb!=null && !destroyed; }
            public void opened() {
                if (!current() || connecting!=id) return;
                connecting=-1;
                ok(id,object("session",session,"name","LisM"));
            }
            public void received(byte[] bytes) {
                if (current() && connecting==-1) send(object("event","data","session",session,
                        "data",Base64.encodeToString(bytes,Base64.NO_WRAP)));
            }
            public void written(int request) {
                if (current() && writing==request) { writing=-1; ok(request,true); }
            }
            public void failed(String reason) { if (current()) close(reason); }
        });
        usb.open();
    }
    private BluetoothGattCharacteristic rpc;
    private int generation, connecting = -1, selecting = -1, writing = -1, exporting = -1;
    private String selectedAddress;
    private byte[] outgoing, exportBytes;
    private int offset, inFlight;
    private int mtuRequest = -1, negotiatedPayload = 20;
    private boolean updating;
    private boolean waitingForStudioMtu;
    static final long MTU_GRACE_MS = 800L;
    private void finishStudioConnect(BluetoothGatt connection) {
        if (connection != gatt || connecting == -1) return;
        waitingForStudioMtu = false;
        int id = connecting;
        connecting = -1;
        // The selected target has already supplied the name. Do not query the
        // system for it again if nearby-device permission was just revoked.
        ok(id, object("session", generation, "name", "LisM"));
    }
    private void negotiateStudioPayload(BluetoothGatt connection) {
        if (connection != gatt || connecting == -1 || waitingForStudioMtu) return;
        if (negotiatedPayload == 20) {
            waitingForStudioMtu = true;
            try {
                if (connection.requestMtu(65)) {
                    // Some stacks don't callback if HID negotiated first. A late
                    // callback can resize future writes but cannot reopen a link.
                    main.postDelayed(() -> {
                        if (connection == gatt && waitingForStudioMtu) finishStudioConnect(connection);
                    }, MTU_GRACE_MS);
                    return;
                }
            } catch (RuntimeException ignored) { /* fall back to 20 bytes */ }
        }
        finishStudioConnect(connection);
    }
    // A brief app switch must not tear down an authenticated configuration session.
    // Only an already-open Studio connection is retained. No scanning or background reconnect.
    static final long BACKGROUND_MS = 120_000L;
    private long backgroundSince = -1;
    private int backgroundSession = -1;
    private final Runnable expireBackground = () -> {
        if (backgroundSince >= 0 && backgroundSession == generation && active())
            close("配置连接已因长时间停留在后台关闭，请重新连接");
    };
    static int otaPayload(int mtu, boolean success) {
        // Three bytes of ATT overhead, and a 65-byte cap on the LisM side.
        return success && mtu >= 23 ? Math.min(65, mtu) - 3 : 20;
    }
    private void transferMode(int id, boolean active, int session, boolean viaUsb) {
        if (session!=generation || !active() || viaUsb!=(usb!=null) || connecting!=-1) {
            fail(id, "升级连接已变化，请重新连接");
            return;
        }
        if (viaUsb) {
            // The already claimed Studio port carries the signed image. No
            // Bluetooth MTU request, port switch or output profile change.
            updating=active;
            usb.transferActive(active);
            web.setKeepScreenOn(active);
            ok(id,true);
            return;
        }
        if (!active) {
            updating = false;
            web.setKeepScreenOn(false);
            ok(id, true);
            return;
        }
        if (gatt == null || connecting != -1 || mtuRequest != -1) {
            fail(id, "请先连接设备");
            return;
        }
        updating = true;
        web.setKeepScreenOn(true);
        if (writing == -1 && negotiatedPayload == 20) {
            mtuRequest = id;
            try {
                if (gatt.requestMtu(65)) {
                    main.postDelayed(() -> {
                        if (mtuRequest == id) { mtuRequest = -1; ok(id, negotiatedPayload); }
                    }, 2800);
                    return;
                }
            } catch (RuntimeException ignored) { }
            mtuRequest = -1;
        }
        ok(id, negotiatedPayload);
    }
    private AlertDialog picker;
    private ArrayAdapter<String> choices;
    private final List<BluetoothDevice> devices = new ArrayList<>();
    private ScanCallback scanner;
    private ValueCallback<Uri[]> fileResult;
    private boolean destroyed, permissionPending, exportPickerPending, exportWriting, exportCancelled;

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        BluetoothManager manager = getSystemService(BluetoothManager.class);
        adapter = manager == null ? null : manager.getAdapter();
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(true);
        web.getSettings().setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.addJavascriptInterface(new Bridge(), "LisMNative");
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                setPreviewVisible(false);
                // A full page reload destroys the JS session. Never leave it holding the native link.
                if (selecting != -1) cancelSelect();
                if (active()) close("配置页已重新载入，请重新连接");
            }
            @Override public void onPageFinished(WebView view, String url) {
                if (local(Uri.parse(url))) syncSystemBarAppearance();
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (local(uri)) return false;
                if (request.isForMainFrame() && "https".equals(uri.getScheme())) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); } catch (Exception ignored) { }
                }
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (!local(uri)) return rejected(403, "Forbidden");
                String path = uri.getPath();
                if (path == null || path.contains("..") || path.indexOf('\\') >= 0) return rejected(400, "Bad Request");
                path = path.replaceFirst("^/", "");
                if (path.isEmpty() || (!path.contains(".") && !path.startsWith("assets/"))) path = "index.html";
                String mime = path.endsWith(".lismota") ? "application/octet-stream" : path.endsWith(".js") ? "application/javascript" : path.endsWith(".css") ? "text/css" : path.endsWith(".svg") ? "image/svg+xml" : path.endsWith(".gif") ? "image/gif" : path.endsWith(".png") ? "image/png" : path.endsWith(".json") ? "application/json" : path.endsWith(".woff2") ? "font/woff2" : "text/html";
                try {
                    WebResourceResponse response = new WebResourceResponse(mime, mime.startsWith("image/") ? null : "UTF-8", getAssets().open(path));
                    response.setResponseHeaders(Collections.singletonMap("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ws://127.0.0.1:47322; frame-src 'none'; object-src 'none'; base-uri 'self'"));
                    return response;
                } catch (IOException error) { return rejected(404, "Not Found"); }
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileResult != null || exportPickerPending || exportWriting) { callback.onReceiveValue(null); return true; }
                fileResult = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try { startActivityForResult(intent, OPEN_FILE); }
                catch (Exception error) { fileResult = null; callback.onReceiveValue(null); }
                return true;
            }
        });
        editorSurface = new EditorSurface(this, web);
        setContentView(editorSurface);
        web.loadUrl(ORIGIN + "/");
    }

    @Override public void onConfigurationChanged(Configuration configuration) {
        super.onConfigurationChanged(configuration);
        // Rotation/unfolding changes the viewport without rebuilding the WebView or GATT session.
        editorSurface.requestApplyInsets();
        web.post(this::syncSystemBarAppearance);
    }

    private void syncSystemBarAppearance() {
        if (destroyed || web == null || !local(Uri.parse(web.getUrl() == null ? "" : web.getUrl()))) return;
        web.evaluateJavascript("""
            (() => {
              if (!window.__lismSyncChrome) {
                const media = matchMedia('(prefers-color-scheme: dark)');
                const sync = () => {
                  const theme = document.documentElement.dataset.theme;
                  window.LisMNative.setAppearance(theme === 'dark' || (!theme && media.matches));
                };
                new MutationObserver(sync).observe(document.documentElement, {attributes:true, attributeFilter:['data-theme']});
                if (media.addEventListener) media.addEventListener('change', sync); else media.addListener(sync);
                window.__lismSyncChrome = sync;
              }
              window.__lismSyncChrome();
            })();
            """, null);
    }

    private static boolean local(Uri uri) { return "https".equals(uri.getScheme()) && "lism.local".equals(uri.getHost()) && (uri.getPort() == -1 || uri.getPort() == 443); }
    private static WebResourceResponse rejected(int code, String reason) { return new WebResourceResponse("text/plain", "UTF-8", code, reason, Collections.emptyMap(), new ByteArrayInputStream(reason.getBytes())); }
    private void send(JSONObject result) {
        main.post(() -> { if (!destroyed && web != null && local(Uri.parse(web.getUrl() == null ? "" : web.getUrl()))) web.evaluateJavascript("window.lismNativeReply && window.lismNativeReply(" + result + ");", null); });
    }
    private JSONObject object(Object... pairs) {
        JSONObject out = new JSONObject();
        try { for (int i = 0; i < pairs.length; i += 2) out.put((String)pairs[i], pairs[i + 1]); } catch (JSONException ignored) { }
        return out;
    }
    private void ok(int id, Object value) { if (id >= 0) send(object("id", id, "ok", true, "value", value)); }
    private void fail(int id, String error) { if (id >= 0) send(object("id", id, "ok", false, "error", error)); }

    private final class Bridge {
        @JavascriptInterface public void setPreviewOpen(boolean visible) {
            main.post(() -> {
                if (!destroyed && web != null && web.getUrl() != null && local(Uri.parse(web.getUrl())))
                    setPreviewVisible(visible);
            });
        }
        @JavascriptInterface public void setAppearance(boolean dark) {
            main.post(() -> {
                if (!destroyed && web != null && editorSurface != null
                    && local(Uri.parse(web.getUrl() == null ? "" : web.getUrl()))) editorSurface.setAppearance(dark);
            });
        }
        @JavascriptInterface public void postMessage(String message) {
            if (message == null || message.length() > 12 * 1024 * 1024) return;
            main.post(() -> {
                if (destroyed || web.getUrl() == null || !local(Uri.parse(web.getUrl()))) return;
                int id = -1;
                try {
                    JSONObject command = new JSONObject(message); id = command.getInt("id");
                    JSONObject args = command.optJSONObject("args"); if (args == null) args = new JSONObject();
                    switch (command.getString("method")) {
                        case "select": select(id); break;
                        case "connectUsb": connectUsb(id); break;
                        case "connect": connect(id, args.getString("address")); break;
                        case "write": write(id, args.getInt("session"), args.getString("data")); break;
                        case "transferMode": transferMode(id, args.getBoolean("active"), args.getInt("session"), args.getBoolean("usb")); break;
                        case "disconnect":
                            if (args.getInt("session") == generation) close("配置连接已关闭");
                            ok(id, true); break;
                        case "cancel": cancel(args.getInt("requestId")); ok(id, true); break;
                        case "export": export(id, args); break;
                        default: fail(id, "不支持的操作");
                    }
                } catch (Exception error) {
                    String reason = "操作失败：" + error.getMessage();
                    if (id >= 0 && (id == connecting || id == writing)) close(reason);
                    else if (id >= 0 && id == selecting) { selecting = -1; cancelSelect(); fail(id, reason); }
                    else fail(id, reason);
                }
            });
        }
    }

    private String[] permissions() { return Build.VERSION.SDK_INT >= 31 ? new String[]{Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT} : new String[]{Manifest.permission.ACCESS_FINE_LOCATION}; }
    private boolean permitted() { for (String permission : permissions()) if (checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) return false; return true; }
    private void select(int id) {
        if (selecting != -1 || active()) { fail(id, "请先关闭当前配置连接"); return; }
        if (adapter == null) { fail(id, "这台设备不支持蓝牙"); return; }
        selecting = id;
        if (!permitted()) { permissionPending = true; requestPermissions(permissions(), PERMISSIONS); return; }
        showPicker();
    }
    @Override public void onRequestPermissionsResult(int request, String[] names, int[] results) {
        super.onRequestPermissionsResult(request, names, results);
        if (request != PERMISSIONS) return;
        permissionPending = false;
        if (selecting == -1) return;
        if (permitted()) showPicker();
        else { fail(selecting, "需要附近设备权限才能连接键盘"); selecting = -1; }
    }
    private void addDevice(BluetoothDevice device, String advertisedName) {
        if (device == null || selecting == -1) return;
        for (BluetoothDevice old : devices) if (old.getAddress().equals(device.getAddress())) return;
        String name = advertisedName != null ? advertisedName : device.getName();
        if (name == null) name = "未命名设备";
        devices.add(device); choices.add(name + "  ·  " + device.getAddress());
    }
    private void showPicker() {
        if (!adapter.isEnabled()) { fail(selecting, "请先打开手机蓝牙"); selecting = -1; return; }
        devices.clear(); selectedAddress = null;
        choices = new ArrayAdapter<>(this, android.R.layout.simple_list_item_1);
        picker = new AlertDialog.Builder(this).setTitle("选择 LisM：先切到手机的 BLE 配置")
            .setAdapter(choices, (dialog, index) -> {
                BluetoothDevice device = devices.get(index);
                int id = selecting; selecting = -1; stopScan();
                selectedAddress = device.getAddress();
                ok(id, object("address", selectedAddress, "name", device.getName() == null ? "LisM" : device.getName()));
            }).setNegativeButton("取消", (dialog, which) -> cancelSelect()).create();
        picker.setOnCancelListener(dialog -> cancelSelect());
        picker.show();
        for (BluetoothDevice device : adapter.getBondedDevices()) if (device.getName() != null && device.getName().toLowerCase(Locale.ROOT).contains("lism")) addDevice(device, null);
        scanner = new ScanCallback() {
            @Override public void onScanResult(int type, ScanResult result) { main.post(() -> { if (scanner == this) addDevice(result.getDevice(), result.getScanRecord() == null ? null : result.getScanRecord().getDeviceName()); }); }
            @Override public void onScanFailed(int code) { main.post(() -> { if (scanner != this) return; if (picker != null && selecting != -1) picker.setTitle("搜索失败（" + code + "），可选择已配对设备"); stopScan(); }); }
        };
        try {
            adapter.getBluetoothLeScanner().startScan(Arrays.asList(new ScanFilter.Builder().setServiceUuid(new ParcelUuid(SERVICE)).build(), new ScanFilter.Builder().setServiceUuid(ParcelUuid.fromString("0000180f-0000-1000-8000-00805f9b34fb")).build()), new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(), scanner);
            final ScanCallback current = scanner;
            main.postDelayed(() -> { if (scanner == current) stopScan(); }, 15000);
        } catch (Exception error) { stopScan(); picker.setTitle("无法搜索，请检查蓝牙权限和系统设置"); }
    }
    private void stopScan() { if (scanner != null) { try { adapter.getBluetoothLeScanner().stopScan(scanner); } catch (Exception ignored) { } scanner = null; } }
    private void cancelSelect() { stopScan(); fail(selecting, "已取消选择"); selecting = -1; if (picker != null) { picker.dismiss(); picker = null; } }
    private void cancel(int id) {
        if (id == selecting) cancelSelect();
        if (id == connecting || id == writing) close("配置操作已超时或取消");
        if (id == exporting) {
            exportCancelled = true;
            if (exportPickerPending) exportBytes = null;
            // Keep this operation reserved until its picker or write callback finishes.
        }
    }

    private void connect(int id, String address) {
        if (active()) { fail(id, "已有配置连接"); return; }
        if (!permitted() || selectedAddress == null || !selectedAddress.equals(address)) { fail(id, "请重新选择设备"); return; }
        selectedAddress = null; generation++; connecting = id;
        gatt = adapter.getRemoteDevice(address).connectGatt(this, false, callbacks, BluetoothDevice.TRANSPORT_LE);
        if (gatt == null) { fail(connecting, "无法建立蓝牙连接"); connecting = -1; }
    }
    private final BluetoothGattCallback callbacks = new BluetoothGattCallback() {
        @Override public void onConnectionStateChange(BluetoothGatt connection, int status, int state) { main.post(() -> {
            if (connection != gatt) return;
            if (status != BluetoothGatt.GATT_SUCCESS || state == BluetoothProfile.STATE_DISCONNECTED) { close("蓝牙已断开（" + status + "）"); return; }
            if (state == BluetoothProfile.STATE_CONNECTED && !connection.discoverServices()) close("无法读取蓝牙服务");
        }); }
        @Override public void onMtuChanged(BluetoothGatt connection, int mtu, int status) { main.post(() -> {
            if (connection != gatt) return;
            negotiatedPayload = otaPayload(mtu, status == BluetoothGatt.GATT_SUCCESS);
            if (waitingForStudioMtu) {
                finishStudioConnect(connection);
                return;
            }
            if (mtuRequest != -1) {
                int id = mtuRequest; mtuRequest = -1; ok(id, negotiatedPayload);
            }
        }); }
        @Override public void onServicesDiscovered(BluetoothGatt connection, int status) { main.post(() -> {
            if (connection != gatt) return;
            BluetoothGattService service = connection.getService(SERVICE);
            rpc = service == null ? null : service.getCharacteristic(RPC);
            int required = BluetoothGattCharacteristic.PROPERTY_INDICATE | BluetoothGattCharacteristic.PROPERTY_WRITE;
            if (status != BluetoothGatt.GATT_SUCCESS || rpc == null || (rpc.getProperties() & required) != required) { close("设备没有可用的 Studio 服务，请确认固件和 BLE 配置"); return; }
            BluetoothGattDescriptor descriptor = rpc.getDescriptor(CCC);
            if (descriptor == null || !connection.setCharacteristicNotification(rpc, true)) { close("无法订阅配置响应"); return; }
            descriptor.setValue(BluetoothGattDescriptor.ENABLE_INDICATION_VALUE);
            if (!connection.writeDescriptor(descriptor)) close("无法开启配置响应");
        }); }
        @Override public void onDescriptorWrite(BluetoothGatt connection, BluetoothGattDescriptor descriptor, int status) { main.post(() -> {
            if (connection != gatt || !CCC.equals(descriptor.getUuid())) return;
            if (status != BluetoothGatt.GATT_SUCCESS) { close("配置响应订阅失败，请确认手机已配对（" + status + "）"); return; }
            negotiateStudioPayload(connection);
        }); }
        @Override public void onCharacteristicChanged(BluetoothGatt connection, BluetoothGattCharacteristic characteristic, byte[] value) { receive(connection, characteristic, value.clone()); }
        @Override public void onCharacteristicChanged(BluetoothGatt connection, BluetoothGattCharacteristic characteristic) {
            if (Build.VERSION.SDK_INT < 33 && characteristic.getValue() != null) receive(connection, characteristic, characteristic.getValue().clone());
        }
        @Override public void onCharacteristicWrite(BluetoothGatt connection, BluetoothGattCharacteristic characteristic, int status) { main.post(() -> {
            if (connection != gatt || characteristic != rpc || writing == -1) return;
            if (status != BluetoothGatt.GATT_SUCCESS) { close("配置发送失败（" + status + "）"); return; }
            offset += inFlight; sendNext();
        }); }
    };
    private void receive(BluetoothGatt connection, BluetoothGattCharacteristic characteristic, byte[] bytes) {
        main.post(() -> { if (connection == gatt && characteristic == rpc && connecting == -1) send(object("event", "data", "session", generation, "data", Base64.encodeToString(bytes, Base64.NO_WRAP))); });
    }
    private void write(int id, int session, String encoded) {
        if (session != generation || (usb==null && (gatt==null || rpc==null)) || connecting != -1) { fail(id, "配置连接已失效"); return; }
        if (writing != -1) { fail(id, "前一条配置尚未发送完成"); return; }
        byte[] bytes = Base64.decode(encoded, Base64.DEFAULT);
        if (bytes.length == 0 || bytes.length > 16384) { fail(id, "配置数据长度无效"); return; }
        writing = id;
        if (usb!=null) { usb.write(id,bytes); return; }
        outgoing = bytes; offset = 0; sendNext();
    }
    private void sendNext() {
        if (offset >= outgoing.length) { int id = writing; writing = -1; outgoing = null; ok(id, true); return; }
        rpc.setWriteType(BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT);
        inFlight = Math.min(negotiatedPayload, outgoing.length - offset);
        rpc.setValue(Arrays.copyOfRange(outgoing, offset, offset + inFlight));
        if (!gatt.writeCharacteristic(rpc)) close("蓝牙发送未能启动");
    }
    private void close(String reason) {
        if (usb!=null) {
            StudioUsb previous=usb;
            usb=null;
            previous.close();
            send(object("event","closed","session",generation,"error",reason));
        }
        BluetoothGatt old = gatt; gatt = null; rpc = null; outgoing = null;
        if (mtuRequest != -1) fail(mtuRequest, reason);
        mtuRequest = -1; negotiatedPayload = 20; waitingForStudioMtu = false; updating = false;
        if (web != null) web.setKeepScreenOn(false);
        fail(connecting, reason); connecting = -1; fail(writing, reason); writing = -1;
        if (old != null) {
            send(object("event", "closed", "session", generation, "error", reason));
            try { old.disconnect(); } catch (Exception ignored) { }
            try { old.close(); } catch (RuntimeException ignored) { }
        }
    }
    private void export(int id, JSONObject args) throws JSONException {
        if (exportPickerPending || exportWriting || fileResult != null) { fail(id, "请先完成当前文件操作"); return; }
        byte[] bytes = Base64.decode(args.getString("data"), Base64.DEFAULT);
        if (bytes.length > 8 * 1024 * 1024) { fail(id, "导出文件超过 8 MB"); return; }
        exporting = id; exportBytes = bytes; exportCancelled = false; exportPickerPending = true;
        String name = args.getString("name").replaceAll("[\\\\/\\r\\n]", "_");
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(args.optString("mime", "application/json")).putExtra(Intent.EXTRA_TITLE, name);
        try { startActivityForResult(intent, SAVE_FILE); }
        catch (Exception error) { exporting = -1; exportBytes = null; exportPickerPending = false; fail(id, "无法打开文件保存窗口"); }
    }
    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        Uri uri = data == null ? null : data.getData();
        if (request == OPEN_FILE && fileResult != null) {
            ValueCallback<Uri[]> callback = fileResult; fileResult = null;
            callback.onReceiveValue(result == RESULT_OK && uri != null ? new Uri[]{uri} : null);
        }
        if (request == SAVE_FILE && exportPickerPending) {
            exportPickerPending = false;
            int id = exporting; byte[] bytes = exportBytes; exportBytes = null;
            if (exportCancelled || result != RESULT_OK || uri == null) {
                exporting = -1;
                if (!exportCancelled) fail(id, "已取消保存");
                return;
            }
            exportWriting = true;
            var executor = Executors.newSingleThreadExecutor();
            executor.execute(() -> {
                String failure = null;
                try (OutputStream stream = getContentResolver().openOutputStream(uri, "wt")) {
                    if (stream == null) throw new IOException("无法打开目标文件");
                    stream.write(bytes);
                } catch (Exception error) { failure = "文件保存失败：" + error.getMessage(); }
                final String errorMessage = failure;
                main.post(() -> {
                    exportWriting = false; exporting = -1;
                    if (!exportCancelled) {
                        if (errorMessage == null) ok(id, true); else fail(id, errorMessage);
                    }
                });
                executor.shutdown();
            });
        }
    }
    @Override protected void onStop() {
        super.onStop();
        if ((usb!=null && usb.waitingPermission() && !isFinishing()) || permissionPending || fileResult != null || exportPickerPending) return;
        cancelSelect();
        if (!active()) return;
        if (isFinishing() || updating || connecting != -1) {
            // Keep existing foreground-only installation and discovery rules.
            close("应用已进入后台，请返回后重新连接");
            return;
        }
        backgroundSince = SystemClock.elapsedRealtime();
        backgroundSession = generation;
        main.removeCallbacks(expireBackground);
        main.postDelayed(expireBackground, BACKGROUND_MS);
    }
    @Override protected void onStart() {
        super.onStart();
        if (backgroundSince < 0) return;
        main.removeCallbacks(expireBackground);
        // Handler uptime excludes deep sleep. Check wall elapsed time again before reuse.
        if (SystemClock.elapsedRealtime() - backgroundSince >= BACKGROUND_MS) expireBackground.run();
        if (backgroundSession == generation) {
            if (gatt != null && !permitted()) close("附近设备权限已关闭，请重新连接");
            send(object("event", !active() ? "closed" : "resumed",
                        "session", backgroundSession, "error", "配置连接已结束，请重新连接"));
        }
        backgroundSince = -1;
        backgroundSession = -1;
    }
    @Override protected void onDestroy() {
        setPreviewVisible(false);
        destroyed = true;
        main.removeCallbacks(expireBackground);
        stopScan();
        close("应用已关闭");
        if (fileResult != null) fileResult.onReceiveValue(null);
        web.removeJavascriptInterface("LisMNative");
        web.destroy();
        super.onDestroy();
    }
}
