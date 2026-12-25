import type { CodeFacts, ExportedName, KnownDecision } from '../../../shared/architecture-change';
import { own, splitKey, type TreeFacts } from './facts';

/** Stands among the members of a declaration and is none. */
const WHAT_IT_EXTENDS = 'extends';
/** A member a plan can name; `constructor()`, the `()` of a function and an index signature are none. */
const MEMBER = /^[\p{L}_$][\p{L}\p{N}_$]*$/u;

/**
 * What `checkChange` asks with. `unread` is the `TreeListing.unread` of the same commit: product code in languages the
 * reader does not know. It and every gap of the reading become `leftOut`, so the check says that it does not know all.
 */
export function changeFactsOf(facts: TreeFacts, unread: readonly string[]): CodeFacts {
  const { gaps } = facts;
  return {
    names: Object.keys(facts.declarations).map((key) => exportedName(facts, key)),
    decisions: Object.entries(facts.documents.decisions).flatMap(([path, { status }]) => decision(path, status)),
    leftOut: [...new Set([...unread, ...gaps.files, ...gaps.imports, ...gaps.names])].sort(),
  };
}

function exportedName(facts: TreeFacts, key: string): ExportedName {
  const { file, name } = splitKey(key);
  const members = Object.keys(own(facts.declarations, key)?.members ?? {});
  const hidden = Object.entries(own(facts.places, key)?.members ?? {}).flatMap(([member, place]) => (place.hidden === true && MEMBER.test(member) ? [member] : []));
  return { name, file, members: members.filter((member) => MEMBER.test(member) && member !== WHAT_IT_EXTENDS), hidden, users: own(facts.users, key) ?? [] };
}

/** A decision is named by the number its file begins with; a file without one cannot be named by a plan. */
function decision(path: string, status: string): KnownDecision[] {
  const [, number] = /(?:^|\/)(\d+)[^/]*$/.exec(path) ?? [];
  return number === undefined ? [] : [{ id: `ADR-${number}`, path, status }];
}
