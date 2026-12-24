/** The workspace *Notes* of the example: daily notes and what belongs to no project. All of it is invented. */
import { dailyPath, day } from './dates';

const lines = (...text: string[]): string => `${text.join('\n')}\n`;

const daily = (offset: number, ...body: string[]): [string, string] => [dailyPath(offset), lines(`# ${day(offset)}`, '', ...body)];

export const NOTES: Readonly<Record<string, string>> = Object.fromEntries([
  daily(
    0,
    '## 08:40',
    '',
    'Coffee, then the spring launch. The oat cookies from Hazel Bakery arrived: they survive a whole round in the insulated box. #nutty',
    '',
    '- [ ] Call the bike shop about the second trailer 📅 ' + day(0) + ' ⏫',
    '- [ ] Water the seed trays 📅 ' + day(0),
    '- [x] Send the March invoice to Corner Café',
    '',
    '## 12:15',
    '',
    'Lunch walk along the river. Idea for the flyer: *one ride, no van, warm bread*. See [[Flyer ideas]].',
  ),
  daily(-1, '## 17:30', '', 'Planned the beds with Sam. Tomatoes move to the south wall this year. #garden'),
  daily(-2, '## 09:05', '', 'Rain all morning, both riders were late by ten minutes. Note for the route plan.'),
  daily(-5, '## 18:00', '', 'Finished the book on sourdough. Added two titles to [[Reading list]].'),
  daily(-9, '## 10:20', '', 'Dentist moved to next month.'),
  [
    'Flyer ideas.md',
    lines('# Flyer ideas #nutty/marketing', '', '- One ride, no van, warm bread.', '- Your afternoon order, on two wheels.', '- A map of the three routes on the back.'),
  ],
  [
    'Reading list.md',
    lines(
      '# Reading list',
      '',
      '| Title | About | Status |',
      '| --- | --- | --- |',
      '| Bread, slowly | sourdough at home | reading |',
      '| The quiet garden | planting for shade | next |',
      '| Small on purpose | running a tiny business | done |',
      '',
      '- [ ] Return the library books 📅 ' + day(5) + ' 🔽',
    ),
  ],
  ['Home/Bike maintenance.md', lines('# Bike maintenance #home', '', '- Chain: oil every two weeks.', '- Brake pads: check before the spring rounds.', '- [ ] Order a spare inner tube 📅 ' + day(8))],
  ['Home/Lentil soup.md', lines('# Lentil soup #home/cooking', '', 'Red lentils, carrot, cumin, a squeeze of lemon. Ready in half an hour.')],
  ['templates/daily.md', lines('# {{date}}', '', '## Morning', '', '- ', '', '## Evening', '', '- ')],
  ['templates/entry.md', lines('## {{time}}', '')],
  ['templates/Meeting.md', lines('# Meeting {{date}}', '', '## Present', '', '## Decisions', '', '- ')],
  ['templates/Trip.md', lines('# {{title}}', '', '- [ ] Tickets', '- [ ] Bed for the night')],
  [
    'templates/prompts/day-review.md',
    lines('# Day review', '> Sums up the day and names loose ends', '', 'Sum up my day in three sentences. Point out loose ends at the end.'),
  ],
]);
