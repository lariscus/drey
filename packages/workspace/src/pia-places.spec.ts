import { describe, expect, it } from 'vitest';
import { PIA_ACCESS_INITIAL, piaAccessOf, type PiaAccess } from './pia-access';
import { applyMarkChanges, marksOff, marksOnto, marksUnder, piaThrough, piaWithSource, piaWithoutSource, placeOf, type PlacedSource } from './pia-places';

const main: PlacedSource = { key: 'main', path: 'C:\\Notes' };
const acme: PlacedSource = { key: 'Acme', path: 'C:/Notes/Clients/Acme' };
const pia = (folders: PiaAccess['folders'], sources?: PiaAccess['sources']): PiaAccess => ({ default: 'ask', ...(sources === undefined ? {} : { sources }), folders });

/** The lists after a folder of `sources` went from one place to the other. */
function moved(lists: PiaAccess, sources: readonly PlacedSource[], from: string, to: string): PiaAccess {
  const marks = marksUnder(lists, sources, from);
  const on = marksOnto(lists, sources, { marks }, to);
  return applyMarkChanges(applyMarkChanges(lists, on), marksOff(marks, on));
}

describe('a mark follows its folder', () => {
  it('takes the rule of a renamed folder and of every folder below it, all three states', () => {
    const lists = pia({ 'main/Clients/Acme': 'local', 'main/Clients/Acme/Public': 'open', 'main/Clients/Old': 'none', 'main/journal': 'none' });
    expect(moved(lists, [main], 'C:/Notes/Clients', 'C:/Notes/Customers')).toEqual(
      pia({ 'main/Customers/Acme': 'local', 'main/Customers/Acme/Public': 'open', 'main/Customers/Old': 'none', 'main/journal': 'none' }),
    );
  });

  it('keeps old and new rule side by side until the folder has its new name', () => {
    const lists = pia({ 'main/Acme': 'local' });
    const marks = marksUnder(lists, [main], 'C:/Notes/Acme');
    const between = applyMarkChanges(lists, marksOnto(lists, [main], { marks }, 'C:/Notes/Beta'));
    expect(between).toEqual(pia({ 'main/Acme': 'local', 'main/Beta': 'local' }));
  });

  it('takes a change back without touching a rule the owner changed meanwhile', () => {
    const lists = pia({ 'main/Acme': 'local' });
    const on = marksOnto(lists, [main], { marks: marksUnder(lists, [main], 'C:/Notes/Acme') }, 'C:/Notes/Beta');
    expect(applyMarkChanges(applyMarkChanges(lists, on), on, 'was')).toEqual(lists);
    expect(applyMarkChanges(pia({ 'main/Acme': 'local', 'main/Beta': 'none' }), on, 'was')).toEqual(pia({ 'main/Acme': 'local', 'main/Beta': 'none' }));
  });

  it('keeps the mark when only the case of the name changes', () => {
    expect(moved(pia({ 'main/acme': 'local' }), [main], 'C:/Notes/acme', 'C:/Notes/ACME')).toEqual(pia({ 'main/ACME': 'local' }));
  });

  it('lands under the source the new place lies in', () => {
    const repo: PlacedSource = { key: 'repo', path: 'D:/repo' };
    expect(moved(pia({ 'main/Acme': 'local' }), [main, repo], 'C:/Notes/Acme', 'D:/repo/docs/Acme')).toEqual(pia({ 'repo/docs/Acme': 'local' }));
  });

  it('never opens what was closed by a rule left at the new name', () => {
    const lists = pia({ 'main/Acme': 'local', 'main/Beta': 'open', 'main/Beta/x': 'open', 'main/Beta/y': 'none' });
    expect(moved(lists, [main], 'C:/Notes/Acme', 'C:/Notes/Beta')).toEqual(pia({ 'main/Beta': 'local', 'main/Beta/x': 'local', 'main/Beta/y': 'none' }));
  });

  it('takes the marks of a source that lies in the moved folder along', () => {
    const marks = marksUnder(pia({ 'Acme/tax': 'none' }, { Acme: 'local' }), [main, acme], 'C:/Notes/Clients');
    expect(marks.map(({ rel, state }) => [rel, state])).toEqual([['Acme', 'local'], ['Acme/tax', 'none']]);
  });

  it('finds the nearest source, whatever the case and the slashes', () => {
    expect(placeOf([main, acme], 'c:\\notes\\clients\\acme\\Tax')).toEqual({ source: acme, folder: 'Tax' });
    expect(placeOf([main], 'C:/NotesOld')).toBeNull();
  });
});

