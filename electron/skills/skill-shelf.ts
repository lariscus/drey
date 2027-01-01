/**
 * The owner's skills (ADR-0181): the files of the prompts folders in reach, with what is kept about each. The file is
 * always the draft; what a model gets by itself is the copy his press made. Whether a reader may have one is judged at
 * every reading, by the one read point and where the file lies now.
 */
import { isTooLong, offerOf, parseSkill, sameSkillFiles, sameSkillText, skillFilesIn, skillKindOf, type SkillFolder, type SkillKind, type SkillRecord, type SkillText, type SkillVersion } from '../../shared/skills';
import type { SkillInTab, SkillLeftOut, SkillPlace, SkillPressOutcome, SkillSeen, SkillView } from '../../shared/ipc/skills';
import type { SkillStore } from './skill-store';

/** One prompts folder: that of the open workspace's main folder, then that of the notes folder. */
export interface SkillHome {
  readonly vaultId: string;
  readonly dir: string;
}

/** The read point's verdict on a file (`ctx.vault.judgeRead`). */
export interface SkillVerdict {
  readonly closed: string | null;
  readonly private: boolean;
  readonly foreign?: string;
}

export interface SkillShelfDeps {
  readonly homes: () => readonly SkillHome[];
  readonly vault: {
    listMarkdownFiles(vaultId: string, under: string): Promise<readonly string[]>;
    readFileIfPresent(path: string, vaultId: string): Promise<{ readonly content: string } | null>;
  };
  /** What lies in a skill's folder beside its `SKILL.md`. */
  readonly beside: (at: SkillPlace) => Promise<SkillFolder>;
  readonly judge: (path: string, reader: { readonly vaultId: string; readonly mayReadPrivate: boolean }) => Promise<SkillVerdict>;
  /** Whether the Assistant's connection may read *Private* folders, for the list. */
  readonly readsPrivate: () => boolean;
  /** The skills of the packages he agreed to (ADR-0204), behind his own ones. */
  readonly packaged?: () => Promise<readonly ShelvedSkill[]>;
  readonly store: SkillStore;
  readonly changed: () => void;
  readonly log: (message: string) => void;
  readonly now?: () => number;
}

/** One file with what is kept about it, as it is at this moment. */
export interface ShelvedSkill extends SkillPlace {
  readonly kind: SkillKind;
  readonly fileText: string;
  readonly draft: SkillText;
  readonly version: (SkillText & Pick<SkillVersion, 'text' | 'files' | 'pressedAt'> & { readonly foreign: readonly string[] }) | null;
  readonly byItself: boolean;
  /** Whose text went into the file since the last press. */
  readonly foreign: readonly string[];
  /** The package it comes from: the file is what he agreed to, and no draft of his. */
  readonly from?: string;
}

/** The list's order: the skills in use, the drafts, the prompt files. */
const groupOf = ({ kind, version }: ShelvedSkill): number => (kind === 'prompt' ? 2 : version === null ? 1 : 0);
const inOrder = (a: ShelvedSkill, b: ShelvedSkill): number => groupOf(a) - groupOf(b) || a.draft.name.localeCompare(b.draft.name);

export class SkillShelf {
  constructor(private readonly deps: SkillShelfDeps) {}

  /** Every file of the folders that can be reached. A version whose file is gone, or whose folder is not there, is not among them. */
  async shelved(): Promise<readonly ShelvedSkill[]> {
    const all: ShelvedSkill[] = [];
    for (const home of this.deps.homes()) {
      const files = await this.deps.vault.listMarkdownFiles(home.vaultId, home.dir).catch(() => null);
      if (files !== null) {
        all.push(...(await this.inHome(home, skillFilesIn(files, home.dir))));
      }
    }
    return all;
  }

