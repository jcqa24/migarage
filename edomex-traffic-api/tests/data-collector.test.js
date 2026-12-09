import { describe, expect, it } from 'vitest';
import { sources } from '../services/data-collector/src/config/sources.js';

describe('data collector source registry', () => {
  it('starts with an explicit source registry', () => {
    expect(Array.isArray(sources)).toBe(true);
  });

  it('does not contain unverified placeholder endpoints', () => {
    for (const source of sources) {
      expect(source.name).toBeTruthy();
      expect(source.url).toMatch(/^https:\/\//);
    }
  });
});
