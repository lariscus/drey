import type { DecisionChange, FormatChange, GonePackage, NewPackage } from './change';
import { own, type DocumentFacts, type FormatFact, type TreeFacts } from './facts';
import type { PartMap } from './part-map';

const NO_FORMAT: FormatFact = { keys: [], places: [] };
const without = (names: readonly string[], known: readonly string[]): string[] => names.filter((name) => !known.includes(name));

/** What the format descriptions name now and before. A key that only stands in another description is neither new nor gone. */
export function formatChanges(before: DocumentFacts, after: DocumentFacts, map: PartMap): FormatChange[] {
  const of = (facts: DocumentFacts): [string, FormatFact][] => Object.entries(facts.formats).filter(([file]) => map.isFormat(file));
  const everywhere = { oldKeys: of(before).flatMap(([, format]) => format.keys), newKeys: of(after).flatMap(([, format]) => format.keys), oldPlaces: of(before).flatMap(([, format]) => format.places) };
  const files = [...new Set([...of(before), ...of(after)].map(([file]) => file))].sort();
  return files.flatMap((file): FormatChange[] => {
    const [old, now] = [own(before.formats, file) ?? NO_FORMAT, own(after.formats, file) ?? NO_FORMAT];
    const change = {
      file,
      keysNew: without(now.keys, everywhere.oldKeys),
      keysGone: without(old.keys, everywhere.newKeys),
      placesNew: without(now.places, everywhere.oldPlaces),
    };
    return change.keysNew.length + change.keysGone.length + change.placesNew.length === 0 ? [] : [change];
  });
}

export function decisionChanges(before: DocumentFacts, after: DocumentFacts, nowAt: (file: string) => string): DecisionChange[] {
  const old = new Map(Object.entries(before.decisions).map(([file, decision]) => [nowAt(file), decision]));
  return Object.entries(after.decisions).flatMap(([file, now]): DecisionChange[] => {
    const was = old.get(file);
    if (was === undefined) {
      return [{ file, what: 'new', before: '', after: now.status }];
    }
    if (was.status !== now.status) {
      return [{ file, what: was.status === '' ? 'text' : 'status', before: was.status, after: now.status }];
    }
    return was.decision === now.decision ? [] : [{ file, what: 'text', before: was.status, after: now.status }];
  });
}

export function newPackages(before: TreeFacts, after: TreeFacts): NewPackage[] {
  return Object.entries(after.packages).flatMap(([name, now]) => {
    const was = own(before.packages, name);
    return was === undefined || (was.dev && !now.dev) ? [{ name, ...now }] : [];
  });
}

/** The packages no manifest names any more. */
export const gonePackages = (before: TreeFacts, after: TreeFacts): GonePackage[] =>
  Object.entries(before.packages).flatMap(([name, was]) => (own(after.packages, name) === undefined ? [{ name, ...was }] : []));
