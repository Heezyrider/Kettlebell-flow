import { describe, expect, it } from 'vitest';
import { ET } from './i18n-et';
import { t } from './i18n';

/** Every t('…') key used in the app, read from the source. */
function usedKeys(): string[] {
  const files = import.meta.glob('./*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  const keys = new Set<string>();
  for (const [f, src] of Object.entries(files)) {
    if (f.endsWith('.test.ts') || f.includes('/i18n')) continue;
    for (const m of src.matchAll(/\bt\(\s*(['"])((?:\\.|(?!\1).)*)\1/g)) keys.add(JSON.parse(`"${m[2].replace(/\\'/g, "'").replace(/"/g, '\\"')}"`));
  }
  return [...keys];
}

describe('Estonian', () => {
  it('has an entry for every string the app translates', () => {
    const used = usedKeys();
    expect(used.length).toBeGreaterThan(150);
    const missing = used.filter((k) => !(k in ET));
    expect(missing).toEqual([]);
  });

  it('puts the noun after a number in the right case', () => {
    expect(t('{n} rounds', { n: 1 }, 'et')).toBe('1 seeria');
    expect(t('{n} rounds', { n: 5 }, 'et')).toBe('5 seeriat');
    expect(t('{n} reps', { n: 1 }, 'et')).toBe('1 kordus');
    expect(t('{n} reps', { n: 12 }, 'et')).toBe('12 kordust');
    expect(t('{n} of {total} days', { n: 2, total: 4 }, 'et')).toBe('2 päeva 4-st');
    expect(t('{n} of {total} rounds', { n: 1, total: 5 }, 'et')).toBe('1 seeria 5-st');
  });

  it('keeps English plurals right', () => {
    expect(t('{n} rounds', { n: 1 }, 'en')).toBe('1 round');
    expect(t('{n} rounds', { n: 3 }, 'en')).toBe('3 rounds');
    expect(t('Round {n} of {total}', { n: 2, total: 5 }, 'en')).toBe('Round 2 of 5');
  });
});
