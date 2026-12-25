/** The garden shed of the example: what the notes of some weeks say about one topic. */
import { dailyPath, day } from './dates';

const lines = (...text: string[]): string => `${text.join('\n')}\n`;

const daily = (offset: number, ...body: string[]): [string, string] => [dailyPath(offset), lines(`# ${day(offset)}`, '', ...body)];

export const SHED: Readonly<Record<string, string>> = Object.fromEntries([
  daily(
    -2,
    '## 18:40 #shed',
    '',
    'The foundation slabs are here, 24 of them. Two have chipped corners; they go to the back, where nobody sees them.',
    '',
    'Nothing moves on without the gravel.',
    '',
    `- [ ] Order the gravel, half a cubic metre is enough 📅 ${day(-1)}`,
  ),
  daily(-4, '## 10:15 #shed', '', 'Talked to the neighbours: the hedge may stay open for three weeks, then we plant it anew together. #garden', '', '- [x] Ask the neighbours about the hedge'),
  [
    'Home/Offers.md',
    lines(
      '---',
      `updated: ${day(-7)}T16:20:00`,
      '---',
      '# Offers',
      '',
      '## Wood #shed',
      '',
      'Larch is still the favourite. It needs no paint and turns grey with time.',
      '',
      '- Larch: 1,480 €, two weeks',
      '- Spruce, treated: 960 €, at once',
      '- Douglas fir: 1,310 €, not before February',
      '- Oak: far too expensive',
      '',
      'Delivery to the kerb is included in all of them. The way through the garden is ours.',
      '',
      '- [ ] Roofing felt or sheet metal: compare the prices',
    ),
  ],
  daily(-12, '## 08:20 #shed', '', `- [ ] Measure the window once more 📅 ${day(4)} ⏫`, '', 'Three by two and a half metres, the door to the south.'),
]);
