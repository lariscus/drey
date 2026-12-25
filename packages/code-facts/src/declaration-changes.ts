import type { GoneDeclaration, MemberChange, NewDeclaration, ShapeChange } from './change';
import { own, splitKey, type Declaration, type TreeFacts } from './facts';
import type { PartMap } from './part-map';
import { onlyGrew } from './shape-growth';

export interface DeclarationChanges {
  readonly shapes: readonly ShapeChange[];
  readonly added: readonly NewDeclaration[];
  readonly gone: readonly GoneDeclaration[];
  /** `<file>::<name>` whose shapes could not be compared. */
  readonly failed: readonly string[];
}

/** What became of the exported names. One that only lies in another file now is the same one. */
export class DeclarationDiff {
  private readonly old: ReadonlyMap<string, Declaration>;
  private readonly oldUsers: ReadonlyMap<string, readonly string[]>;
  /** The names whose old place is gone, by the bare name. */
  private readonly left = new Map<string, string[]>();

  constructor(
    before: TreeFacts,
    private readonly after: TreeFacts,
    private readonly map: PartMap,
    /** Where a file of the old tree lies now. */
    nowAt: (file: string) => string,
  ) {
    const moved = (key: string): string => `${nowAt(splitKey(key).file)}::${splitKey(key).name}`;
    this.old = new Map(Object.entries(before.declarations).map(([key, declaration]) => [moved(key), declaration]));
    this.oldUsers = new Map(Object.entries(before.users).map(([key, users]) => [moved(key), users.map(nowAt)]));
    for (const key of this.old.keys()) {
      if (after.declarations[key] === undefined) {
        const { name } = splitKey(key);
        this.left.set(name, [...(this.left.get(name) ?? []), key]);
      }
    }
  }

  changes(): DeclarationChanges {
    const taken = new Set<string>();
    const shapes: ShapeChange[] = [];
    const added: NewDeclaration[] = [];
    const failed: string[] = [];
    for (const [key, declaration] of Object.entries(this.after.declarations)) {
      const from = this.origin(key);
      const before = from === null ? undefined : this.old.get(from);
      if (from === null || before === undefined) {
        const { file, name } = splitKey(key);
        added.push({ file, name, kind: declaration.kind, parts: this.others(file, this.after.users[key] ?? [], (user) => this.map.part(user)), ...(declaration.isData === true ? { isData: true } : {}) });
        continue;
      }
      taken.add(from);
      try {
        const change = this.shape(key, from, before, declaration);
        shapes.push(...(change === null ? [] : [change]));
      } catch {
        failed.push(key); // one name is lost and said, not the order
      }
    }
    const gone = [...this.old].filter(([key]) => this.after.declarations[key] === undefined && !taken.has(key));
    return { shapes, added, failed, gone: gone.map(([key, { kind }]) => ({ ...splitKey(key), kind, parts: this.others(splitKey(key).file, this.oldUsers.get(key) ?? [], (file) => this.map.part(file)) })) };
  }

  private origin(key: string): string | null {
    if (this.old.has(key)) {
      return key;
    }
    const candidates = this.left.get(splitKey(key).name) ?? [];
    return candidates.length === 1 ? (candidates[0] ?? null) : null;
  }

  private shape(key: string, from: string, before: Declaration, after: Declaration): ShapeChange | null {
    const [had, has] = [Object.keys(before.members), Object.keys(after.members)];
    const added = has.filter((name) => !Object.hasOwn(before.members, name));
    const removed = had.filter((name) => !Object.hasOwn(after.members, name));
    const changed = has.flatMap((name): MemberChange[] => {
      const [old, now] = [own(before.members, name), own(after.members, name)];
      const differs = old !== undefined && now !== undefined && old !== now && old !== 'const' && now !== 'const';
      return differs ? [{ name, before: old.slice(0, 160), after: now.slice(0, 160), compatible: onlyGrew(old, now) }] : [];
    });
    const isOpened = before.isData === true && after.isData !== true; // also by a type that has no name of its own here
    if (added.length + removed.length + changed.length === 0 && !isOpened) {
      return null;
    }
    const { file, name } = splitKey(key);
    const users = [...(this.oldUsers.get(from) ?? []), ...(this.after.users[key] ?? [])];
    return { file, name, kind: after.kind, added, removed, changed, parts: this.others(file, users, (user) => this.map.part(user)), regions: this.others(file, users, (user) => this.map.region(user)), ...(isOpened ? { opened: true } : {}) };
  }

  private others(file: string, users: readonly string[], name: (file: string) => string): string[] {
    const own = name(file);
    return [...new Set(users.map(name))].filter((user) => user !== own).sort();
  }
}
