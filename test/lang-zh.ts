// User edition defaults to Chinese, regardless of the build machine's locale.
Object.defineProperty(globalThis, 'navigator', {value: {...globalThis.navigator, language: 'zh-CN'}, configurable: true});
