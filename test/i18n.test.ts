import {test} from 'node:test';
import assert from 'node:assert/strict';
import en from '../src/i18n/en.json' with {type: 'json'};
import zh from '../src/i18n/zh-CN.json' with {type: 'json'};
import {lang, t} from '../src/lib/i18n.ts';

test('Chinese covers every upstream message and preserves interpolation parameters', () => {
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort());
  for (const [key, value] of Object.entries(en)) {
    const translated = (zh as Record<string, string>)[key];
    assert.equal(/[\u3040-\u30ff]/u.test(translated), false, key);
    assert.deepEqual(translated.match(/\{\d+\}/g)?.sort() ?? [], value.match(/\{\d+\}/g)?.sort() ?? [], key);
    if (value.trim()) assert.ok(translated.trim(), key);
  }
});

test('Chinese is the default and tagged values remain intact', () => {
  assert.equal(lang, 'zh-CN');
  assert.equal(t('左手'), '左手');
  assert.equal(t('保存'), '保存');
  assert.equal(t('接続先 {0}', 5), '配置 5');
});
