import {useEffect, useState} from 'react';
import type {ZeroShift, ZeroShiftDescriptor, ZmkBehavior} from '@4mplelab/keebline-zmk';
import type {KeyboardDefinition} from './definitions';
import type {SocketState} from './modules-view';
import {moduleName} from './modules-view';
import {socketKeyWrites, type KeyWrite} from './socket-keymap';
import type {RawLayer} from './use-editor';
import {t} from './i18n';
import {moduleWrites} from './module-writes';

const halfName = {left: t('左側'), right: t('右側')};
const WATCH_MS = 3 * 60_000;

/**
 * The module picked for each socket, not saved yet. It lives here (not on the モジュール page) so it stays
 * while other pages are open, and the header's 「保存」 counts it, saves it and discards it with the rest.
 */
export function useModuleChanges(p: {
  owner?: object; immediate?: boolean; definition?: KeyboardDefinition; sockets: SocketState[]; zeroshift: (() => ZeroShift | null) | null;
  layers: RawLayer[]; behaviors: ZmkBehavior[]; keymapUnsaved: boolean;
  applyMany: (writes: KeyWrite[]) => Promise<boolean>; saveKeymap: () => Promise<boolean>;
  /** Read the sockets again (after saving, and while a half is to restart). */
  onSaved: () => void;
}) {
  const modules = p.definition?.modules ?? [];
  const [descriptor, setDescriptor] = useState<ZeroShiftDescriptor | null>(null);
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  /** Slots saved in this session, with the module saved: it starts when that half restarts. */
  const [restartPending, setRestartPending] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    setDescriptor(null); setRestartPending(new Map());
    // Opening it throws while the connection is going away (disconnect, reload): then there is nothing to read.
    let z: ZeroShift | null = null;
    try { z = p.zeroshift?.() ?? null; } catch { z = null; }
    if (!z) return;
    let live = true;
    z.describe().then(d => { if (live) setDescriptor(d); }).catch(e => { if (live) setMessage((e as Error).message); });
    return () => { live = false; };
  }, [p.zeroshift]);
  // Keep uncommitted LisM choices across reloads of the same configuration.
  const source = p.immediate ? p.owner : p.sockets;
  useEffect(() => {setChoice({}); setMessage('');}, [source]);
  const effective = p.immediate ? p.sockets.map(s => ({...s, savedType:s.type})) : p.sockets;

  // A half restarting (the peripheral keeps the connection to the PC through the central, so nothing else tells
  // the app): read again every few seconds until each saved module runs, then stop. Each reading is two small
  // requests; only while this tab is shown, and for at most WATCH_MS (then the page's reload button).
  const [watchUntil, setWatchUntil] = useState(0);
  useEffect(() => {
    if (!restartPending.size) return;
    const started = p.sockets.filter(s => restartPending.get(s.slot.id) === s.type).map(s => s.slot.id);
    if (started.length) {
      setRestartPending(r => new Map([...r].filter(([id]) => !started.includes(id))));
      const names = p.sockets.filter(s => started.includes(s.slot.id)).map(s => t`${halfName[s.slot.half]}：${moduleName(p.definition!, s.type)}`);
      setMessage(t`切り替わりました（${names.join(t('、'))}）。`);
      return;
    }
    if (Date.now() > watchUntil) return;
    const timer = setInterval(() => {
      if (Date.now() > watchUntil) { clearInterval(timer); setWatchUntil(0); return; }
      if (document.visibilityState === 'visible') p.onSaved();
    }, 3000);
    return () => clearInterval(timer);
  }, [restartPending, p.sockets, watchUntil]); // eslint-disable-line react-hooks/exhaustive-deps

  const pending = effective.filter(s => choice[s.slot.id] && choice[s.slot.id] !== s.savedType);
  const writesFor = (s: SocketState) => p.immediate ? [] : socketKeyWrites(s.slot, s.savedType, choice[s.slot.id], p.layers, p.behaviors);
  const keyCount = pending.reduce((n, s) => n + writesFor(s).length, 0);
  /** For the list of unsaved changes: 「左側：トラックボール」. */
  const labels = pending.map(s => t`モジュール（${halfName[s.slot.half]}）：${moduleName(p.definition!, choice[s.slot.id])}`);

  const confirmSaved = () => {
    setChoice({});setRestartPending(new Map());setWatchUntil(0);
    if(p.immediate)setMessage('开关已保存，模块键位仍保留。');
    p.onSaved();
  };
  /** Resolves to why it could not save, or undefined when it saved (or had nothing to save). */
  const save = async (commit = true): Promise<string | undefined> => {
    if (!pending.length) return undefined;
    let z: ZeroShift | null = null;
    try { z = p.zeroshift?.() ?? null; } catch { z = null; }
    if (!z || !descriptor) return t('キーボードにつながっていません');
    setBusy(true); setMessage('');
    try {
      const modulePlans = moduleWrites(effective, choice, modules, descriptor);
      // Keymap first: if it fails, the module stays as it was and nothing is half done.
      const writes = pending.flatMap(writesFor);
      if (writes.length && !(await p.applyMany(writes))) throw Error(t('キーマップを書き換えられませんでした'));
      if (!p.immediate && (writes.length || p.keymapUnsaved) && !(await p.saveKeymap())) throw Error(t('キーマップを保存できませんでした'));
      for (const {side, ids} of modulePlans) await z.write(side, ids);
      if (p.immediate) { if (commit) confirmSaved(); return undefined; }
      setRestartPending(r => new Map([...r, ...pending.map(s => [s.slot.id, choice[s.slot.id]] as const)]));
      setWatchUntil(Date.now() + WATCH_MS);
      setMessage(t`保存しました。${pending.map(s => halfName[s.slot.half]).join(t('・'))}の電源を切ってモジュールを付け替え、電源を入れると切り替わります。`);
      p.onSaved();
      return undefined;
    } catch (e) { setMessage((e as Error).message); return (e as Error).message; }
    finally { setBusy(false); }
  };

  /**
   * Saved but not running, and not just saved here: the half started without it. For the trackball the sensor
   * did not answer (the firmware then lets the socket pins go): most likely another module is fitted.
   */
  const failed = p.immediate ? [] : p.sockets.filter(s => s.savedType && s.savedType !== 'none' && s.type === 'none' && !restartPending.has(s.slot.id));

  return {
    immediate: !!p.immediate, available: !!p.zeroshift, failed, restartPending, watching: watchUntil > 0 && restartPending.size > 0,
    /** Read the sockets again now (the page's reload button); also starts watching again while a half is to restart. */
    reload: () => { if (restartPending.size) setWatchUntil(Date.now() + WATCH_MS); p.onSaved(); }, descriptor, choice, pick: (slot: string, type: string) => setChoice(c => ({...c, [slot]: type})),
    pending, writesFor, keyCount, labels, busy, message, save, confirmSaved, revert: () => setChoice({}),
  };
}
export type ModuleChanges = ReturnType<typeof useModuleChanges>;
