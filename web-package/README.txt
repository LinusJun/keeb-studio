LisM Studio R30 通用桌面网页
此压缩包为纯网页。需要 Mac 蓝牙直连时，请运行另行提供的 LisM Studio.app，不要同时启动两份本地网页服务。
需要 Python 3。解压后运行 Start_Mac.command 或 Start_Windows.cmd，也可以执行 python3 serve_studio.py。在 Chrome 打开 http://localhost:4178/lism 。按 Control+C 停止服务。
普通蓝牙入口按服务筛选。确认目标槽位和 BLE 高亮，选中可配置的 LisM 后按提示解锁。若 Chrome 无法识别已连接的 GATT 设备，可改用 Mac 应用或 USB。无需忽略设备或重新配对。
Mac 上 Home 和 Work 出现三个 LisM 串口时，网页配置选末尾 6，例如 cu.usbmodem3106。末尾 4 是日志，末尾 1 是电脑固件更新页首次识别接收器用的端口。先保存并断开原配置再切换通道。
内置 R30 签名包，构建号 1977a927ec4a04b1。已使用 R28 或 R29 的键盘只需分别更新 Home、Work 两个接收器。