describe('a marked folder that becomes a source, or stops being one', () => {
  it('keeps its marks under the name of the source, and gives them back', () => {
    const lists = pia({ 'main/Clients/Acme': 'local', 'main/Clients/Acme/tax': 'none', 'main/other': 'open' });
    const added = piaWithSource(lists, [main], acme);
    expect(added).toEqual(pia({ 'Acme/tax': 'none', 'main/other': 'open' }, { Acme: 'local' }));
    expect(piaWithoutSource(added, [main], acme)).toEqual(lists);
  });

  it('stays closed when only a folder above it, or the main folder, is marked', () => {
    expect(piaWithSource(pia({ 'main/Clients': 'local' }), [main], acme).sources).toEqual({ Acme: 'local' });
    expect(piaWithSource({ default: 'ask', sources: { main: 'none' } }, [main], acme).sources).toEqual({ main: 'none', Acme: 'none' });
  });

  it('leaves the lists alone for an open folder, and for one outside every source', () => {
    const lists = pia({ 'main/x': 'local' });
    expect(piaWithSource(lists, [main], acme)).toEqual(lists);
    expect(piaWithSource(lists, [main], { key: 'far', path: 'D:/far' })).toEqual(lists);
    expect(piaWithoutSource(pia({ 'far/x': 'none' }), [main], { key: 'far', path: 'D:/far' })).toEqual(pia({ 'far/x': 'none' }));
  });

  it('keeps a source closed that was closed by the default only', () => {
    const lists: PiaAccess = { default: 'none', sources: { main: 'open' } };
    expect(piaAccessOf(piaWithoutSource(lists, [main], acme), 'main', 'Clients/Acme/x.md')).toBe('none');
  });
});

describe('piaThrough: a folder reached through two sources', () => {
  it('closes a closed source for whoever reads it through the folder around it', () => {
    const lists = pia({ 'Acme/tax': 'none' }, { Acme: 'local' });
    const through = piaThrough(lists, [main, acme], main);
    expect(piaAccessOf(through, 'main', 'Clients/Acme/a.md')).toBe('local');
    expect(piaAccessOf(through, 'main', 'Clients/Acme/tax/a.md')).toBe('none');
    expect(piaAccessOf(through, 'main', 'Clients/b.md')).toBe('ask');
  });

  it('closes a source by the mark the folder around it holds on it, on a folder above it or below', () => {
    const at = (folders: PiaAccess['folders'], path: string): string => piaAccessOf(piaThrough(pia(folders), [main, acme], acme), 'Acme', path);
    expect(at({ 'main/Clients/Acme': 'local' }, 'a.md')).toBe('local');
    expect(at({ 'main/Clients': 'none' }, 'a.md')).toBe('none');
    expect(at({ 'main/Clients/Acme/tax': 'none' }, 'tax/a.md')).toBe('none');
    expect(at({ 'main/Clients': 'none', 'main/Clients/Acme': 'open' }, 'a.md')).toBe('ask');
  });

  it('opens nothing, and lets the own rule of a source stand against a folder further up', () => {
    const own = piaThrough(pia({ 'main/Clients': 'local' }, { Acme: 'open' }), [main, acme], acme);
    expect(piaAccessOf(own, 'Acme', 'a.md')).toBe('open');
    expect(piaThrough({ default: 'ask', sources: { main: 'local' } }, [main, acme], acme).sources).toEqual({ main: 'local' });
    expect(piaThrough(PIA_ACCESS_INITIAL, [main, acme], main)).toBe(PIA_ACCESS_INITIAL);
  });

  it('reads two sources on one folder as the stricter of both', () => {
    const repo: PlacedSource = { key: 'repo', path: 'C:/Notes/' };
    expect(piaAccessOf(piaThrough(pia({ 'repo/x': 'local' }), [main, repo], main), 'main', 'x/a.md')).toBe('local');
  });
});

describe('piaThrough: a folder with two names inside a source', () => {
  const linked: PlacedSource = { key: 'linked', path: 'C:/Notes/open/lk', real: 'C:/Notes/priv' };

  it('closes a marked source under its name and where it really lies', () => {
    const through = piaThrough(pia({ 'linked/deep': 'none' }, { linked: 'local' }), [main, linked], main);
    expect(['open/lk/a.md', 'priv/a.md', 'priv/deep/a.md', 'open/a.md'].map((path) => piaAccessOf(through, 'main', path))).toEqual(['local', 'local', 'none', 'ask']);
  });

  it('closes a source that a rule names by the other of its two names', () => {
    expect(piaAccessOf(piaThrough(pia({ 'main/priv': 'local' }), [main, linked], linked), 'linked', 'a.md')).toBe('local');
    expect(piaAccessOf(piaThrough(pia({ 'main/open': 'none' }), [main, linked], linked), 'linked', 'a.md')).toBe('none');
  });

  it('closes the folder a marked link of the source itself leads to', () => {
    const own: PlacedSource = { ...main, inner: { 'open/lk': 'C:/Notes/priv' } };
    const through = piaThrough(pia({ 'main/open/lk': 'local' }), [own], own);
    expect(['open/lk/a.md', 'priv/a.md', 'b.md'].map((path) => piaAccessOf(through, 'main', path))).toEqual(['local', 'local', 'ask']);
  });
});
