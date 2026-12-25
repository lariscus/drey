import type { TreeFacts } from '../../../../packages/code-facts/src/facts';
import type { SystemChoice } from '../../shared/functions/choice';
import type { FunctionPicture, Place } from '../../shared/functions/function-picture';
import { inFolders, NAMED, type Part, type SystemLink, type SystemPicture, type Taking } from '../../shared/functions/system-picture';

/** Folders that only collect others: what lies in no part is counted one level deeper there. */
const COLLECTS = /^(?:packages|plugins|libs|apps|services|modules)$/;

const byName = (a: Taking, b: Taking): number => (a.name === b.name ? 0 : a.name < b.name ? -1 : 1);
const most = (all: readonly Taking[]): readonly Taking[] => [...all].sort((a, b) => b.count - a.count || byName(a, b)).slice(0, NAMED.files);
const taking = (file: string, count: number): Taking => ({ name: file, at: { file, line: 1 }, count });

/** Counts the parts of the whole project and what goes between them. Every number comes from the facts. */
export class SystemDrawer {
  private readonly partOf = new Map<string, string>();
  /** By file: those it imports something from. */
  private readonly imports = new Map<string, string[]>();
  private readonly users = new Map<string, number>();

  /** `files`: every file of the commit. */
  constructor(
    private readonly facts: Pick<TreeFacts, 'files' | 'lines' | 'edges' | 'channels'>,
    private readonly choice: SystemChoice,
    private readonly files: ReadonlySet<string>,
  ) {
    const parts = choice.parts.map(({ name, folders }) => ({ name, test: inFolders(folders) }));
    for (const file of Object.keys(facts.files)) {
      const part = parts.find(({ test }) => test.test(file));
      if (part !== undefined) {
        this.partOf.set(file, part.name);
      }
    }
    for (const edge of Object.keys(facts.edges)) {
      const [from = '', to = ''] = edge.split('>');
      this.imports.set(from, [...(this.imports.get(from) ?? []), to]);
      this.users.set(to, (this.users.get(to) ?? 0) + 1);
    }
  }

  draw(functions: readonly FunctionPicture[]): SystemPicture {
    const { name, page, quiet } = this.choice;
    const links = [...this.channels(), ...this.sdk(), ...this.between()];
    return {
      name,
      page: this.pageOf(page),
      parts: this.parts(functions),
      links: links.map((link) => ({ ...link, isQuiet: link.kind === 'imports' && quiet.includes(`${link.from} > ${link.to}`) })),
      rest: this.rest(),
    };
  }

  private pageOf(page: string): string | null {
    return this.files.has(page) ? page : null;
  }

  private parts(functions: readonly FunctionPicture[]): readonly Part[] {
    return this.choice.parts.map((part) => {
      const files = [...this.partOf].filter(([, name]) => name === part.name).map(([file]) => file);
      const isHere = ({ file }: Place): boolean => this.partOf.get(file) === part.name;
      return {
        ...part,
        page: this.pageOf(part.page),
        files: files.length,
        lines: files.reduce((sum, file) => sum + (this.facts.lines[file] ?? 0), 0),
        most: most(files.map((file) => taking(file, this.users.get(file) ?? 0))),
        functions: functions.flatMap(({ id, name, blocks }) => {
          const own = blocks.filter(({ at }) => at !== null && isHere(at)).map((block) => block.name);
          return own.length === 0 ? [] : [{ id, name, blocks: own }];
        }),
      };
    });
  }

  /** From part to part: how many files import something of the other side. */
  private between(): readonly SystemLink[] {
    const found = new Map<string, Taking[]>();
    for (const [file, imported] of this.imports) {
      const from = this.partOf.get(file);
      const counts = new Map<string, number>();
      imported.flatMap((to) => this.partOf.get(to) ?? []).forEach((to) => counts.set(to, (counts.get(to) ?? 0) + 1));
      for (const [to, count] of from === undefined ? [] : counts) {
        if (to !== from) {
          found.set(`${from}|${to}`, [...(found.get(`${from}|${to}`) ?? []), taking(file, count)]);
        }
      }
    }
    return [...found].map(([key, files]) => this.link(key.split('|') as [string, string], 'imports', files));
  }

  /** What the window asks the main process, and what that tells the window. */
  private channels(): readonly SystemLink[] {
    if (this.choice.ipc === null) {
      return [];
    }
    const { window, main } = this.choice.ipc;
    const ends = Object.entries(this.facts.channels.named);
    const of = (roles: readonly string[]): readonly Taking[] =>
      ends.flatMap(([name, all]) => {
        const end = all.find(({ does }) => does === roles[0]) ?? all.find(({ does }) => roles.includes(does));
        return end === undefined ? [] : [{ name, at: { file: end.file, line: end.line }, count: 1 }];
      });
    return [this.link([window, main], 'asks', of(['asks', 'answers'])), this.link([main, window], 'tells', of(['tells', 'hears']))].filter(({ count }) => count > 0);
  }

  /** A plugin reaches the part that serves it only through the plugin interface: the files that import it. */
  private sdk(): readonly SystemLink[] {
    if (this.choice.sdk === null) {
      return [];
    }
    const { folder, serves } = this.choice.sdk;
    const test = inFolders([folder]);
    return Object.entries(serves).flatMap(([from, to]) => {
      const files = [...this.imports].flatMap(([file, imported]) => {
        const count = this.partOf.get(file) === from ? imported.filter((one) => test.test(one)).length : 0;
        return count === 0 ? [] : [taking(file, count)];
      });
      return files.length === 0 ? [] : [this.link([from, to], 'sdk', files)];
    });
  }

  private link([from, to]: readonly [string, string], kind: SystemLink['kind'], all: readonly Taking[]): SystemLink {
    const isChannel = kind === 'asks' || kind === 'tells';
    return { id: `${kind}|${from}|${to}`, from, to, kind, count: all.length, taking: isChannel ? [...all].sort(byName).slice(0, NAMED.channels) : most(all), isQuiet: false };
  }

  private rest(): SystemPicture['rest'] {
    const counts = new Map<string, number>();
    for (const file of Object.keys(this.facts.files).filter((one) => !this.partOf.has(one))) {
      const folder = this.folderOf(file);
      counts.set(folder, (counts.get(folder) ?? 0) + 1);
    }
    return [...counts].map(([folder, files]) => ({ folder, files })).sort((a, b) => b.files - a.files || (a.folder < b.folder ? -1 : 1));
  }

  /** With a star for the name in it where a part takes the same folder of each plugin, else the folder as it is. */
  private folderOf(file: string): string {
    const names = file.split('/').slice(0, -1);
    const [first = '.', second, third] = names;
    if (!COLLECTS.test(first) || second === undefined) {
      return first;
    }
    const isSpread = this.choice.parts.some(({ folders }) => folders.some((folder) => folder.startsWith(`${first}/*/`)));
    return isSpread ? [first, '*', ...(third === undefined ? [] : [third])].join('/') : `${first}/${second}`;
  }
}
