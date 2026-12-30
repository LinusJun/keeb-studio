# R10 定制固件发布 · USB 与 BLE

R10 构建 21b9bbfa7310d8ee。下版从 11 开始。标准板使用四向杆和右手 PAW，EC11 的左右索引与相位仅在选配硬件定义中保留，不启用冲突 GPIO。新配置的默认滚动值同步 200。配置映像长度不变，9923 字节偏移原为零，现为仅指针的交换轴开关。启用后若要恢复 R9，先在 R10 关掉它并保存，保留升级前备份。

## 新增发布步骤

- 使用原签名机，固件所有角色完成同一源码指纹构建后再构建 Web，随后签名。发布脚本同时从同一份 UF2 生成签名 .lismota。签名后运行 npm run test:updater。把 dist/update/ota 以只读方式挂载为 /ota，用构建镜像运行 tests/ota_host.py、tests/ota_copy.py、tests/ota_relay.py。前两项分别使用固定的 mbedTLS 库及 ARM 反汇编。用分包回放验证 MTU 23、65、247 与右手模式切换预留。tests-dfu/ota-ui.tsx 只供隔离浏览器模拟。测试代码不进入产品页面。
- 再运行 scripts/build-android.sh，保持 Android 使用本机原有签名。Android 会打包当前 dist 的应用和升级包。后续可在手机选择已签名 .lismota 文件，无需通过重新安装 App 更新固件。网页更新目录需保留 firmware 和 ota 两个子目录。更新主应用界面时还要一起发布 dist 根目录的配置页和资源，单独 promote-update.mjs 只更新 /update。
- 整套发布只在本地生成，不会上传。release 元数据和本地安装器必须与构建号相符。R9 及之前的 archive 保持不动。不得在同一个 R10 版本号下替换不同应用构建。
- OTA 走已解锁的 Studio 连接，分体侧再用经授权的加密连接。USB 首装是信任前提。设备签名检查保护 OTA 包，无法为原厂 USB 启动器增加安全启动能力。用户有 USB 物理访问时仍可手工刷应用。
- 每份 OTA 从 64 字节小端描述符开始，包含 LISMOTA1、角色、版本、兼容号、预留零、起址、长度、CRC32、SHA-256 和 8 字节构建标识。随后是 P-256 签名（64 字节）与应用原始数据。首次 R10 采用原 Web 发布公钥。不要将发布或 APK 签名私钥打包。
- 暂存和 RAM 复制参考 [4mple Lab 提交 84ca8ea](https://github.com/4mplelab/zmk-feature-web-firmware-updater/blob/84ca8ea473e5477d2889f42d2d20ba3fb3d8f9aa/src/self_update.c)。目标为 0x27000 至 0xe4000，不触及 Studio 或蓝牙设置分区。电源和签名校验失败时停在原应用。传输中断后从头重传，内部写入中断可能要 USB 救援。没有建立双镜像回滚。

## R9 历史说明

# LisM 定制版网页更新维护

## 目标与来源

上游 [LisM v2.2.1](https://github.com/4mplelab/zmk-config-LisM/tree/v2.2.1#readme) 提供从 v2.2.0 起使用浏览器升级的流程。这里沿用 [Web Firmware Updater 的串口传输](https://github.com/4mplelab/zmk-feature-web-firmware-updater/blob/main/web/src/core/serial-dfu.ts)，许可与源文件标识见 web-update/NOTICE.txt。应用身份和升级指令是本项目独立协议扩展，只使用本项目的固件与网页。原作者网页不能替此定制固件发布更新。

R9 复用 Seeed 板的 board_cdc_acm_uart。USB 日志、Studio 配置、更新分用不同的 CDC 实例，键盘两半和摇杆不新增 USB HID。右手在独立模式、Home、Work 需要先解锁 Studio，配置未提交、仍在编辑或按键未松开时暂停。更新窗口走 USB DTR，一次性随机值只在 10 秒内有效，防止误命令和旧请求重放。设备应用本身没有安全启动验签。网页只在 HTTPS 或本机可信来源运行。保护发布站点及签名密钥的安全仍然必要。

## 发布新版本

工程目录为并列的 keeb-studio-lism 与 lism-ble-studio-candidate。使用 Node 24、固件工程中固定的 Zephyr SDK 和模块，保留 R8 的校验基线和源码指纹。源码归档补齐 verify_candidate.py 用到的两个本地对照输入。第三方 ZMK/Zephyr 工具链和依赖需要按 build_local.py 的提交自备。

1. 递增固件 source/studio_release.txt 的整数。R9 之后用 10。同一编号禁止发布不同构建。全部使用同一次源码快照构建。运行 build_local.py home work right left joystick circlepad reset 和 tests/verify_candidate.py、tests/verify_web_update.py、tests/run_host.sh、原运行时及省电回归。reset 只用于原有校验流程，绝不能加入网页。
2. 在 keeb-studio-lism 下运行 npm ci、npm run build、npm test。确认前端构建完成后再签名，Vite 构建时会清理 dist。
3. 在原有签名机上运行 `LISM_RELEASE_DATE=YYYY-MM-DD LISM_RELEASE_NOTES='本版说明' node scripts/release-update.mjs`，然后运行 `npm run test:updater`。签名脚本从相邻固件目录读取六种角色的元数据、构建校验和、配置和实际镜像。签名采用 P-256 SHA-256，页面通过 src/update/issuer.ts 中的公钥验签。继续沿用本机 .android-build/signing/lism-web-update.pem，或使用 LISM_SIGNING_KEY 指向权限 0600 的同一私钥。归档与网页都不含私钥。不要重新生成、删除签名目录或上传私钥。
4. 运行 `node scripts/promote-update.mjs ../delivery/LisM_Studio_Web_Current/web/update`。这个命令只写本地静态文件夹，拒绝回退或用同号不同镜像覆盖旧版。它先复核清单和每份 UF2，复制带版本的资源，最后原子替换 firmware/firmware.json。保持该目录和本地启动器的位置不变，重新打开或刷新更新页就能检查新版。
5. 如果另行授权公开托管，可将 dist/update/ 作为独立的 HTTPS 站点或子目录，保留目录末尾斜杠和相对资源路径。仅发布 index.html、当前哈希名的 js/css、NOTICE.txt、签名清单和其中列出的六份 UF2。不要发布整个项目、源码归档、配置备份、日志或签名目录。更新时保留旧文件直到旧页面使用完再归档。禁止让 CDN 长期缓存 firmware.json 与 index.html。

## 代码检查边界

- Seeed 历史设备记录显示 UF2 Bootloader 0.6.1，S140 7.3.0。通过信息块检查目标 FWID 0x0123。非匹配设备停止。Adafruit [0.6.1 入口](https://github.com/adafruit/Adafruit_nRF52_Bootloader/blob/0.6.1/src/main.c) 的 GPREGRET 0x4e 在软件复位后进入串口 DFU。浏览器只会写入应用类型的 START 和数据。Bootloader 确认帧、CRC、重传按 Nordic HCI 实现。
- [0.6.1 单区更新](https://github.com/adafruit/Adafruit_nRF52_Bootloader/blob/0.6.1/lib/sdk11/components/libraries/bootloader_dfu/dfu_single_bank.c#L89-L116) 的 USB 路径把新镜像大小向上取整到整页再擦除。[应用起点](https://github.com/adafruit/Adafruit_nRF52_Bootloader/blob/0.6.1/lib/sdk11/components/libraries/bootloader_dfu/dfu_types.h#L45-L74) 取决于 SoftDevice。R9 应用从 0x27000 开始，最大结束位置为 Work 0xb3d00，不包含该地址。以 4096 字节页推算擦除结束于 0xb4000，早于 Studio 0xe4000、NVS 0xec000、启动器 0xf4000。该推算无法替代对每一块板子实际启动器的验证。
- 更新会话先读设备角色和 ID，在同一端口重新查询并核对身份，等待原应用端口退出，再匹配本轮唯一新增的已授权启动器端口。此时 Web Serial 没有提供芯片 ID。只连接一块目标板这一条件很重要。最后以重启后的身份、版本和构建号核对为准，不能只看传输进度。
- 自动检查使用本机生成的正式构建和隔离模拟串口。前向升级的目标镜像仅在测试内存构造，未签名、未发布，无法在实际网页安装。仍需实机确认固件识别、切换到启动器、重连、USB 驱动、断电恢复、用户设置与密钥保留。
