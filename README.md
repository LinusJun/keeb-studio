# LisM Studio R27 · 2026-12-30

本分支以 BLE 版 R26 为基础，配套固件标识为 `17993a66bf95ef5b`。普通 LisM 两半可以随同一套键盘在两只 1.69 英寸 Prospector 间切换，保持独立右手模式。Home 另有 JP19 与 CirclePad 开机 15 秒搜索，Work 不连接外置摇杆。不要混刷角色。

[47 项上游对照及限制](UPSTREAM.md) · [固件源码](https://github.com/LinusJun/zmk-config-LisM/tree/codex/lism-studio-r27-ram) · [网页与安卓源码](https://github.com/LinusJun/keeb-studio/tree/codex/lism-studio-r27-ram)

## R27 手机 USB 更新

R27 固件减少常驻内存占用，保留 USB 队列容量、按键、轨迹球及屏幕刷新策略。网页和安卓内置相同的六角色签名包。安卓应用包名仍为 com.linus.lismstudio，versionCode 为 28。

用数据线直连一只已运行兼容更新服务的接收器，允许 USB 访问。进入「设备 → USB 固件更新」，确认随附 R27 和 Home 或 Work 对应，点「检查并更新」。按提示在键盘上解锁，确认更新。传输至 100% 后仍需保持供电，等接收器重启，重新连接并点「核对重启后的版本」。若回执丢失，先核对，不重复发起安装。两半与摇杆请使用对应的 BLE 转发或 UF2。

## 更新前

请分别备份 Home、Work 及独立右手。配对仍在原设备的 NVS，备份不含密钥。六份常规应用保留设置区和蓝牙身份。不要刷 settings_reset。R27 保留 R26 的配置格式，兼容旧配置读取，保存新版快照后旧固件无法完整读取新格式，请留好升级前的备份。更新时保持供电，看到重启并核对版本后再拔线。没有双应用自动回滚。

保留八层、42 个本体位置、16 个模块位置、23 组默认组合键、Game 的 F/Z 续按、Device Snap、独立 X/Y 补偿和接收器屏幕样式。R26 增加连接诊断、每主机布局、自动选层、分层滚轮、64 步宏等，修复清空动作后的旧引用和加载、保存、断线恢复问题。新映射与输入流不会在更新时自动开启。

编译与软件验证已完成。无线、输入流互操作、耗电和升级保留配对还需用实际设备验证。

## Web 与安卓

需要 Node 24 与 npm。Keebline、更新页、安卓原生传输桥、本地 MCP 和相关测试源码均在本仓库。构建命令如下。

```sh
npm ci
npm test
npm run build
node --test tests-dfu/*.test.ts
node scripts/bundle-r27.mjs ../signed-update
python3 scripts/serve_studio.py
```

`signed-update` 来自本次发行包，包含 `firmware/firmware.json`、六个 UF2 和 `ota/` 下对应的签名包。仅开发配置界面时可跳过 `bundle-r27.mjs`，此时没有随附更新包。打开服务输出的本机地址，用桌面 Chrome 或 Edge 访问。`--update` 进入配套 USB 更新页。局域网明文站点无法代替浏览器要求的本机或安全环境。

### 手机端传输模拟

使用单独的本机 Chrome 测试配置文件，只在回环地址打开调试端口 9326，保留空白页。另开终端运行 `python3 scripts/serve_studio.py --no-open --port 4176`。以下脚本在项目根目录用 Node 24 运行。请把 LISM_AUDIT 指向临时目录，以便保存测试截图。旧目录 `test/fixtures/r26` 里的三份配置与 R27 ELF 执行初始化及导出后的结果逐字节相同。

```sh
export LISM_AUDIT="$(mktemp -d)"
cp test/fixtures/r26/*.bin "$LISM_AUDIT/"
for owner in work home; do
  for drop in 0 1; do
    LISM_OWNER="$owner" LISM_USB_UPDATE=1 LISM_USB_DROP_APPLY="$drop" node scripts/check-r27-usb.mjs
  done
done
LISM_OWNER=work LISM_USB_GLITCH=roll node scripts/check-r27-usb.mjs
LISM_OWNER=work node scripts/check-r27-ble.mjs
```

模拟使用真实签名包和通信编解码器，外设回复由脚本提供。还需在手机和接收器上验证供电、升级和重连。

### 安卓打包

先按上面步骤构建网页并放入已验证的更新包。使用 Linux Android SDK 35、Gradle 8.11.1 和 JDK 17。安装 SDK 时请先阅读并接受其许可。以下在项目根目录运行。

```sh
python3 scripts/android-sdk.py
docker run --rm -v "$PWD:/work" -w /work gradle:8.11.1-jdk17 bash scripts/build-android.sh
```

输出在 `android/app/build/outputs/apk/release/app-release.apk`。脚本将 `dist` 复制为内置资源，初次构建会生成个人测试签名，无法覆盖他人签名的安装包。请让密钥留在仓库外。原发行签名与固件签名私钥不会提交。后续由维护者用 `LISM_SIGNING_KEY` 指向外部签名文件，再执行 `node scripts/release-update.mjs ../firmware dist/update/firmware`。签名版本和应用资源需一起更新。

### 使用入口

- 在「连接」查看 RSSI，设置无线功率、广播名、USB 与五个 BLE 配置的键盘布局、Ctrl/Command 和自动层。独立右手走 BLE。新选项点「单独保存此组设置」写入。
- 在「模块」设置分层滚轮与轨迹球。独立设置与顶部的键位草稿分别保存。
- 在「备份」导出同角色完整配置，或用 KeyboardHub 交换固定八层的 42 键布局。交换文件只应用兼容键，保留原切层与解锁位置、模块、组合键和宏。不同角色的完整配置禁止互相覆盖。
- 在「设备」核实固件和更新目标。安卓 USB 直连只升级该接收器。经 BLE 转发可逐一升级两半，需核对第一台重启成功再进行第二台。
- 可选本地助手在 `mcp/` 内执行 `npm ci --omit=dev` 后运行 `node local/server.ts`，在设备页手动连接。仅监听 `127.0.0.1:47322`。建议逐次确认后写入临时键位，再手动保存。手机也可粘贴 JSON 建议。中继须在同一设备运行。
- 加密输入通知与本地改键助手相互独立。前者需额外授权，后者只读取静态布局。

上游文档见 [README.upstream.md](README.upstream.md)。自定义分支以本文件与 [UPSTREAM.md](UPSTREAM.md) 为准。
