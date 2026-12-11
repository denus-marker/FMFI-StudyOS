import translations from './translations.json';

export const languages = { ru: 'Русский', en: 'English', uk: 'Українська', sk: 'Slovenčina' };
const saved =
  typeof window === 'undefined' ? null : window.localStorage.getItem('studyos-language');
export const language = saved === 'uk' || saved === 'sk' || saved === 'en' ? saved : 'ru';
export const locale = { ru: 'ru-RU', en: 'en-GB', uk: 'uk-UA', sk: 'sk-SK' }[language];
if (typeof document !== 'undefined') document.documentElement.lang = language;

export function t(key: keyof typeof translations, ...values: unknown[]): string {
  const text = language === 'ru' ? key : translations[key][{ en: 0, uk: 1, sk: 2 }[language]];
  let i = 0;
  return text.replace(/\{\}/g, () => String(values[i++]));
}
