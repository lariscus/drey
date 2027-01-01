import { createHash } from 'node:crypto';
import { githubPlace, isBroughtPlace, isGithubPlace, parseGithubAddress, refused, type AgreedPackage, type PackageContent, type PackageReading, type PackageServer } from '../../shared/agent-plugins';
import { deepEqual } from '../../shared/deep-equal';
import type { AgentPluginLook } from '../../shared/ipc/agent-plugins';
import { comparableText } from '../../shared/skills';
import type { SkillVerdict } from '../skills';
import type { BroughtSkills } from './brought-skills';
import { FolderReadings } from './folder-readings';
import type { GithubSkills } from './github';
import { readPackage } from './package-reader';

export type Look = { readonly kind: 'read'; readonly look: AgentPluginLook } | ReturnType<typeof refused>;

export interface PackageLooksDeps {
  /** The read point's verdict on what lies in this folder of the disk; a folder outside every vault is open. */
  readonly judge: (folder: string, reader: { readonly mayReadPrivate: boolean }) => Promise<SkillVerdict>;
  readonly github: Pick<GithubSkills, 'read' | 'newer'>;
  readonly brought: BroughtSkills;
  /** The list says something else about a package; nothing in force changed. */
  readonly news: () => void;
  readonly log: (message: string) => void;
  readonly now?: () => number;
}

const inOrder = (map: Readonly<Record<string, string>>): readonly (readonly [string, string])[] => Object.entries(map).sort(([a], [b]) => (a < b ? -1 : 1));
const entryOf = (server: PackageServer): unknown => (server.kind === 'http' ? [server.name, server.url, inOrder(server.headers)] : [server.name, server.command, server.args, inOrder(server.env), server.cwd]);

/** Names what he looked at. Line ends and the order of variables and headers make no difference, everything else does. */
export const seenOf = ({ name, title, skills, servers }: PackageContent): string =>
  createHash('sha256')
    .update(JSON.stringify([name, title, skills.map(({ path: at, text, files = [] }) => [at, comparableText(text), ...files.map((file) => [file.path, comparableText(file.text)])]), servers.map(entryOf)]))
    .digest('hex');

/** GitHub allows 60 requests an hour; a page that is opened again and again asks once in this time. */
const FRESH_MS = 5 * 60_000;

/**
 * What lies at the place of each package now. A folder is read whenever the list is; GitHub only when he adds a source
 * or looks at the skills, and what he was shown of it is kept here, so that his yes needs no second look.
 */
export class PackageLooks {
  private readonly readings: FolderReadings<Look>;
  /** When GitHub was asked about a version, by the place and the commit. */
  private readonly asked = new Map<string, number>();
  /** What he was shown of GitHub after he typed an address; it says nothing about a package in force. */
  private readonly shown = new Map<string, Look>();

  constructor(private readonly deps: PackageLooksDeps) {
    this.readings = new FolderReadings((place) => this.read(place), deps.news);
  }

  /** What is known; null: nothing yet. */
  of(place: string): Look | null {
    return this.readings.of(place);
  }

  /** Reads what lies on this computer again, in the background. */
  refresh(all: readonly AgreedPackage[]): void {
    all.filter(({ folder }) => !isGithubPlace(folder)).forEach(({ folder }) => this.readings.refresh(folder));
  }

  /** Resolves when no folder is being read. */
  idle(): Promise<void> {
    return this.readings.idle();
  }

  /** What his yes to `seen` is measured by: on this computer what lies there now, of GitHub what he was shown; null: nothing was. */
  async now(place: string, seen: string): Promise<Look | null> {
    if (!isGithubPlace(place)) {
      return this.kept(place, await this.read(place));
    }
    const all = [this.shown.get(place), this.of(place)].filter((look) => look !== undefined && look !== null);
    return all.find((look) => look.kind === 'read' && look.look.seen === seen) ?? all.at(-1) ?? null;
  }

  /** He agreed to it. */
  agreed(place: string, look: Look): void {
    this.shown.delete(place);
    this.kept(place, look);
  }

  /** The address he typed, or the place of a skill a plugin brings. */
  async open(typed: string): Promise<Look> {
    if (isBroughtPlace(typed)) {
      return this.kept(typed, await this.read(typed));
    }
    const place = parseGithubAddress(typed);
    if (place === null) {
      return refused(typed.trim(), 'address');
    }
    const look = await this.looked(this.deps.github.read(place));
    this.shown.set(githubPlace(place), look);
    return look;
  }

  /** Asks GitHub for what came after the versions in force. What is known stays while it gives no answer. */
  async askForNews(all: readonly AgreedPackage[]): Promise<void> {
    const at = this.deps.now?.() ?? Date.now();
    await Promise.all(
      all.map(async (one) => {
        const { folder: place, origin } = one;
        if (origin?.kind !== 'github' || at - (this.asked.get(place + origin.commit) ?? -Infinity) <= FRESH_MS) {
          return;
        }
        this.asked.set(place + origin.commit, at);
        const before = this.of(place);
        const newer = await this.deps.github.newer(origin).catch((error: unknown) => this.failed(place, error));
        const look = newer === null ? lookAt(place, { kind: 'read', value: one, findings: [] }) : lookAt(place, newer);
        const isNews = before?.kind === 'read' && before.look.seen !== seenOf(one);
        if (!deepEqual(look, before) && !(look.kind === 'refused' && isNews)) {
          this.kept(place, look);
          this.deps.news();
        }
      }),
    );
  }

  private kept(place: string, look: Look): Look {
    this.readings.put(place, look);
    return look;
  }

  /** What lies there on this computer. */
  async read(place: string): Promise<Look> {
    if (isBroughtPlace(place)) {
      return this.looked(this.deps.brought.read(place), place);
    }
    const read = await this.looked(readPackage(place), place);
    if (read.kind === 'refused') {
      return read;
    }
    try {
      const { foreign } = await this.deps.judge(place, { mayReadPrivate: true });
      return { kind: 'read', look: { ...read.look, ...(foreign === undefined ? {} : { foreign }) } };
    } catch (error) {
      return this.failed(place, error);
    }
  }

  private async looked(reading: Promise<PackageReading>, place?: string): Promise<Look> {
    const read = await reading.catch((error: unknown) => this.failed(place ?? 'github.com', error));
    return read.kind === 'refused' ? read : lookAt(place ?? read.value.name, read);
  }

  private failed(place: string, error: unknown): ReturnType<typeof refused> {
    this.deps.log(`agent plugins: ${String(error)}`);
    return refused(place, 'unreadable');
  }
}

function lookAt(folder: string, read: PackageReading): Look {
  return read.kind === 'refused' ? read : { kind: 'read', look: { folder, content: read.value, findings: read.findings, seen: seenOf(read.value) } };
}
