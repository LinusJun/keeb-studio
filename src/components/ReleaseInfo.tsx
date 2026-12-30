import {useId, useRef} from 'react';
import {createPortal} from 'react-dom';
import {lang} from '../lib/i18n';
import {CLIENT_RELEASE} from '../lib/client-release';

const en = lang === 'en';
const sections = en ? [
  ['R30 · Color splashes', 'Home and Work use the status font for key letters and numbers. The key and its center preview light up together with different colors of paint behind them. Scanner restores yellow modifiers, orange Caps and green Num. Each active Bluetooth profile has its own color. R28 and R29 halves and joysticks can stay installed.'],
  ['R29 · Live keyboard', 'Home and Work now show white labels on dark keys, layer colors on press and a brief preview in the center. Each receiver frees 6.5 KiB of static RAM. Update the two receivers one at a time. R28 keyboard halves and joystick modules can stay on R28.'],
  ['R28 · USB receiver updates', 'With R28 or later installed on Home or Work, confirm a direct USB update on Android without pressing any keys. Older receivers need one last unlock to install R28. Keep power connected until restart. BLE still requires unlock.'],
  ['R27 · Phone USB updates', 'All six signed R27 images are included. Back up first. On Android, connect Home or Work by USB, then open Device → USB firmware update. Keep the cable attached after 100% until the receiver restarts. Reconnect and verify R27.'],
  ['R26 · Host settings', 'Open Connection to set an advertised name, per-device transmit power, keyboard layout and Ctrl / Command rules. Modules now selects a scroll mode per layer. Backup includes Game holds and receiver display preferences.'],
  ['Android USB · R25.1', 'In R25.1 the app keeps the USB read open between packets and retries selected read-only requests. If samples are missing, restart Auto setup without leaving the editor.'],
  ['Android USB update', 'In Device, update the directly connected Home or Work receiver. Confirm its role on your phone, then leave it powered until it restarts. Reconnect to verify the device and build.'],
  ['USB · R25', 'Update the Home or Work receiver to R25 using Bluetooth OTA or its UF2 file. This fixes a startup failure that left the Studio USB port unresponsive. Android can retry the initial device and service queries. No reset or re-pairing is required.'],
  ['Trackball · R24', 'Update Home, Work and the right half for standalone use. In Modules, adjust rotation or roll the ball up and down, then sideways. Review and save for each controller. Vertical correction starts off. Weak, medium and strong reduce sideways drift near vertical without changing scrolling.'],
  ['Receiver display', 'R23 uses sky blue for a connected BLE host and warm orange for USB in Scanner. A paired slot waiting to reconnect stays darker blue. The keyboard, battery rings and Classic colors are unchanged.'],
  ['USB on Android', 'Plug in a Home or Work receiver running R16 or later and allow USB access. No unlock keys are needed for configuration. Use trusted USB hosts. BLE still requires the original unlock.'],
  ['Screen animation', 'Preview Home or Work offline from the start page or Device. The animation uses a simulated 19 mm trackball layout. Each receiver keeps its own display preference.'],
  ['Configuration recovery', 'R14 fixes configuration startup on Home, Work and the standalone right half. If R12 stays at revision zero, install the matching UF2 over USB. Keep your pairings.'],
  ['Studio connection', 'For BLE, connect and unlock when prompted. If the editor does not open, check the lock without reconnecting. Android keeps the configuration session for up to two minutes during a brief app switch.'],
  ['Game · Double-tap hold', 'Open Timing to configure F and Z independently. Press twice within 250 ms to hold for 1.5 seconds by default. In R14, both Z keys work. A single press preserves the timer and another double tap starts a fresh hold.'],
  ['Keymap', 'See a key’s action, search across categories, and pick actions by icon. Change hold, combo, macro and tap dance colours in Settings.'],
  ['Trackball', 'Compare X and Y with a circle, adjust each axis and swap axes. Apply to try, then save. The diagram supports 12, 14 and 19 mm.'],
  ['R26 · Editor', 'Macros support 64 steps and paired key presses. Use Device for optional local MCP and sequential left/right updates. Back up before upgrading. R25 cannot read a snapshot saved by R26.'],
  ['Compatibility', 'R8 introduced the expanded configuration. R9 adds web USB updates. R10 adds Bluetooth updates and axis swap. R11 reduces receiver RAM use without changing key mappings.'],
  ['How to update', 'Back up and save first. Select one device and check its role. R10 and later can use Bluetooth on supported targets. For first installation or recovery, use the matching USB image on a computer.'],
] : [
  ['R30 · 多彩泼墨', 'Home 和 Work 的键盘字母与数字改用顶栏同款字体。按键与中央弹字同步高亮，背景泼墨逐次换色。Scanner 顶栏的修饰键亮黄，CAP 橙色，NUM 薄荷绿。右下角 1–5 选中时分别为天蓝、薄荷绿、亮黄、玫粉和淡紫。左右手、摇杆已装 R28 或 R29 的可继续使用。'],
  ['R29 · 实时键盘', 'Home 和 Work 使用深色键帽、白色字母和英文长按标记。按键按层着色，键盘中间短暂显示键名。每只接收器节省 6.5 KiB 静态内存。请分别更新两只接收器，已装 R28 的左右手和摇杆无需更新。'],
  ['R28 · 手机 USB 更新', 'Home 或 Work 装好 R28 后，手机 USB 直连更新和核对版本只需在 App 操作。旧版首次升级仍需按键解锁一次，也可用电脑刷对应 UF2。传输后请保持供电直至重启。蓝牙更新仍需解锁。'],
  ['R27 · 内存优化与手机更新', '内置六份 R27 签名固件。先备份配置，再用安卓手机 USB 直连 Home 或 Work，打开「设备 → USB 固件更新」。传输到 100% 后保持接线，等接收器重启，再重连核对 R27。'],
  ['R26 · 无线与主机', '连接页可读信号、改广播名、分别设置功率以及 USB 和蓝牙槽位的 US／JIS、Ctrl／Command 规则。模块页可按层设置滚动。完整备份包含 Game 续按和接收器显示选项。升级时请保留现有配对。'],
  ['安卓 USB · R25.1', '连续接收 USB 数据，部分只读查询超时会自动重试。轨迹缺少样本时保留配置页面，点「自动设置」即可重新测量。'],
  ['安卓 USB 固件更新', '用数据线连接 Home 或 Work，打开「设备 → USB 固件更新」。核对目标并在手机上确认。进度 100% 后仍需写入，请在接收器重启并恢复状态页后重新连接核对版本。'],
  ['USB · R25', '修复 Home 和 Work 接收器启动后 USB 配置串口无响应的问题。请通过蓝牙 OTA 或对应的 UF2 更新接收器。安卓端可自动重试最初的两项查询。无需清除配对或重刷左右手。'],
  ['轨迹球 · R24', '更新 Home、Work 和独立模式右手。在模块页调整角度，或上下、左右滚动轨迹球自动测量。垂直校正有关闭、弱、中、强四档，默认关闭。核对建议后单独保存到当前主控，滚轮与 Snap 保持原样。'],
  ['屏幕配色', 'R23 的 Scanner 配色用天蓝色显示已连接的 BLE，等待回连时用较深的蓝色。USB 高亮改为暖橙色。键盘、八层按下色、电量环和经典配色保持原样。'],
  ['手机 USB 直连', '插入装有 R16 或更新版本的 Home 或 Work，点击「通过 USB 连接」，允许系统访问即可配置。只接入信任的 USB 主机。蓝牙连接仍需按键解锁。'],
  ['屏幕动画', '在首页或「设备 → Prospector 屏幕」可离线查看 Home 和 Work 的模拟动画。默认显示实时键盘布局和按键高亮。如需柱状图，请在「设备」里关闭「实时键盘布局」。Home 和 Work 分别保存显示偏好。独立模式保持原样。'],
  ['配置读取修复', 'R14 修复了 Home、Work 和独立右手的配置启动问题。若 R12 修订号一直为 0，请用 USB 手动刷入对应主控的 UF2，无需清除配对。'],
  ['配置连接', '蓝牙连接后按提示解锁。未自动进入时可检查解锁状态。安卓短暂切换应用时，配置连接最多保留两分钟。'],
  ['Game 层双击续按', '在「时间参数」中独立设置 F、Z。250 毫秒内按两次，默认续按 1.5 秒。摇杆左侧新增 Z。续按时单击保持原计时，再双击重新触发。'],
  ['按键编辑', '选中按键即可预览当前动作，按图标选择功能，或跨类别搜索按键。在「设置」里可分别调整长按、组合键、宏和多次轻点的图例颜色。'],
  ['轨迹球', '在「模块」中画圈测量横纵比例，也可手动设置 X、Y 倍率和交换轴。点击「应用」试用，满意后保存。球体示意尺寸有 12、14 和 19 mm。'],
  ['R26 · 编辑与更新', '宏最多 64 步，可成对按下和释放。设备页支持本地 MCP 和左右手顺序更新。请先备份，R25 无法读取经 R26 保存的新格式配置。'],
  ['固件兼容性', 'R8 支持扩展配置，R9 增加网页 USB 更新，R10 增加蓝牙更新和交换轴。R11 优化接收器内存占用，沿用原键位。'],
  ['更新步骤', '先保存并备份配置，再核对目标角色。已装 R10 或以上的兼容设备可在「设备」中逐台蓝牙更新。首次安装或恢复时，请在电脑上选择对应角色的 USB 固件。'],
];

