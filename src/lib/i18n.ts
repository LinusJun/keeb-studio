import en from '../i18n/en.json' with {type: 'json'};
import zh from '../i18n/zh-CN.json' with {type: 'json'};

/*
 * Upstream message keys are retained for merge compatibility. Both visible languages use a catalog.
 * Tagged templates substitute numbered placeholders. Switching reloads all labels together.
 */
export type Lang = 'zh-CN' | 'en';
const KEY = 'lang';

function initial(): Lang {
  try {
    const v = globalThis.localStorage?.getItem(KEY);
    if (v === 'zh-CN' || v === 'en') return v;
    // Existing upstream installations may have saved Japanese. Migrate only the UI preference.
    if (v === 'ja') globalThis.localStorage?.setItem(KEY, 'zh-CN');
    return 'zh-CN';
  } catch { return 'zh-CN'; }
}
export const lang: Lang = initial();
const dict: Record<string, string> = lang === 'en' ? en : zh;

export function setLang(next: Lang) {
  try { localStorage.setItem(KEY, next); } catch { /* per-viewer convenience */ }
  location.reload();
}

const fill = (s: string, args: unknown[]) => s.replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)] ?? ''));

export function t(text: string, ...args: unknown[]): string;
export function t(parts: TemplateStringsArray, ...args: unknown[]): string;
export function t(text: string | TemplateStringsArray, ...args: unknown[]): string {
  const key = typeof text === 'string' ? text : text.reduce((s, part, i) => s + (i ? `{${i - 1}}` : '') + part, '');
  const fallback = (en as Record<string, string>)[key] ?? key;
  const translated = dict[key] ?? fallback;
  // Never expose untranslated upstream Japanese in the product UI.
  return fill(/[\u3040-\u30ff]/u.test(translated) ? (lang === 'en' ? 'Translation unavailable' : '此项说明暂不可用') : translated, args);
}
