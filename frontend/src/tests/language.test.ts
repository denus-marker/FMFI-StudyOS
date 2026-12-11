import { expect, test } from 'vitest';
import translations from '../translations.json';
test('all translated strings retain the same number of placeholders', () => {
  for (const [key, values] of Object.entries(translations)) {
    expect(values).toHaveLength(3);
    for (const s of values) {
      expect(s.trim()).not.toBe('');
      expect(s.split('{}').length).toBe(key.split('{}').length);
    }
  }
});