  async list(): Promise<readonly SkillView[]> {
    const mayReadPrivate = this.deps.readsPrivate();
    const shelved = [...[...(await this.shelved())].sort(inOrder), ...((await this.deps.packaged?.()) ?? [])];
    const verdicts = new Map(await Promise.all(shelved.map(async (skill) => [skill, await this.verdict(skill, mayReadPrivate)] as const)));
    const offers = new Map(offeredOf(shelved.filter((skill) => verdicts.get(skill)!.closed === null)).map(({ skill, left }) => [skill, left]));
    return Promise.all(
      shelved.map(async (skill) => {
        const { vaultId, path, kind, version, byItself, from } = skill;
        const { name, line } = version ?? skill.draft;
        const { body } = kind === 'prompt' ? skill.draft : (version ?? skill.draft);
        const left = version === null || !byItself ? undefined : (offers.get(skill) ?? (await this.closedFor(skill, verdicts.get(skill)!, mayReadPrivate)));
        const state = version === null ? ('draft' as const) : from !== undefined || (sameSkillText(version.text, skill.fileText) && sameSkillFiles(version.files, (await this.beside(skill)).files)) ? ('in-use' as const) : ('changed' as const);
        return { vaultId, path, kind, name, line, body, state, byItself, private: verdicts.get(skill)!.private, foreign: sourcesOf(skill, verdicts.get(skill)!), ...(kind === 'skill' && isTooLong(skill.draft.body) ? { tooLong: true as const } : {}), ...(version === null ? {} : { pressedAt: version.pressedAt }), ...(left === undefined ? {} : { left }), ...(from === undefined ? {} : { from }) };
      }),
    );
  }

  async inTab(at: SkillPlace): Promise<SkillInTab | null> {
    // Asked for every open note: most lie in no prompts folder, and nothing is read for them.
    const skill = this.homeOf(at) === null ? null : await this.find(at);
    if (skill === null) {
      return null;
    }
    const { vaultId, path, kind, version } = skill;
    const foreign = sourcesOf(skill, await this.verdict(skill, true));
    return { vaultId, path, kind, ...(await this.beside(skill)), version: version === null ? null : { text: version.text, files: version.files ?? [], pressedAt: version.pressedAt }, foreign };
  }

  /** Puts the file's text, and the files beside it, into use when they are what he looked at; the copy is what is read here, once. */
  async press(at: SkillPlace, seen: SkillSeen): Promise<SkillPressOutcome> {
    const skill = await this.find(at);
    if (skill === null) {
      return { kind: 'gone' };
    }
    const { files } = await this.beside(skill);
    if (!sameSkillText(skill.fileText, seen.text) || !sameSkillFiles(files, seen.files)) {
      return { kind: 'changed' };
    }
    if (isTooLong(skill.draft.body)) {
      return { kind: 'too-long' };
    }
    const { foreign } = await this.verdict(skill, true);
    await this.deps.store.press(skill, { text: skill.fileText, files }, this.deps.now?.() ?? Date.now(), foreign === undefined ? [] : [foreign]);
    this.deps.changed();
    return { kind: 'done' };
  }

  async setByItself(at: SkillPlace, byItself: boolean): Promise<void> {
    if ((await this.find(at))?.version != null) {
      await this.deps.store.setByItself(at, byItself);
      this.deps.changed();
    }
  }

  /** A draft was written after text from others was read: the line above it says so until the next press. */
  async noteForeign(at: SkillPlace, sources: readonly string[]): Promise<void> {
    if (sources.length > 0 && this.homeOf(at) !== null) {
      await this.deps.store.noteForeign(at, sources).catch((error: unknown) => this.deps.log(`skills: ${String(error)}`));
      this.deps.changed();
    }
  }

  async rename(from: SkillPlace, to: SkillPlace): Promise<void> {
    await this.deps.store.rename(from, to);
    this.deps.changed();
  }

  async forget(gone: SkillPlace): Promise<void> {
    await this.deps.store.forget(gone);
    this.deps.changed();
  }

  /** The skill at a place, by its path in any letter case. */
  async find(at: SkillPlace): Promise<ShelvedSkill | null> {
    return (await this.shelved()).find((skill) => skill.vaultId === at.vaultId && skill.path.toLowerCase() === at.path.toLowerCase()) ?? null;
  }

  verdict(skill: SkillPlace, mayReadPrivate: boolean): Promise<SkillVerdict> {
    return this.deps.judge(skill.path, { vaultId: skill.vaultId, mayReadPrivate });
  }

  /** What belongs to a skill besides its text, as it lies there now; a file nobody may read is left out. */
  private async beside(skill: Pick<ShelvedSkill, 'vaultId' | 'path' | 'kind'>): Promise<SkillFolder> {
    if (skill.kind !== 'skill') {
      return { files: [], left: [] };
    }
    const folder = skill.path.slice(0, skill.path.lastIndexOf('/') + 1);
    const { files, left } = await this.deps.beside(skill);
    const closed = await Promise.all(files.map(async (file) => (await this.verdict({ vaultId: skill.vaultId, path: folder + file.path }, true)).closed !== null));
    return { files: files.filter((_, i) => !closed[i]), left: [...left, ...files.filter((_, i) => closed[i]).map(({ path }) => ({ path, why: 'closed' as const }))] };
  }

