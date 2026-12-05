/**
 * The app's language: English (the source text) or Estonian.
 *
 * Every user-facing string is written in English and passed through t(). The English text is the key; the
 * Estonian dictionary (i18n-et.ts) maps it to Estonian. Placeholders are written {name}. Phrases whose words
 * change with a number ("1 round" / "5 rounds", "1 ring" / "5 ringi") are functions in both dictionaries.
 */
import { ET } from './i18n-et';

export type Lang = 'en' | 'et';
export type LangPref = 'auto' | Lang;
export type Params = Record<string, string | number>;
export type Entry = string | ((p: Params) => string);

const plural = (n: unknown, one: string, other: string): string => (Number(n) === 1 ? one : other);

/** English phrases whose words follow a number; every other English string is its own key. */
const EN: Record<string, Entry> = {
  'Front (camera)': 'Front',
  'Back (camera)': 'Back',
  '{n} rounds': (p) => `${p.n} ${plural(p.n, 'round', 'rounds')}`,
  '{n} reps': (p) => `${p.n} ${plural(p.n, 'rep', 'reps')}`,
  'reps (caption)': (p) => plural(p.n, 'rep', 'reps'),
  'rounds (caption)': (p) => plural(p.n, 'round', 'rounds'),
  'days (caption)': (p) => plural(p.n, 'day', 'days'),
  '{n} of {total} rounds': (p) => `${p.n} of ${p.total} rounds`,
  '{n} of {total} days': (p) => `${p.n} of ${p.total} days`,
  '{n} training days': (p) => `${p.n} training ${plural(p.n, 'day', 'days')}`,
  '{n} weeks in a row': (p) => `${p.n} ${plural(p.n, 'week', 'weeks')} in a row`,
  '{n} workouts': (p) => `${p.n} ${plural(p.n, 'workout', 'workouts')}`,
  '{n} minutes': (p) => `${p.n} ${plural(p.n, 'minute', 'minutes')}`,
  '{n} seconds': (p) => `${p.n} ${plural(p.n, 'second', 'seconds')}`,
  'reps in {time}': (p) => `${plural(p.n, 'rep', 'reps')} in ${p.time}`,
  'Started today: {n} reps': (p) => `Started today: ${p.n} ${plural(p.n, 'rep', 'reps')}`,
  'Pull the crown out for the {n} rounds left.': (p) => `Pull the crown out for the ${p.n} ${plural(p.n, 'round', 'rounds')} left.`,
  'New marks: {list}': (p) => `${String(p.count) === '1' ? 'New mark' : 'New marks'}: ${p.list}`,
  '{n} rounds done.': (p) => `${p.n} ${plural(p.n, 'round', 'rounds')} done.`,
  'reps a week over the last {n} weeks.': (p) => (Number(p.n) === 4 ? ' reps a week over the last four weeks.' : ` reps a week over the last ${p.n} weeks.`),
};

let current: Lang = 'en';

export function setLang(lang: Lang): void {
  current = lang;
  document.documentElement.lang = lang;
}

export function getLang(): Lang {
  return current;
}

/** "auto" follows the phone: Estonian when any of its preferred languages is Estonian. */
export function resolveLang(pref: LangPref | undefined): Lang {
  if (pref === 'en' || pref === 'et') return pref;
  const langs = typeof navigator !== 'undefined' ? navigator.languages ?? [navigator.language] : [];
  return langs.some((l) => l?.toLowerCase().startsWith('et')) ? 'et' : 'en';
}

/** Translates the English text `en` into `lang` (the app language by default) and fills in {placeholders}. */
export function t(en: string, p: Params = {}, lang: Lang = current): string {
  const entry: Entry = (lang === 'et' ? ET[en] : undefined) ?? EN[en] ?? en;
  const text = typeof entry === 'function' ? entry(p) : entry;
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in p ? String(p[k]) : m));
}

/** The locale for dates and numbers: Estonian formats in Estonian; the phone's own in English. */
export function locale(lang: Lang = current): string | undefined {
  return lang === 'et' ? 'et-EE' : undefined;
}

export const num = (n: number): string => n.toLocaleString(locale());

export const dateText = (d: Date | number, options: Intl.DateTimeFormatOptions): string => new Date(d).toLocaleDateString(locale(), options);

/** The short date used everywhere ("Fri, Dec 4" / "R, 4. dets"). */
export const shortDay = (d: Date | number): string => dateText(d, { weekday: 'short', day: 'numeric', month: 'short' });

/**
 * The language the voice speaks: Estonian only when the phone has an Estonian voice, so an English voice is
 * never asked to read Estonian (it would mangle it). Otherwise the announcements stay in English.
 */
export function voiceLang(): Lang {
  if (current !== 'et' || typeof speechSynthesis === 'undefined') return 'en';
  try {
    return speechSynthesis.getVoices().some((v) => v.lang.toLowerCase().startsWith('et')) ? 'et' : 'en';
  } catch {
    return 'en';
  }
}

/** One workout in a line: "1 of 5 rounds, 120 reps, 14 min" / "1 ring 5-st, 120 kordust, 14 min". */
export function workoutLine(rounds: number, planned: number, reps: number, minutes: number): string {
  const time = minutes < 1 ? t('under 1 min') : t('{n} min', { n: minutes });
  return [t('{n} of {total} rounds', { n: rounds, total: planned }), t('{n} reps', { n: reps }), time].map((x) => x.replace(/ /g, '\u00a0')).join(', ');
}
