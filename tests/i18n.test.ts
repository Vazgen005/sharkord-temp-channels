import { expect, test } from 'bun:test';
import { isLanguage, language, message, text, type Key } from '../src/i18n';

test('English and Russian catalogs have matching keys and interpolation placeholders', () => {
  expect(Object.keys(text.ru).sort()).toEqual(Object.keys(text.en).sort());
  for (const key of Object.keys(text.en) as Key[]) {
    expect(text.en[key].trim().length).toBeGreaterThan(0);
    expect(text.ru[key].trim().length).toBeGreaterThan(0);
    expect(text.ru[key].match(/\{\w+\}/g) ?? []).toEqual(text.en[key].match(/\{\w+\}/g) ?? []);
  }
});
test('locale detection, unsupported fallback and localized interpolation', () => {
  expect(language('ru-RU')).toBe('ru');
  expect(language('RU_ru')).toBe('ru');
  expect(language('en-US')).toBe('en');
  expect(language('fr')).toBe('en');
  expect(isLanguage('ru')).toBe(true);
  expect(isLanguage({ userId: 9 })).toBe(false);
  expect(message('wait', 'ru', { seconds: 5 })).toBe('Повторите попытку через 5 сек.');
  expect(message('deleteDescription', 'ru', { name: '<Room>' })).toContain('«<Room>»');
});
