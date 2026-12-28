/**
 * The folders in the Agent Plugins form the owner connected (ADR-0204). What is in force is the copy he agreed to,
 * whatever the folder holds by now; the folder is read again only to show him the difference.
 */
import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import * as path from 'node:path';
import { refused, type PackageContent, type PackageReading, type PackageServer } from '../../shared/agent-plugins';
import type { McpClientServer, ToolApprovalMode } from '../../shared/app-config';
import { deepEqual } from '../../shared/deep-equal';
import type { AgentPluginLook, AgentPluginOutcome, AgentPluginPick, AgentPluginView } from '../../shared/ipc/agent-plugins';
import { comparableText } from '../../shared/skills';
import type { ShelvedSkill, SkillVerdict } from '../skills';
import type { AgreedPackage, AgreedStore } from './agreed-store';
import { foreignSourceOf, packagedServerId, packageOfPlace, serversOf, skillsOf } from './joins';
import { FolderReadings } from './folder-readings';
import { readPackage } from './package-reader';

export interface AgentPluginsDeps {
  readonly store: AgreedStore;
  /** The read point's verdict on what lies in this folder of the disk; a folder outside every vault is open. */
  readonly judge: (folder: string, reader: { readonly mayReadPrivate: boolean }) => Promise<SkillVerdict>;
  /** Something else is in force; resolves when the servers that went have ended. */
  readonly changed: () => Promise<void>;
  /** The list says something else about a folder; nothing in force changed. */
  readonly news: () => void;
  /** Moves a folder to the recycle bin. */
  readonly discard: (folder: string) => Promise<unknown>;
  readonly log: (message: string) => void;
  readonly now?: () => number;
}

type Look = { readonly kind: 'read'; readonly look: AgentPluginLook } | Extract<PackageReading, { kind: 'refused' }>;

const inOrder = (map: Readonly<Record<string, string>>): readonly (readonly [string, string])[] => Object.entries(map).sort(([a], [b]) => (a < b ? -1 : 1));
const entryOf = (server: PackageServer): unknown => (server.kind === 'http' ? [server.name, server.url, inOrder(server.headers)] : [server.name, server.command, server.args, inOrder(server.env), server.cwd]);

/** Names what he looked at. Line ends and the order of variables and headers make no difference, everything else does. */
const seenOf = ({ name, title, skills, servers }: PackageContent): string => createHash('sha256').update(JSON.stringify([name, title, skills.map(({ path: at, text }) => [at, comparableText(text)]), servers.map(entryOf)])).digest('hex');

const sameFolder = (a: string, b: string): boolean => path.relative(a, b) === '';

export class AgentPlugins {
  private agreed: readonly AgreedPackage[] = [];
  private picked: string | null = null;
  private readonly readings: FolderReadings<Look>;
  /** Resolves when what he agreed to before is known. */
  readonly ready: Promise<void>;

  constructor(private readonly deps: AgentPluginsDeps) {
    this.readings = new FolderReadings(
      (folder) =>
        this.look(folder).catch((error: unknown) => {
          deps.log(`agent plugins: ${String(error)}`);
          return refused(folder, 'unreadable');
        }),
      deps.news,
    );
    this.ready = deps.store.read().then(
      (all) => void (this.agreed = all),
      (error: unknown) => deps.log(`agent plugins: ${String(error)}`),
    );
  }

  /** The folder he chose in the system's dialog; only such a one can be agreed to. */
  async pick(folder: string): Promise<AgentPluginPick> {
    this.picked = path.resolve(folder);
    const read = await this.look(this.picked);
    return read.kind === 'refused' ? read : { kind: 'look', look: read.look };
  }

  /** What he agreed to, at once, with what is known of each folder; `news` tells when more is. */
  async list(): Promise<readonly AgentPluginView[]> {
    await this.ready;
    this.agreed.forEach(({ folder }) => this.readings.refresh(folder));
    return this.agreed.map((one) => this.viewOf(one));
  }

  /** Resolves when no folder is being read. */
  idle(): Promise<void> {
    return this.readings.idle();
  }

  /** Puts what the folder holds into force when it is what he looked at; what is kept is the text read here, once. */
  async agree(folder: string, seen: string): Promise<AgentPluginOutcome> {
    await this.ready;
    const at = path.resolve(folder);
    if (!(this.picked !== null && sameFolder(this.picked, at)) && !this.agreed.some((one) => sameFolder(one.folder, at))) {
      return { kind: 'not-picked' };
    }
    const read = await this.look(at);
    this.readings.put(at, read);
    if (read.kind === 'refused') {
      return read;
    }
    const { content, foreign } = read.look;
    if (read.look.seen !== seen) {
      return { kind: 'changed', look: read.look };
    }
    const other = this.agreed.find((one) => one.name === content.name && !sameFolder(one.folder, at));
    if (other !== undefined) {
      return { kind: 'same-name', folder: other.folder };
    }
    await this.change((all) => {
      const here = (one: AgreedPackage): boolean => one.name === content.name || sameFolder(one.folder, at);
      const before = all.find((one) => one.name === content.name) ?? all.find(here);
      return [...all.filter((one) => !here(one)), agreedOf(at, { content, foreign, before, agreedAt: this.deps.now?.() ?? Date.now() })];
    });
    return { kind: 'done' };
  }

  setEnabled(name: string, enabled: boolean): Promise<void> {
    return this.changeOne(name, (one) => ({ ...one, enabled }));
  }

