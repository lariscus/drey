import { describe, expect, it } from 'vitest';
import { addressesIn, addressesTyped, linksOf } from './page-links';

describe('the links of a page', () => {
  it('are whole addresses, from where the page stood', () => {
    const html = `<a class="x" href="/fares?day=1&amp;class=2#car">A</a> <A HREF='times.html'>B</A><a href=https://other.example/x>C</a><area href="map"><a href="mailto:a@b.example">D</a><a href="javascript:go()">E</a><a name="f">F</a>`;
    expect(linksOf(html, 'https://ferries.example/a/b')).toEqual(['https://ferries.example/fares?day=1&class=2#car', 'https://ferries.example/a/times.html', 'https://other.example/x', 'https://ferries.example/a/map']);
  });

  it('follow the first base the page names', () => {
    expect(linksOf('<base href="/en/"><base href="/de/"><a href="fares">A</a>', 'https://ferries.example/a')).toEqual(['https://ferries.example/en/fares']);
  });

  it('cost little on a page of unclosed tags', () => {
    const before = performance.now();
    linksOf('<a '.repeat(700_000), 'https://ferries.example/');
    linksOf('<a href="'.repeat(250_000), 'https://ferries.example/');
    expect(performance.now() - before).toBeLessThan(3000);
  });
});

describe('the addresses of a text', () => {
  it('stand with and without the punctuation behind them', () => {
    expect(addressesIn('1. Fares\n   https://ferries.example/fares?day=1\n   See https://ferries.example/times.')).toEqual(['https://ferries.example/fares?day=1', 'https://ferries.example/times.', 'https://ferries.example/times']);
  });

  it('may be written by a person without a scheme', () => {
    const typed = addressesTyped('Look at ferries.example/fares, please, and at Harbor.Example!');
    expect(typed).toContain('https://ferries.example/fares');
    expect(typed).toContain('http://ferries.example/fares');
    expect(typed).toContain('https://harbor.example/');
    expect(addressesTyped('write to anna@post.example')).toEqual([]);
  });
});
