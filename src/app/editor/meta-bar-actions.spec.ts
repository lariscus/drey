import { describe, expect, it, vi } from 'vitest';
import type { MetaBarItem } from '../../../shared/plugin-api/renderer';
import { metaBarActionsOf, metaBarLinesOf } from './meta-bar-actions';

const lookup = (key: string, params?: MetaBarItem['params']): string => (params?.['count'] === undefined ? key : `${key}:${String(params['count'])}`);

describe('the meta bar\'s actions (req-679, req-684)', () => {
  it('draws a plugin button as an icon, the primary one last (nearest the view switch); the base adds none (req-699)', () => {
    const run = vi.fn();
    const release: MetaBarItem = { labelKey: 'concept.build.built', params: { count: 2 }, button: { labelKey: 'concept.build.action', icon: 'hammer', primary: true, run } };
    const other: MetaBarItem = { labelKey: '', button: { labelKey: 'other.action', icon: 'sparkles', run: () => undefined } };
    const actions = metaBarActionsOf({ items: [release, other], lookup });
    expect(actions.map((a) => [a.id, a.label, a.icon, a.primary])).toEqual([
      ['item-1', 'other.action', 'sparkles', false],
      ['item-0', 'concept.build.action:2', 'hammer', true],
    ]);
    actions[1]!.run();
    expect(run).toHaveBeenCalledOnce();
  });

  it('keeps a text button for an item without an icon of the host\'s set', () => {
    const items: MetaBarItem[] = [
      { labelKey: '', button: { labelKey: 'a', run: () => undefined } },
      { labelKey: '', button: { labelKey: 'b', icon: 'no-such-icon', run: () => undefined } },
    ];
    expect(metaBarActionsOf({ items, lookup }).map((a) => a.icon)).toEqual([null, null]);
  });

  it('leaves the text where it is: only items with a message are lines', () => {
    const items: MetaBarItem[] = [{ labelKey: '', button: { labelKey: 'a', run: () => undefined } }, { labelKey: 'concept.build.built' }];
    expect(metaBarLinesOf(items)).toEqual([{ labelKey: 'concept.build.built' }]);
  });

  it('a button with a disabledKey is drawn disabled with the looked-up sentence and is never primary (req-684)', () => {
    const run = vi.fn();
    const off: MetaBarItem = { labelKey: '', params: { count: 3 }, button: { labelKey: 'concept.build.action', disabledKey: 'concept.build.off_analysing', icon: 'hammer', primary: true, run } };
    const on: MetaBarItem = { labelKey: '', button: { labelKey: 'other', run: () => undefined } };
    const actions = metaBarActionsOf({ items: [off, on], lookup });
    expect(actions.map((a) => [a.id, a.primary, a.disabled])).toEqual([
      ['item-0', false, 'concept.build.off_analysing:3'],
      ['item-1', false, null],
    ]);
    expect(metaBarActionsOf({ items: [{ labelKey: '', button: { labelKey: 'x', primary: true, run } }], lookup })[0]).toMatchObject({ primary: true, disabled: null });
  });

  it('a line keeps its tone, link and tail (req-684)', () => {
    const line: MetaBarItem = { labelKey: 'concept.build.analysing', tone: 'busy', link: { text: 'T-1', run: () => undefined }, tailKey: 'concept.build.proposal_tickets' };
    expect(metaBarLinesOf([line])).toEqual([line]);
  });
});
