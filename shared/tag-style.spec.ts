import { TAG_AUTO_PALETTE, TAG_INK_SHARE, normalizeTagPrefix, resolveTagStyle, tagChipColors } from './tag-style';
import { contrastRatio, mixHex } from './theme-modes';

describe('normalizeTagPrefix', () => {
  it('trims, lower-cases and strips # and trailing slashes', () => {
    expect(normalizeTagPrefix(' Proj/ ')).toBe('proj');
    expect(normalizeTagPrefix('#Status/')).toBe('status');
    expect(normalizeTagPrefix('Proj/Frontend//')).toBe('proj/frontend');
  });

  it('rejects empty or grammar-invalid prefixes', () => {
    expect(normalizeTagPrefix('')).toBeNull();
    expect(normalizeTagPrefix('   ')).toBeNull();
    expect(normalizeTagPrefix('#/')).toBeNull();
    expect(normalizeTagPrefix('42start')).toBeNull();
    expect(normalizeTagPrefix('a//b')).toBeNull();
  });
});

describe('resolveTagStyle', () => {
  const prefixes = [
    { prefix: 'proj', color: '#ff0000' },
    { prefix: 'proj/frontend', color: '#00ff00' },
  ];

  it('the longest matching configured prefix wins', () => {
    expect(resolveTagStyle('proj/frontend/nav', prefixes)).toEqual({
      color: '#00ff00',
      origin: 'configured',
    });
    expect(resolveTagStyle('proj/backend', prefixes)).toEqual({
      color: '#ff0000',
      origin: 'configured',
    });
  });

  it('matches a prefix only at a / boundary, not by string start', () => {
    expect(resolveTagStyle('projection', prefixes).origin).toBe('auto');
  });

  it('falls back to a stable palette color keyed on the first segment', () => {
    const first = resolveTagStyle('xyz/alpha', []);
    const second = resolveTagStyle('xyz/beta', []);
    const expected = TAG_AUTO_PALETTE.indexOf(first.color);
    expect(expected).toBeGreaterThanOrEqual(0);
    expect(second.color).toBe(first.color);
    expect(first.origin).toBe('auto');
  });

  it('bare tags hash themselves but stay deterministic', () => {
    expect(resolveTagStyle('sailing', [])).toEqual(resolveTagStyle('sailing', []));
    expect(TAG_AUTO_PALETTE).toContain(resolveTagStyle('sailing', []).color);
  });
});

describe('tagChipColors', () => {
  it("mixes the ink toward the mode's heading ink over a translucent fill (req-628)", () => {
    expect(tagChipColors('#d5725a')).toEqual({
      fg: `color-mix(in srgb, #d5725a ${TAG_INK_SHARE}, var(--text-heading, #e4e5e7))`,
      bg: 'color-mix(in srgb, #d5725a 16%, transparent)',
    });
  });

  it('reads every auto-palette ink at 4.5:1 on content, chrome and the fill in both modes (req-628)', () => {
    const share = parseInt(TAG_INK_SHARE, 10) / 100;
    const modes = [
      { heading: '#e4e5e7', grounds: ['#0f1012', '#1e1f23', '#2d2e33'] },
      { heading: '#1c1d1f', grounds: ['#fbfbfa', '#f2f2f0', '#e6e6e3'] },
    ];
    for (const { heading, grounds } of modes) {
      for (const hue of TAG_AUTO_PALETTE) {
        const ink = mixHex(hue, heading, 1 - share);
        for (const ground of grounds) {
          expect(contrastRatio(ink, ground), `${hue} on ${ground}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });
});
