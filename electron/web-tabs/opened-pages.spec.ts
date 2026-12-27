import { expect, it } from 'vitest';
import { OpenedPages } from './opened-pages';

const at = (index: number): string => `https://fjord.example/page-${index}`;
const asked = (index: number): string => `https://short.example/${index}`;

it('the last 20 pages of a conversation are known, by the address they were asked for as well', () => {
  const pages = new OpenedPages();
  for (let index = 0; index < 22; index++) {
    pages.add('a.md', { address: at(index), html: '' }, asked(index));
  }
  const known = (address: (index: number) => string): number[] => Array.from({ length: 22 }, (_, index) => index).filter((index) => pages.of('a.md', address(index)) !== null);
  expect(known(asked)).toEqual(Array.from({ length: 20 }, (_, index) => index + 2));
  expect(known(at)).toEqual(known(asked));
});

it('a page opened under two addresses is one, and an address that leads elsewhere today names the new page', () => {
  const pages = new OpenedPages();
  pages.add('a.md', { address: at(1), html: '' }, asked(1));
  pages.add('a.md', { address: at(1), html: '' }, asked(2));
  expect([asked(1), asked(2)].map((address) => pages.of('a.md', address)?.address)).toEqual([at(1), at(1)]);
  pages.add('a.md', { address: at(2), html: '' }, asked(1));
  expect(pages.of('a.md', asked(1))?.address).toBe(at(2));
});
