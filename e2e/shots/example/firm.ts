/** The workspaces *Nutty Express* (an invented delivery firm) and *Garden* of the example. */
import { day } from './dates';
import { DIAGRAM_SVG, DIAGRAM_XML } from './diagram';

const lines = (...text: string[]): string => `${text.join('\n')}\n`;

/** The paragraph the assistant proposes to tighten. */
export const OPENING =
  'In spring we want to start delivering bakery boxes and roasted nuts by cargo bike in the old town, and we think that three routes should probably be enough for the beginning.';

export const PLAN = 'Launch/Spring launch.md';

export const NUTTY: Readonly<Record<string, string>> = {
  [PLAN]: lines(
    '# Spring launch #nutty/launch',
    '',
    OPENING,
    '',
    '> [!tip] The promise',
    '> Ordered by noon, at the door by five. No van, no parcel box.',
    '',
    '## Start budget',
    '',
    '| Item | Cost |',
    '| --- | ---: |',
    '| Second cargo trailer | 640 |',
    '| Insulated boxes | 215 |',
    '| Flyers and stickers | 180 |',
    '| **Total** | =SUM(Cost) |',
    '',
    '## Before we start',
    '',
    '- [ ] Order the insulated boxes 📅 ' + day(2) + ' ⏫',
    '- [ ] Agree the pickup times with [[Hazel Bakery]] 📅 ' + day(4),
    '- [ ] Print the flyers 📅 ' + day(9) + ' 🔽',
    '- [x] Register the trade name',
    '',
    '## How an order travels',
    '',
    '![Delivery flow](../img/delivery-flow.drawio.svg)',
    '',
    '## Route sheet',
    '',
    '```python',
    'def route_of(postcode):',
    '    """North, river or market: the three rounds."""',
    '    return ROUTES.get(postcode[:4], "market")',
    '```',
  ),
  'Launch/Route plan.md': lines(
    '# Route plan #nutty/routes',
    '',
    'Three rounds, each under an hour. Details of the start in [[Spring launch]].',
    '',
    '| Round | Stops | Rider |',
    '| --- | ---: | --- |',
    '| North | 9 | Sam |',
    '| River | 7 | Jo |',
    '| Market | 11 | Sam |',
    '',
    '- [ ] Ride the river round once in the rain 📅 ' + day(-1) + ' ⏫',
    '- [ ] Time the market round on a Saturday 📅 ' + day(3),
  ),
  'Launch/Opening day.md': lines('# Opening day #nutty/launch', '', 'First round leaves at 13:00. See [[Spring launch]] and the [[Route plan]].', '', '- [ ] Balloons for the trailer'),
  'Customers/Hazel Bakery.md': lines(
    '# Hazel Bakery #nutty/customers',
    '',
    'Family bakery at the north end. Contact: Robin.',
    '',
    'Pickup at 12:30, boxes of six. Part of the [[Spring launch]].',
    '',
    '- [ ] Send Robin the box sizes 📅 ' + day(1),
  ),
  'Customers/Corner Café.md': lines('# Corner Café #nutty/customers', '', 'Orders 3 kg of roasted hazelnuts each Friday. Pays monthly.', '', 'Wants to join the [[Spring launch]] with a lunch box.'),
  'Meetings/Weekly round-up.md': lines('# Weekly round-up', '', '## Decisions', '', '- Start with three routes, see [[Route plan]].', '- No deliveries on Sundays.'),
  'Private/Wages.md': lines('# Wages', '', 'Rider pay per round and holiday days.'),
  'Contracts/Trailer lease.md': lines('# Trailer lease', '', 'Terms of the lease, twelve months.'),
  'img/delivery-flow.drawio.svg': DIAGRAM_SVG,
  'img/delivery-flow.drawio': DIAGRAM_XML,
  'templates/prompts/summary.md': lines('# Short summary', '> Three sentences', '', 'Summarize the attached note in three sentences.'),
};

export const GARDEN: Readonly<Record<string, string>> = {
  'Garden plan.md': lines('# Garden plan', '', 'Tomatoes along the south wall, beans by the fence, lettuce in the half shade.', '', '- [ ] Turn the compost 📅 ' + day(6)),
  'Seed order.md': lines('# Seed order #garden', '', '- Runner beans', '- Lamb’s lettuce', '- Sweet peas'),
};
