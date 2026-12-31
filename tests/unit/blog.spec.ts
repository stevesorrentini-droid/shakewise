import { test, expect } from '@playwright/test';
import { formatPostDate, getPost, POSTS } from '../../src/content/blog';

test.describe('Blog articles', () => {
  test('each has its own address, a real date, and a description Google shows in full', () => {
    expect(new Set(POSTS.map((p) => p.slug)).size).toBe(POSTS.length);
    for (const p of POSTS) {
      expect(p.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(new Date(`${p.published}T00:00:00Z`).toISOString().slice(0, 10)).toBe(p.published);
      if (p.updated) expect(p.updated >= p.published).toBe(true);
      expect(p.description.length).toBeLessThanOrEqual(160);
    }
  });

  test('newest first', () => {
    const dates = POSTS.map((p) => p.published);
    expect(dates).toEqual([...dates].sort().reverse());
  });

  test('an unknown address finds nothing; dates read in plain words', () => {
    expect(getPost('nope')).toBeUndefined();
    expect(formatPostDate('2026-12-30')).toBe('December 30, 2026');
  });
});
