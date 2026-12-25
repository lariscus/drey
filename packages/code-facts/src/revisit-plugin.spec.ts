import { describe, expect, it } from 'vitest';
import { checkChange, parseChange, sentenceOf } from '../../../shared/architecture-change';
import { compareBuilt, type BuiltItem } from '../../../shared/architecture-change/built';
import { compareTrees } from './compare';
import { changeFactsOf } from './facts-for-change';
import { COUNTING, FIRST_CHANGE, FIRST_PLAN, LOG_IN_THE_RULES, LOG_OF_ITS_OWN, REVISIT, REVISIT_FINER, SECOND_CHANGE } from './revisit-plugin.fake';
import { factsOf } from './tiny-tree.fake';

type Files = Readonly<Record<string, string>>;

function built(change: string, from: Files, to: Files, planText = change) {
  const [before, after] = [factsOf(from), factsOf(to)];
  const { items, verdict } = compareBuilt(parseChange(change), compareTrees(before, after, { renames: [], paths: [] }), changeFactsOf(after, []), { base: changeFactsOf(before, []), rules: [], named: new Set(), planText });
  const of = (isWanted: (one: BuiltItem) => boolean): readonly string[] => items.filter(isWanted).map(({ kind, name, label = name, seen }) => `${kind} ${label}${seen === '' ? '' : `: ${seen}`}`);
  return { items, verdict, stops: of(({ standing, level }) => standing === 'missing' || (standing === 'not_planned' && level === 'stop')), open: of(({ standing }) => standing === 'not_proven'), right: of(({ standing }) => standing === 'as_confirmed') };
}
const inside = (name: string): string => `changed, but not what others can use of ${name}. Whether it does now what the plan says is for a review to read.`;

describe('what was built of a real plan', () => {
  it('has nothing to say against the first order: forms of data and other names of the parts are no change of the architecture', () => {
    const { verdict, stops, open, right, items } = built(FIRST_CHANGE, COUNTING, REVISIT, FIRST_PLAN);
    expect(stops).toEqual([]);
    expect(right).toEqual(['new pickDaily', 'edge main side -> pickDaily', 'gone countNote']);
    expect(open).toEqual([`change main side: plugin/main/index.ts ${inside('main side')}`, `change revisit panel and settings: plugin/renderer/index.ts ${inside('revisit panel and settings')}`]);
    expect(verdict).toBe('not_proven');
    expect(items.find(({ name }) => name === 'RevisitChannels')).toMatchObject({ kind: 'new-data', level: 'list', mentioned: 'The main side provides what RevisitChannels lists.' });
  });

  it('finds the log that was put into the picking rules', () => {
    const { verdict, stops, open } = built(SECOND_CHANGE, REVISIT_FINER, LOG_IN_THE_RULES);
    expect([verdict, ...stops]).toEqual(['differs', 'new ShownLog: It stands in plugin/shared/pick.ts.', 'change main side: plugin/main/index.ts was not changed.']);
    expect(open.slice(0, 2)).toEqual(['edge main side -> ShownLog: No use of ShownLog was found in plugin/main/index.ts.', 'edge main side -> pickDaily: main side calls pickDaily, as it did before the change. Whether it hands over shown was not checked.']);
  });

  it('keeps the one connection nobody confirmed after the repair, by the names of the parts and with the sentence that names it', () => {
    const { verdict, stops, right, open, items } = built(SECOND_CHANGE, REVISIT_FINER, LOG_OF_ITS_OWN);
    expect([verdict, ...stops]).toEqual(['differs', 'part-edge picking rules > shown log: plugin/shared/pick.ts > plugin/shared/shown.ts [ShownLog, lastShown]']);
    expect(items.find(({ kind }) => kind === 'part-edge')?.mentioned).toBe('The picking rules take the shown log as an optional input beside the notes and the day.');
    expect(right).toEqual(['new ShownLog', 'edge main side -> ShownLog']);
    expect(open[0]).toBe('edge main side -> pickDaily: main side calls pickDaily, as it did before the change. Whether it hands over shown was not checked.');
  });
});

describe('the same plans before they are confirmed', () => {
  const check = (change: string, from: Files) => checkChange(parseChange(change), changeFactsOf(factsOf(from), []), () => ({ unread: 'not here' })).findings;

  it('calls nothing not found that the plan itself brings', () => {
    const kinds = [...check(FIRST_CHANGE, COUNTING), ...check(SECOND_CHANGE, REVISIT_FINER)].map(({ kind }) => kind);
    expect(kinds.filter((kind) => ['no_member', 'no_component', 'text_names_unknown'].includes(kind))).toEqual([]);
  });

  it('names the files when several export a name, and a text that keeps the form', () => {
    const [first] = check(FIRST_CHANGE, COUNTING).filter(({ kind }) => kind === 'end_twice');
    expect(first === undefined ? '' : sentenceOf(first)).toBe('plugin is exported by several files, and this line does not say which it means: plugin/main/index.ts, plugin/renderer/index.ts. This says it: - edge: plugin in plugin/main/index.ts -> pickDaily: pickDaily');
    const words = FIRST_CHANGE.replace('- edge: plugin -> pickDaily: pickDaily', '- edge: Window side -> Main side: today, opened, postpone, dismiss');
    const refused = check(words, COUNTING).filter(({ weight }) => weight === 'refused').map(sentenceOf);
    const exact = '- edge: plugin in plugin/renderer/index.ts -> plugin in plugin/main/index.ts';
    expect(refused).toEqual([`This line cannot be read: edge: Window side -> Main side: today, opened, postpone, dismiss. It has to look like this: ${exact}. Several files export plugin: plugin/main/index.ts, plugin/renderer/index.ts`]);
    expect(check(words.replace(/^- edge: .*$/m, exact), COUNTING).filter(({ line, kind }) => line === 7 && kind !== 'page_unread')).toEqual([]);
  });
});
