import { describe, expect, it } from 'vitest';
import { isHttpAddress } from './web-address';

describe('isHttpAddress (req-808)', () => {
  it('is true for an http or https address, with or without space around it', () => {
    expect(isHttpAddress('https://i3wm.org/docs/userguide.html')).toBe(true);
    expect(isHttpAddress('http://localhost:4200/a?b=1#c')).toBe(true);
    expect(isHttpAddress('  https://i3wm.org  ')).toBe(true);
    expect(isHttpAddress('HTTPS://I3WM.ORG')).toBe(true);
  });

  it('is false for everything else: other schemes, a bare host, an empty address, a space inside', () => {
    for (const url of ['mailto:a@b.io', 'file:///C:/x.md', 'javascript:alert(1)', 'ftp://x.io', 'i3wm.org', '//x.io', 'https://', 'https://a b', '', 'concepts/x.md']) {
      expect(isHttpAddress(url), url).toBe(false);
    }
  });
});
