import {createZmkSource} from '@4mplelab/keebline-zmk';
import {openBrowserSession, selectTarget, type Target, type Discovery} from '@4mplelab/keebline-zmk/browser';
import type {SourceEvent} from '@4mplelab/keebline';
import type {SettingsKind} from '@4mplelab/keebline-zmk';
import type {KeyboardDefinition} from './definitions';
import {t} from './i18n.ts';
import {acquireFromViewer} from './viewer-handoff';
import {cancelAndroidConnect, duringUsbOpen, isAndroidApp, selectAndroidTarget, openAndroidSession, type AndroidTarget} from './android-transport';
import {lismController, wrapLisMSession} from './lism-session';
import type {LisMPointerControl} from './lism-pointer';

export type Transport = 'usb' | 'ble';

export const support = {
  usb: isAndroidApp() || (typeof navigator !== 'undefined' && 'serial' in navigator),
  ble: isAndroidApp() || (typeof navigator !== 'undefined' && 'bluetooth' in navigator),
};

/** One ZMK keyboard over Web Serial or Web Bluetooth. Key press display is off: this app does not show it. */
/**
 * Keymap data from the last connection (fast-keymap reuses it while its fingerprints match).
 * Browser storage only: losing it just means a full read on the next connection.
 */
const browserCache = {
  get(key: string) { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : undefined; } catch { return undefined; } },
  set(key: string, value: unknown) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* full or blocked */ } },
};

export type Diagnostic = {phase: string; message: string; request?: string; elapsedMs?: number; [key: string]: unknown};

export function createKeyboard(listener: (event: SourceEvent) => void, diagnostics?: (event: Diagnostic) => void) {
  // Chirakey lets go of the keyboard first (when the hand-off is on) and gets it back when this session closes.
  let macOpening: AbortController | undefined;
  const open = async (target: unknown) => {
    const handoff = await acquireFromViewer();
    try {
      const usb=(target as {kind?: string}).kind==='android-usb';
      const session = usb || (target as {kind?: string}).kind === 'android-ble'
        ? await openAndroidSession(target as AndroidTarget, diagnostics)
        : await openBrowserSession(target as Target, {diagnostics: diagnostics as never});
      if (handoff) {
        const close = session.close.bind(session);
        session.close = async () => { try { await close(); } finally { handoff.release(); } };
        session.onClose(() => handoff.release());
      }
      try {
        const begin=()=>wrapLisMSession(session,false,usb);
        return usb ? await duringUsbOpen(()=>{void session.close();},begin) : await begin();
      } catch(e) {await session.close().catch(()=>{});throw e;}
    } catch (e) { handoff?.release(); throw e; }
  };
  const real = createZmkSource({open, diagnostics, cache: browserCache, progressive: true, input: false});
  let source = real;
  const off = real.subscribe(listener);
  let offMock = () => {};
  const swap = (next: typeof real) => { if (source !== real && source !== next) void source.disconnect(); source = next; };
  return {
    /** Must run from a user gesture: the browser shows its device picker. 'mock' is the demo keyboard of a definition. */
    async connect(kind: Transport | 'mock', demo?: KeyboardDefinition, discovery?: Discovery) {
      if (kind === 'mock') {
        if (!demo) throw Error('demo: no keyboard definition');
        const {mockSession} = await import('./mock-session');
        const mock = createZmkSource({open: async () => demo.id === 'lism' ? (await import('./mock-lism')).openLisMDemo(demo) : mockSession(demo), input: false});
        offMock(); offMock = mock.subscribe(listener); swap(mock); return mock.connect('mock');
      }
      const target = isAndroidApp() ? await selectAndroidTarget(kind) : await selectTarget(kind as Transport, discovery);
      diagnostics?.({phase: 'app', message: t('機器を選択')});
      swap(real);
      if(target.kind==='mac-ble')macOpening=target.controller;
      try{await source.connect(target);}finally{if(target.kind==='mac-ble' && macOpening===target.controller)macOpening=undefined;}
    },
    /** Keymap changes. Only while connected; writing needs Studio unlocked. */
    editor: () => source.editor(),
    /** ZeroShift (module switching), or null when the firmware has none. */
    zeroshift: () => source.zeroshift(),
    /** A runtime settings module (combo, pointer, encoder…), or null when the firmware has none. */
    settings: (kind: SettingsKind) => source.settings(kind),
    /** The Studio session as it is (a module's embedded settings UI talks to the keyboard through it); the LisM demo also has its own local session. */
    studio: () => {const session = source.studio(); return source === real || lismController(session) ? session : null;},
    /** LisM's implemented pointer options, or an explicitly marked demo controller. */
    lismPointer: () => {
      try { const session = source.studio(); return lismController(session) ?? (session as {lismPointer?: LisMPointerControl}).lismPointer; }
      catch { return undefined; } // The source may close before its status reaches React.
    },
    reload: () => source.reload(),
    disconnect: () => { macOpening?.abort(); if(isAndroidApp())cancelAndroidConnect(); return source.disconnect(); },
    dispose() { macOpening?.abort(); off(); offMock(); void real.disconnect(); return source.disconnect(); },
  };
}
