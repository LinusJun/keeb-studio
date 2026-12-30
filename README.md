# LisM Studio R30 · 当前稳定基线

构建号 `1977a927ec4a04b1`，分支 `codex/lism-studio-r30-stable`。本次冻结沿用 R30 镜像与签名。安卓 App 通过 USB 升级固件已由用户实测成功。此次反馈未区分接收器角色，未测量无线长期稳定性、实际延迟和线程栈峰值。原始软件测试报告保留构建时的标记。

[固件及签名包](https://github.com/LinusJun/zmk-config-LisM/tree/codex/lism-studio-r30-stable) · [Web、Android 与本地蓝牙桥](https://github.com/LinusJun/keeb-studio/tree/codex/lism-studio-r30-stable) · [基线与文件摘要](stable.json)

内置签名包为 `1977a927ec4a04b1`，对应 [R30 固件源码](https://github.com/LinusJun/zmk-config-LisM/tree/codex/lism-studio-r30-stable)。Home 和 Work 共用实时键盘样式，保留两种接收器的电量环和角色差异。客户端在「屏幕动画」中按角色、版本、配色和 19 mm 选项选择本地动画，预览期间不向设备写入。Mac 应用保留系统已连接设备的蓝牙直连功能。

## 手机 USB 更新

在 Home、Work 已经运行 R28 或 R29 后，用安卓 R30 App 在手机上确认安装，更新和重启后的版本核验都不需要键盘。应用包名沿用 com.linus.lismstudio，versionCode 为 31。

1. 先保存并备份配置。用数据线直连一只接收器，允许 USB 访问，进入「设备 → USB 固件更新」。
2. 核对角色及随附签名版本，点「检查并更新」和「确认更新此设备」。旧固件 R27 及更早版本首次更新时仍按提示解锁一次。若要完全不使用键盘，可以在电脑上双击接收器 Reset，进入启动盘，复制对应角色的 R30 UF2。
3. 进度到 100% 后保持手机供电和接线，等接收器自动重启。重新连接原接收器，点「核对重启后的版本」。如果回执丢失，先核对，避免重复安装。

只连接可信 USB 主机。固件根据有效 USB Studio 会话和接收器自身角色授权，不能识别手机应用的签名。BLE 和独立网页刷写通道继续执行原有授权。无需更新左右手及摇杆。

## 更新前

请分别备份 Home、Work 及独立右手。配对仍在原设备的 NVS，备份不含密钥。六份常规应用保留设置区和蓝牙身份。不要刷 settings_reset。R30 保留 R26 的配置格式，兼容旧配置读取，保存新版快照后旧固件无法完整读取新格式，请留好升级前的备份。更新时保持供电，看到重启并核对版本后再拔线。没有双应用自动回滚。

保留八层、42 个本体位置、16 个模块位置、23 组默认组合键、Game 的 F/Z 续按、Device Snap、独立 X/Y 补偿和接收器屏幕样式。R26 增加连接诊断、每主机布局、自动选层、分层滚轮、64 步宏等，修复清空动作后的旧引用和加载、保存、断线恢复问题。新映射与输入流不会在更新时自动开启。

编译与软件验证已完成。无线、输入流互操作、耗电和升级保留配对还需用实际设备验证。

## Web 与安卓

需要 Node 24 与 npm。Keebline、更新页、安卓原生传输桥、本地 MCP 和相关测试源码均在本仓库。请先将两个仓库的同名分支分别克隆为相邻的 `firmware` 与 `ui` 目录。

```sh
git clone --single-branch -b codex/lism-studio-r30-stable https://github.com/LinusJun/zmk-config-LisM.git firmware
git clone --single-branch -b codex/lism-studio-r30-stable https://github.com/LinusJun/keeb-studio.git ui
cd ui
npm ci
npm test
npm run build
node scripts/bundle-r30.mjs ../firmware/signed-update
npm run test:updater
python3 scripts/serve_studio.py
```

`signed-update` 来自本次发行包，包含 `firmware/firmware.json`、六个 UF2 和 `ota/` 下对应的签名包。仅开发配置界面时可跳过装包和更新器测试。运行更新器测试前需先装入签名包。打开服务输出的本机地址，用桌面 Chrome 或 Edge 访问。`--update` 进入配套 USB 更新页。局域网明文站点无法代替浏览器要求的本机或安全环境。

### 手机端传输模拟

使用单独的本机 Chrome 测试配置文件，只在回环地址打开调试端口 9326，保留空白页。另开终端运行 `python3 scripts/serve_studio.py --no-open --port 4176`。以下脚本在项目根目录用 Node 24 运行。请把 LISM_AUDIT 指向临时目录，以便保存测试截图。使用固件分支内与 R30 导出结果核对过的三份模型。

```sh
export LISM_AUDIT="$(mktemp -d)"
cp ../firmware/verification/r29/*-model.bin "$LISM_AUDIT/"
for owner in work home; do
  for drop in 0 1; do
    LISM_OWNER="$owner" LISM_USB_UPDATE=1 LISM_USB_DROP_APPLY="$drop" node scripts/check-r30-usb.mjs
  done
  LISM_OWNER="$owner" LISM_USB_UPDATE=1 LISM_LEGACY_USB=1 node scripts/check-r30-usb.mjs
done
LISM_OWNER=work LISM_USB_GLITCH=roll node scripts/check-r30-usb.mjs
LISM_OWNER=work node scripts/check-r30-ble.mjs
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

## 配套工具

安卓项目在 [android](android/)，本地网页启动文件在 [web-package](web-package/)。构建后将 `dist/` 复制为 `web-package/web/` 即可使用。原始签名密钥仅保存在发布环境。使用新密钥构建的 APK 无法直接覆盖原签名应用。

以下步骤假定相关目录尚未创建，并从客户端根目录执行。要复现发行包的预览目录布局，先按固件 README 运行显示测试，再执行 `cp -R tools ../tools` 及 `python3 ../tools/clips.py`。生成器使用 NumPy 和 Pillow，输入在 `../firmware/verification/r29/`，此目录名沿用上一代测试框架。

[Mac 本地网页蓝牙桥](mac/) 依赖相邻的 `ui/dist`。要按原布局构建，在客户端根目录执行 `cp -R mac ../mac`，进入 `../mac`，用 Python 3.12 建立并激活 `.venv`，依次执行以下命令。

```sh
python -m pip install -r requirements.txt
python prepare_build.py
python prepare_assets.py
python setup.py py2app
codesign --force --deep --sign - "dist/LisM Studio.app"
python -m unittest test_bridge
```

此命令使用本机临时签名，未做 Apple 公证。
