import { SUPPORTED_LOCALES } from '../../vendor/packages/shared/src/statics/supported-locales';

// Match the released client's settings key and browser-language fallback.
// The plugin never writes Sharkord's language or stores its own override.
export function clientLocale(document: Document): string {
  const view = document.defaultView;
  try {
    const saved = view?.localStorage.getItem('sharkord-language');
    if (saved && SUPPORTED_LOCALES.includes(saved)) return saved;
  } catch {
    /* Browser storage can be disabled. */
  }
  const navigator = view?.navigator;
  return (
    (navigator?.languages ?? [navigator?.language ?? 'en'])
      .map((locale) => locale.split('-')[0]!)
      .find((locale) => SUPPORTED_LOCALES.includes(locale)) ?? 'en'
  );
}