export function ReleaseInfo() {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  return <>
    <button type="button" className="inline-flex shrink-0 items-center gap-2 text-sm font-medium text-text hover:underline"
      onClick={() => ref.current?.showModal()} aria-haspopup="dialog">
      <span className="rounded-md border border-line bg-ground px-2 py-0.5 text-xs tabular-nums">R{CLIENT_RELEASE}</span>
      {en ? 'What’s new' : '更新说明'}
    </button>
    {createPortal(<dialog ref={ref} aria-labelledby={id}
      className="m-auto max-h-[85dvh] w-[min(92vw,34rem)] overflow-auto rounded-2xl border border-line bg-panel text-text shadow-xl backdrop:bg-black/40">
      <div className="sticky top-0 flex items-center justify-between gap-4 border-b border-line bg-panel px-5 py-4">
        <h2 id={id} className="text-lg font-bold">LisM Studio · R{CLIENT_RELEASE}</h2>
        <button type="button" className="rounded-lg border border-line px-3 py-2 text-sm" onClick={() => ref.current?.close()}>{en ? 'Close' : '关闭'}</button>
      </div>
      <div className="space-y-4 p-5 text-sm leading-relaxed">
        <div className="text-muted">2026-12-31 · {en ? 'Adapted from Keeb Studio 1.9.3' : '适配 Keeb Studio 1.9.3 · LisM v2.4.0'}</div>
        {sections.map(([title, text]) => <section key={title}><h3 className="mb-1 font-semibold">{title}</h3><p className="text-muted">{text}</p></section>)}
      </div>
    </dialog>, document.body)}
  </>;
}
