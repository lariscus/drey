import type { CodeCaller, CodeFacts, ExportedName, KnownDecision } from '../../../shared/architecture-change';
import { own, splitKey, type Declaration, type DeclarationKind, type MemberUse, type TreeFacts } from './facts';
import { PartMap } from './part-map';

/** The call of a function itself, and the making of a class. */
const CALLED: ReadonlySet<string> = new Set(['()', 'constructor()']);
/** Stands among the members of a declaration and is none. */
const WHAT_IT_EXTENDS = 'extends';
const CAN_CALL: ReadonlySet<DeclarationKind> = new Set(['class', 'function', 'const']);
/** A member a plan can name; `constructor()`, the `()` of a function and an index signature are none. */
const MEMBER = /^[\p{L}_$][\p{L}\p{N}_$]*$/u;

/**
 * What `checkChange` asks with. `unread` is the `TreeListing.unread` of the same commit: product code in languages the
 * reader does not know. It and every gap of the reading become `leftOut`, so the check says that it does not know all.
 */
export function changeFactsOf(facts: TreeFacts, unread: readonly string[]): CodeFacts {
  const { gaps } = facts;
  const parts = PartMap.orNone(facts.documents.parts);
  return {
    names: Object.keys(facts.declarations).map((key) => exportedName(facts, key, parts)),
    decisions: Object.entries(facts.documents.decisions).flatMap(([path, { status }]) => decision(path, status)),
    leftOut: [...new Set([...unread, ...gaps.files, ...gaps.imports.map(({ file, name }) => `${file} > ${name}`), ...gaps.names, ...Object.entries(gaps.notSought).map(([language, facts]) => `${language}: ${facts.join(', ')}`)])].sort(),
    unsure: Object.fromEntries(Object.entries(gaps.calls).map(([member, places]) => [member, places.map(({ file, line, name }) => ({ file, line, name }))])),
  };
}

function exportedName(facts: TreeFacts, key: string, parts: PartMap): ExportedName {
  const { file, name } = splitKey(key);
  const declared = own(facts.declarations, key);
  const members = Object.keys(declared?.members ?? {});
  const part = parts.nameOf(file);
  const hidden = Object.entries(own(facts.places, key)?.members ?? {}).flatMap(([member, place]) => (place.hidden === true && MEMBER.test(member) ? [member] : []));
  // Who may mean another class is no certain user of this one.
  const using = Object.entries(own(facts.calls, key) ?? {})
    .map(([member, uses]) => [member.replace(/^\?/, ''), callersIn(facts, uses.filter((use) => use.oneOf === undefined && use.file !== file))] as const)
    .filter(([member, callers]) => (MEMBER.test(member) || CALLED.has(member)) && callers.length > 0);
  return {
    name,
    file,
    members: members.filter((member) => MEMBER.test(member) && member !== WHAT_IT_EXTENDS),
    hidden,
    users: own(facts.users, key) ?? [],
    memberUsers: Object.fromEntries(using.map(([member, callers]) => [member, [...new Set(callers.map((one) => one.file))].sort()])),
    ...(using.length === 0 ? {} : { callers: Object.fromEntries(using) }),
    ...(isOpen(declared) ? { isOpen: true } : {}),
    ...(declared?.kind === 'function' ? { isFunction: true } : {}),
    ...(part === null ? {} : { part }),
  };
}

/** Who stands at these places. What a file keeps to itself works for the one component it offers; of several nobody can tell. */
function callersIn(facts: TreeFacts, uses: readonly MemberUse[]): readonly CodeCaller[] {
  const callers = uses.map(({ file, name }) => ({ file, name: name ?? onlyOne(facts, file) }));
  return [...new Map(callers.map((one) => [`${one.file}::${one.name ?? ''}`, one])).values()];
}

function onlyOne({ declarations }: TreeFacts, file: string): string | null {
  const own = Object.entries(declarations).filter(([key, { kind }]) => splitKey(key).file === file && CAN_CALL.has(kind));
  return own.length === 1 ? splitKey(own[0]![0]).name : null;
}

/** Whether it can have members that are not among those it declares. */
function isOpen(declared: Declaration | undefined): boolean {
  const isWritten = declared !== undefined && ['class', 'interface', 'enum', 'type'].includes(declared.kind) && Object.keys(declared.members).every((member) => member !== '=' && !member.startsWith('['));
  return !isWritten || /\bextends\b/.test(own(declared.members, WHAT_IT_EXTENDS) ?? '');
}

/** A decision is named by the number its file begins with; a file without one cannot be named by a plan. */
function decision(path: string, status: string): KnownDecision[] {
  const [, number] = /(?:^|\/)(\d+)[^/]*$/.exec(path) ?? [];
  return number === undefined ? [] : [{ id: `ADR-${number}`, path, status }];
}
