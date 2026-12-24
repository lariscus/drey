import { roundOf, stepFrom, type RoundDock, type RoundFacts, type RoundPanel } from './round';

const open = (id: string): RoundPanel => ({ id, closed: false, folded: false });
const shut = (id: string): RoundPanel => ({ id, closed: true, folded: false });
const rolled = (id: string): RoundPanel => ({ id, closed: false, folded: true });
const dock = (panels: RoundPanel[], over: Partial<RoundDock> = {}): RoundDock => ({ folded: false, band: null, panels, ...over });

const window_: RoundFacts = {
  wholeSpace: false,
  columns: ['one', 'two'],
  left: dock([open('files'), open('find')]),
  bottom: dock([open('terminal')]),
  right: dock([open('assistant'), open('outline')]),
};

const namesOf = (facts: RoundFacts): string[] => roundOf(facts).map((area) => (area.kind === 'space' ? 'space' : area.id));

describe('the F6 round', () => {
  it.each<[string, Partial<RoundFacts>, string[]]>([
    ['everything open', {}, ['files', 'find', 'one', 'two', 'terminal', 'assistant', 'outline']],
    ['a closed panel', { left: dock([open('files'), shut('find')]) }, ['files', 'one', 'two', 'terminal', 'assistant', 'outline']],
    ['a panel folded to its header', { right: dock([rolled('assistant'), open('outline')]) }, ['files', 'find', 'one', 'two', 'terminal', 'outline']],
    ['folded docks', { left: dock([open('files')], { folded: true }), bottom: dock([open('terminal')], { folded: true }) }, ['one', 'two', 'assistant', 'outline']],
    ['a docked editor above the panels', { right: dock([open('outline')], { band: 'docked' }) }, ['files', 'find', 'one', 'two', 'terminal', 'docked', 'outline']],
    ['no column', { columns: [] }, ['files', 'find', 'terminal', 'assistant', 'outline']],
    ['a view in the whole space', { wholeSpace: true }, ['space']],
  ])('%s', (_name, over, expected) => {
    expect(namesOf({ ...window_, ...over })).toEqual(expected);
  });

  it.each<[string, number, number, 1 | -1, number]>([
    ['forward', 3, 0, 1, 1],
    ['forward past the end', 3, 2, 1, 0],
    ['back past the start', 3, 0, -1, 2],
    ['forward from outside', 3, -1, 1, 0],
    ['back from outside', 3, -1, -1, 2],
    ['nothing open', 0, -1, 1, -1],
  ])('steps %s', (_name, length, current, direction, expected) => {
    expect(stepFrom(length, current, direction)).toBe(expected);
  });
});