  private homeOf(at: SkillPlace): SkillHome | null {
    return this.deps.homes().find((home) => home.vaultId === at.vaultId && skillKindOf(at.path, home.dir) !== null) ?? null;
  }

  /** Whether a closed folder is closed to every model, or only to the one that is set up now. */
  private async closedFor(skill: SkillPlace, verdict: SkillVerdict, mayReadPrivate: boolean): Promise<SkillLeftOut | undefined> {
    if (verdict.closed === null) {
      return undefined;
    }
    return !mayReadPrivate && (await this.verdict(skill, true)).closed === null ? 'private' : 'closed';
  }

  private async inHome(home: SkillHome, files: readonly { readonly path: string; readonly kind: SkillKind }[]): Promise<readonly ShelvedSkill[]> {
    const records = await this.deps.store.records(home.vaultId).catch((error: unknown) => {
      this.deps.log(`skills: ${String(error)}`);
      return [];
    });
    const found: ShelvedSkill[] = [];
    for (const { path, kind } of files) {
      const file = await this.deps.vault.readFileIfPresent(path, home.vaultId).catch(() => null);
      const record = records.find((one) => one.path.toLowerCase() === path.toLowerCase());
      if (file !== null) {
        const version = await this.versionNow(home.vaultId, record, file.content);
        found.push({
          vaultId: home.vaultId,
          path,
          kind,
          fileText: file.content,
          draft: parseSkill(path, file.content),
          version: version === null ? null : { ...parseSkill(path, version.text), text: version.text, files: version.files ?? [], pressedAt: version.pressedAt, foreign: version.foreign ?? [] },
          byItself: record?.byItself ?? true,
          foreign: record?.foreign ?? [],
        });
      }
    }
    await this.noteGone(home, records, files);
    return found.sort(inOrder);
  }

  /** The version in use beside this file. One that was gone counts again only with the text that was in use. */
  private async versionNow(vaultId: string, record: SkillRecord | undefined, text: string): Promise<SkillVersion | null> {
    const version = record?.version;
    if (record === undefined || version === undefined || version.missing !== true) {
      return version ?? null;
    }
    const same = sameSkillText(version.text, text);
    await this.deps.store.noteBack({ vaultId, path: record.path }, same).catch((error: unknown) => this.deps.log(`skills: ${String(error)}`));
    return same ? version : null;
  }

  private async noteGone(home: SkillHome, records: readonly SkillRecord[], files: readonly { readonly path: string }[]): Promise<void> {
    const there = new Set(files.map(({ path }) => path.toLowerCase()));
    for (const { path, version } of records) {
      const here = skillKindOf(path, home.dir) !== null && !there.has(path.toLowerCase());
      if (here && version !== undefined && version.missing !== true && (await this.isGone(home, path))) {
        await this.deps.store.noteMissing({ vaultId: home.vaultId, path }).catch((error: unknown) => this.deps.log(`skills: ${String(error)}`));
      }
    }
  }

  /** A folder that went away while it was listed has lost no file. */
  private async isGone({ vaultId }: SkillHome, path: string): Promise<boolean> {
    return (await this.deps.vault.readFileIfPresent(path, vaultId).catch(() => undefined)) === null;
  }
}

/** The skills in use that may be taken by themselves, each with the reason why it does not go along, or none. */
export function offeredOf(shelved: readonly ShelvedSkill[]): readonly { readonly skill: ShelvedSkill; readonly left?: SkillLeftOut }[] {
  const inUse = shelved.flatMap((skill) => (skill.version === null || !skill.byItself ? [] : [{ skill, name: skill.version.name, line: skill.version.line }]));
  return offerOf(inUse).map(({ skill, left }) => ({ skill: skill.skill, ...(left === undefined ? {} : { left }) }));
}

/** What others had a hand in: the chats that wrote it had read their text, or its folder is marked as theirs. */
export function sourcesOf(skill: Pick<ShelvedSkill, 'foreign'>, verdict: SkillVerdict): readonly string[] {
  return [...new Set([...skill.foreign, ...(verdict.foreign === undefined ? [] : [verdict.foreign])])];
}
