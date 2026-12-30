# LisM BLE Studio adaptation

Status: 2026-12-16 software-verified candidate delivered locally; no hardware acceptance and no device flashed. The original contract below includes goals not all exposed by the candidate. See `CANDIDATE_20261216.md` for the exact implemented scope, upgrade instructions and limitations.

## User requirements

- Adapt the user's fork of Keeb Studio to their existing LisM functions; exclude LisM Pro.
- Chrome web configuration plus an installable Android configuration app.
- Main keyboard view: 42 body positions. Separate ZeroShift module management for the fixed left 4waystick, right trackball, Home JP19 and CirclePad.
- Preserve all existing input mappings. Module positions stay distinct internally: 42–45 for 4waystick, 46–51 for JP19, 52–57 for CirclePad. Disabling a module must not erase its bindings or bonds. Position 56 has no physical CirclePad press.
- Home and Work Prospector169 receivers and the standalone Right own separate configurations. Left and joystick peripherals do not own the central keymap.
- Preserve the eight layer definitions, latest R8 bindings, 23 combos, five 50 ms Game combos, Device scroll-snap, independent BLE operation, existing bonds, original display features, +8 dBm and two-hour deep sleep.
- Preserve Right PowerFix's scan ownership, cleanup and backoff. Home retains the 15-second joystick discovery window; Work and standalone Right do not use external joysticks.
- User confirmed Android may first switch the target to the phone's existing BLE profile, edit, then switch back to the computer. No simultaneous second configuration host is required.
- Default UI is Simplified Chinese; remove Japanese as a selectable language and translate help, errors and menus. English remains optional.
- User requested the author's 64 KiB settings expansion. Preserve bonds by retaining the original 32 KiB NVS in place and adding a separate 32 KiB Studio snapshot partition; do not directly adopt the destructive upstream relocation.
- Produce the corresponding candidate firmware and APK after implementation and software checks. Do not merge into keymap-editor or alter the frozen validated baseline.

## Pinned starting points

- Web fork: `LinusJun/keeb-studio`, `e7ed93f7c258ac6ffdd58ee2ec9e5adfa64a5aa1`, branch `codex/lism-ble-studio`.
- keebline: `b3bc255f024bc36a2fe6db024c8332cc04fc56cc`.
- Firmware candidate parent: `lism-ble-right-powerfix-20261203/source`, source/build fingerprint `ae7a0211dac114f883c07340b487d7e68aa2af318f6b0e3b98ed53c0776adfdf`.
- Home/Work R8 fingerprint: `d84d799e01445fc0267804f5202c1fea5a92bde91728bda10784d83664cfec4d`.
- ZMK: `9ebbeff0a8b69a42f14aec022cdf16c7a107b9e0`; Zephyr: `10ba6d0cb38bc3d258775d27982f707599320085`.
- Author LisM reference: `4mplelab/zmk-config-LisM@b5135e63fb4653a7372bab2559fc3fc891730c68`.
- Author ZeroShift fork: `4mplelab/zmk-feature-zeroshift@893b94014d4c0dbfba01676fe614e20228bb56db` (`feature/studio-require-unlock`). Require physical Studio unlock for writes.

`firmware-inventory.json` was extracted from emitted Home/Work/R8 Right/PowerFix Right DTS files, with numeric behavior parameters and hashes. All four configurations agree: 464 bindings and 23 combos. It is audit evidence, not a backup import format. Reproduce with:

```sh
python scripts/lism-firmware-inventory.py --project /path/to/LisMProject --output docs/lism-integration/firmware-inventory.json
```

## Connection and ownership

| Owner | Chrome | Android | Configuration scope |
|---|---|---|---|
| Home | Dedicated USB RPC while USB output is selected, or current paired BLE host | Select phone BLE profile, then connect and unlock | Main keys, combos, timing, trackball, left stick, external joysticks, receiver settings |
| Work | Same transport rules | Same phone-profile rule | Main keys, combos, timing, trackball, left stick; external joystick controls unavailable |
| Standalone Right | BLE to current standalone host | Select standalone phone BLE profile, then connect and unlock | Main keys, combos, timing, trackball and left stick |

The Android app shares the TypeScript editor, protobuf and configuration model. Native `BluetoothGatt` supplies byte streams to `createStudioSession`; a WebView alone does not supply Web Bluetooth. Bundle the page locally and restrict the native bridge to its origin. Serialize GATT operations, enable indications with CCCD `02 00`, fragment by confirmed ATT limits, and invalidate pending work on disconnect or permission loss. Import/export uses Android document access rather than assuming browser downloads work in WebView.

All three current central builds advertise `LisM`; name matching is insufficient. Check role capability, device serial, protocol/schema/layout version, current mode and revision. Receiver record slots 1/2 are enrollment order, not inherently Home/Work.

## Feature implementation contract