  setApproval(name: string, server: string, approval: ToolApprovalMode): Promise<void> {
    return this.changeOne(name, (one) => {
      const others = one.allowed.filter((allowed) => allowed !== server);
      return { ...one, allowed: approval === 'allow' && one.servers.some((entry) => entry.name === server) ? [...others, server] : others };
    });
  }

  /** *Always allow* under a question; an id of no package's server changes nothing. */
  async allow(serverId: string): Promise<void> {
    await this.ready;
    for (const { name, servers } of this.agreed) {
      const server = servers.find((entry) => packagedServerId(name, entry.name) === serverId);
      if (server !== undefined) {
        await this.setApproval(name, server.name, 'allow');
      }
    }
  }

  async remove(name: string): Promise<void> {
    await this.ready;
    const gone = this.agreed.filter((one) => one.name === name);
    await this.change((all) => all.filter((one) => one.name !== name));
    for (const folder of gone.map((one) => this.deps.store.dataFolder(one)).filter((one) => existsSync(one))) {
      await this.deps.discard(folder).catch((error: unknown) => this.deps.log(`agent plugins: ${String(error)}`));
    }
  }

  /** Its servers, for the client that also has those he typed in. */
  servers(): readonly McpClientServer[] {
    return this.agreed.flatMap((one) => serversOf(one, this.deps.store.dataFolder(one)));
  }

  /** Which package a tool server came with; null: none of theirs. */
  packageOfServer(serverId: string): string | null {
    return this.agreed.find(({ name, servers }) => servers.some((server) => packagedServerId(name, server.name) === serverId))?.name ?? null;
  }

  /** The skills in use of the packages that are switched on. */
  async skills(): Promise<readonly ShelvedSkill[]> {
    await this.ready;
    return this.inForce().flatMap(skillsOf);
  }

  /** The verdict on a skill of a package, for a new message and for what an earlier one read; null: the place is none of a package. */
  async judgeSkill({ vaultId, path: at }: { readonly vaultId?: string; readonly path: string }, reader: { readonly mayReadPrivate: boolean }): Promise<SkillVerdict | null> {
    const name = packageOfPlace(vaultId);
    if (name === null) {
      return null;
    }
    await this.ready;
    const agreed = this.inForce().find((one) => one.name === name && one.skills.some((skill) => skill.path === at));
    if (agreed === undefined) {
      return { closed: `Error: ${at} belongs to no package that is switched on.`, private: false };
    }
    const { closed, private: isPrivate, foreign } = await this.deps.judge(agreed.folder, reader);
    const source = foreignSourceOf(agreed, foreign);
    return { closed, private: isPrivate, ...(source === undefined ? {} : { foreign: source }) };
  }

  /** What counts for a model. Rights that depend on who asks belong here. */
  private inForce(): readonly AgreedPackage[] {
    return this.agreed.filter(({ enabled }) => enabled);
  }

  private async look(folder: string): Promise<Look> {
    const read = await readPackage(folder);
    if (read.kind === 'refused') {
      return read;
    }
    const { foreign } = await this.deps.judge(folder, { mayReadPrivate: true });
    return { kind: 'read', look: { folder, content: read.value, findings: read.findings, seen: seenOf(read.value), ...(foreign === undefined ? {} : { foreign }) } };
  }

  private viewOf(one: AgreedPackage): AgentPluginView {
    const { data: _data, allowed, foreign: _foreign, ...rest } = one;
    const agreed = { ...rest, approvals: one.servers.map(({ name }) => ({ server: name, id: packagedServerId(one.name, name), approval: allowed.includes(name) ? ('allow' as const) : ('ask' as const) })) };
    const read = this.readings.of(one.folder);
    if (read === null) {
      return { agreed, now: { kind: 'reading' } };
    }
    if (read.kind === 'refused') {
      return { agreed, now: { kind: 'unread', finding: read.finding } };
    }
    if (read.look.content.name !== one.name) {
      return { agreed, now: { kind: 'unread', finding: { at: read.look.content.name, reason: 'renamed' } } };
    }
    return { agreed, now: { kind: read.look.seen === seenOf(one) ? 'same' : 'changed', look: read.look } };
  }

  private async changeOne(name: string, make: (one: AgreedPackage) => AgreedPackage): Promise<void> {
    await this.ready;
    await this.change((all) => all.map((one) => (one.name === name ? make(one) : one)));
  }

  private async change(make: (all: readonly AgreedPackage[]) => readonly AgreedPackage[]): Promise<void> {
    this.agreed = await this.deps.store.change(make);
    await this.deps.changed();
  }
}

/** `before`: the package in force until now, maybe under another name. A server that runs without a question goes on doing so only while the names and its entry stay the same. */
function agreedOf(folder: string, { content, foreign, before, agreedAt }: { readonly content: PackageContent; readonly foreign?: string; readonly before?: AgreedPackage; readonly agreedAt: number }): AgreedPackage {
  const allowed = (before?.name === content.name ? before.allowed : []).filter((name) => deepEqual(before?.servers.find((one) => one.name === name), content.servers.find((one) => one.name === name)));
  return { ...content, folder, agreedAt, enabled: before?.enabled ?? true, data: before?.data ?? `${content.name}-${randomBytes(4).toString('hex')}`, allowed, ...(foreign === undefined ? {} : { foreign }) };
}
