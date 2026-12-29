// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { plainCard } from './target-card';

it('a decided card is one quiet line: its icon and title, no text and no button', () => {
  const node = plainCard({ id: 'p-1', kind: 'card', line: true, icon: 'x', title: 'Declined: read a.md', text: 'Why.' });
  expect([node.className, node.dataset['icon'], node.textContent, node.querySelectorAll('svg').length, node.querySelector('button')]).toEqual(['target-card-decided', 'x', 'Declined: read a.md', 1, null]);
});

it('any other card stands as its text', () => {
  const node = plainCard({ id: 'p-2', kind: 'card', title: 'T', text: 'Split it?' });
  expect([node.className, node.dataset['cardId'], node.textContent]).toEqual(['target-card', 'p-2', 'Split it?']);
});