| Feature | Existing state | Required adaptation |
|---|---|---|
| Key bindings | Static 8×58, Studio disabled | Studio read/edit with 42-position main view and separate module inputs |
| Layer identity | Layer 7 is `reserved`; old 40-position alternative remains | Explicitly expose fixed IDs 0–7; reject incompatible layout switches and destructive reordering |
| Combo | 23 native combos with source-disconnect and Tab cooperation patches | Extend this engine, preserve defaults and layer masks, add bounded runtime slots; do not register a second competing combo listener |
| Hold-tap | `mt`: 220 ms, balanced, prior idle 125 ms; `lt`: 200 ms, tap preferred, quick tap 300 ms | Edit existing behavior instances; preserve hidden flags and disabled values; do not replace the patched engine |
| ZeroShift | Author protocol has left/right slot arrays; saves normally apply after restart | Explicit LisM role adapter; fixed modules and Home external peers are different kinds; preserve bindings and pairing |
| External joystick search | Home boot window 15 seconds; roles 2/3 | Temporary bounded request through existing scanner ownership; do not turn search into permanent polling |
| Trackball | Hardware CPI not explicitly set; existing pointer/scroll behavior | Keep hardware CPI distinct from software multiplier; expose only parameters actually connected to the driver or input path |
| Device/connection/power/display | Custom BLE route, five profiles, display, sleep and scan fixes | Role-aware controls and capability reporting; retain existing admission, output-release and power behavior |
| Macro/tap dance and other author panels | Separate firmware modules; mock availability is not support | Integrate individually where supported; otherwise explicit unsupported state, never simulated successful writes |
| Backup/transfer | Author backup omits some combo/timing state and truncates unsupported imports | Versioned lossless format, stable layer/slot IDs, complete masks and disabled entries, semantic behavior mapping, preview and validation |

No binding may silently become zero because a macro is unknown. Demo data comes from the numeric build inventory. Main view and combo view must display the selected layer; Base labels must not be shown as Game outputs.

## Input, transaction and persistence requirements

1. Preserve combo → hold-tap → keymap/HID ordering, Tab cooperation and source-scoped disconnect cleanup.
2. Changing a binding while its old action is held can strand a release. Configuration writes require a firmware-enforced safe input boundary covering all sources, active and pending combos/hold-taps, captures, timers, replay and mode changes. Check and apply must be mutually exclusive with those paths. Merely queuing work is not proof of exclusion.
3. Bind pending writes to the device session, host/profile and mode generation. Recheck at application time. Reject stale writes and revision conflicts; do not carry drafts across targets.
4. Distinguish accepted, applied and persisted revisions. Disconnect invalidates queued requests but does not automatically roll back active input configuration. Reconnect must read actual dirty state.
5. Save a validated configuration generation including keymap, combos, timing and relevant module preferences. Keep legacy NVS at `0xec000..0xf4000` (8 sectors, CRC off) for bonds and legacy state. Reserve `0xe4000..0xec000` for two 16 KiB Studio snapshot slots; shrink the application to `0x27000..0xe4000`. This is 64 KiB total in two partitions, not upstream's single 64 KiB NVS. Commit only the inactive slot, with payload/header CRC and a last-written marker. Do not register another global settings destination, probe the old data with a 16-sector NVS mount, or automatically erase unknown versions. Normal configuration reset must preserve bonds; the optional destructive reset must explicitly cover both partitions. Historical UF2 may overwrite the new region, so arbitrary downgrade retention is not promised. Audit both UF2 block bounds and bootloader erase behavior before hardware release.
6. Flash work must not run while holding the input lock or block the system input queue waiting for wireless completion. Do not promise that flash writes are physically latency-free.
7. Fix the web save path that ignores `edit.save()` failure and proceeds with runtime saving. Success requires device acknowledgement and readback; partial or timed-out persistence must stay visible.
8. Keep Studio locking and encrypted current-host authorization. Fix the pinned GATT transport's RX-full loop, TX sizing/reference handling and old-session framing before enabling BLE RPC.

## Review and validation status

GPT-6.3 Astra at max effort and an architect completed read-only reviews. Their findings are incorporated above; this does not constitute implementation or hardware validation.

Completed:

- Source/dependency comparison and protocol review.
- Numeric inventory equality across the current three owners and Right PowerFix.
- Original web tests: 42 passed before adaptation.
- Independent web branch and firmware candidate source copy created.

Required before delivery:

- Real connection/read/edit/save/reboot flow through one shared model on Chrome and Android.
- 464-binding and 23-combo default preservation; eight stable layer IDs; module-view mapping tests.
- Actual combo/timing/scroll/module control-path tests, not only UI mocks.
- Held-key edits, pending timers, disconnects, host switches, stale sessions, malformed messages and persistence failure tests.
- Home, Work and Right builds, UF2 partition checks and matched rollback artifacts; APK build and stable signing identity.
- Hardware checks remain separate: BLE/USB enumeration and service caches, reconnect, pairing retention, RF stability, input latency and power consumption.

The frozen `LisM_BLE_Home_Work_Validated_Baseline_20261118` remains unchanged.
