import type { ExportedName } from './code-facts';
import { findingOf, type Finding, type FindingKind, type FindingNames } from './findings';
import { memberOf, movedIn, ownerOf, type PlannedChange } from './planned-change';
import { codeNamesIn, FILE_END, membersIn, spelledOut, WORD } from './text-names';
import type { ReadPage } from './weave';

const FILE_PATH = /\/[^/]+\.\w+$/;
const wordsIn = (text: string): readonly string[] => text.match(WORD) ?? [];
const found = (kind: FindingKind, line: number, names: FindingNames): readonly Finding[] => [findingOf(kind, line, names)];

/** Holds the names in the new page texts of a change against the code and against what the change itself brings. */
export class TextCheck {
  private readonly known: ReadonlySet<string>;
  private readonly comes: ReadonlySet<string>;
  private readonly newMembers: ReadonlySet<string>;

  constructor(
    private readonly change: PlannedChange,
    private readonly byName: ReadonlyMap<string, readonly ExportedName[]>,
    private readonly goes: (name: string) => boolean,
  ) {
    this.known = new Set([...byName.values()].flat().flatMap((one) => [one.name, ...one.members, ...(one.hidden ?? [])]));
    this.comes = new Set(change.newComponents.map(({ name }) => name));
    this.newMembers = new Set(change.newMembers.map(({ target }) => target));
  }

  /** The new texts: names nobody has, a component that goes and is still named, one that comes and is not. */
  findings(pageOf: ReadPage): readonly Finding[] {
    const { pages, gone, newComponents, edges } = this.change;
    const [brought, moved] = [this.brought(), movedIn(this.change)];
    const texts = pages.filter(({ text }) => text !== '').map(({ page, text, line }) => ({ page, text, line, names: codeNamesIn(text), members: membersIn(text), words: new Set(text.match(WORD)) }));
    const planned = new Set([...this.comes, ...edges.map(({ member }) => member), ...[...this.newMembers].map((target) => memberOf(target) ?? '')]);
    const leaves = new Set(gone.map(({ target }) => target).filter((target) => memberOf(target) === null && this.goes(target)));
    return [
      ...texts.flatMap(({ page, line, names, members }) => {
        const today = pageOf(page);
        const onPage = new Set(typeof today === 'string' ? today.match(WORD) : []);
        const isKnown = (name: string): boolean => planned.has(name) || brought.has(name) || this.known.has(name) || onPage.has(name);
        const strange = members.filter((one) => this.isStrange(one) && !(typeof today === 'string' && today.includes(one)));
        const unknown = [...new Set([...names].filter((name) => !leaves.has(name) && !isKnown(name) && !strange.some((one) => memberOf(one) === name))), ...strange];
        return [
          ...[...leaves].filter((name) => names.has(name)).flatMap((name) => found('text_names_gone', line, { name })),
          ...(unknown.length === 0 ? [] : found('text_names_unknown', line, { name: unknown.join(', ') })),
        ];
      }),
      ...(texts.length === 0 ? [] : newComponents.filter(({ name }) => !moved.has(name) && !texts.some(({ words }) => words.has(name))).flatMap(({ name, line }) => found('text_without_new', line, { name }))),
    ];
  }

  /** `Saver.flushAll`, where the code has a `Saver` and all its members are known, and none is this one: another component can have it. */
  private isStrange(written: string): boolean {
    const [owner, member] = [ownerOf(written), memberOf(written) ?? ''];
    const there = this.byName.get(owner) ?? [];
    const isPlanned = this.comes.has(owner) || this.newMembers.has(written) || this.change.edges.some((edge) => edge.to === owner && edge.member === member);
    return there.length > 0 && !isPlanned && !FILE_END.test(member) && there.every(({ members, hidden = [], isOpen }) => isOpen !== true && !members.includes(member) && !hidden.includes(member));
  }

  /** The names the plan itself says are new: those its lines tell of, and those a line of a page gives to a new component. */
  private brought(): ReadonlySet<string> {
    const { newComponents, newMembers, changed, pages } = this.change;
    const said = [...newComponents.map(({ decides }) => decides), ...[...newMembers, ...changed].map(({ text }) => text)].flatMap(wordsIn);
    const about = newComponents.map(({ name, folder }) => (line: string): boolean => wordsIn(line).includes(name) || line.toLowerCase().includes(spelledOut(name)) || (FILE_PATH.test(folder) && line.includes(folder)));
    const lines = pages.flatMap(({ text }) => text.split('\n')).filter((line) => about.some((isAbout) => isAbout(line)));
    return new Set([...said, ...lines.flatMap((line) => [...codeNamesIn(line)])]);
  }
}
