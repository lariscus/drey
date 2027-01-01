/**
 * The packages the owner agreed to: the folders in the Agent Plugins form he connected (ADR-0204), the sources on
 * GitHub, and of the skills Drey's own plugins bring those he gave Pia. What is in force is the copy he agreed to,
 * whatever lies at its place by now; that is read again only to show him the difference.
 */
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import * as path from 'node:path';
import { isBroughtPlace, isGithubPlace, packageOfPlace, type AgreedPackage, type PackageContent } from '../../shared/agent-plugins';
import type { McpClientServer, ToolApprovalMode } from '../../shared/app-config';
import { deepEqual } from '../../shared/deep-equal';
import type { AgentPluginOutcome, AgentPluginPick, AgentPluginView } from '../../shared/ipc/agent-plugins';
import type { ShelvedSkill, SkillVerdict } from '../skills';
import type { AgreedStore } from './agreed-store';
import { draftOf, foreignSourceOf, packagedServerId, serversOf, skillsOf } from './joins';
import { PackageLooks, seenOf, type Look, type PackageLooksDeps } from './package-looks';

export interface AgentPluginsDeps extends PackageLooksDeps {
  readonly store: AgreedStore;
  /** Something else is in force; resolves when the servers that went have ended. */
  readonly changed: () => Promise<void>;
  /** Moves a folder to the recycle bin. */
  readonly discard: (folder: string) => Promise<unknown>;
}

const isFolder = (place: string): boolean => !isGithubPlace(place) && !isBroughtPlace(place);
const placeOf = (place: string): string => (isFolder(place) ? path.resolve(place) : place);
const samePlace = (a: string, b: string): boolean => (isFolder(a) && isFolder(b) ? path.relative(a, b) === '' : a === b);

const pickOf = (read: Look): AgentPluginPick => (read.kind === 'refused' ? read : { kind: 'look', look: read.look });

export class AgentPlugins {
  private agreed: readonly AgreedPackage[] = [];
  private picked: string | null = null;
  private readonly looks: PackageLooks;
  /** Resolves when what he agreed to before is known. */
  readonly ready: Promise<void>;

  constructor(private readonly deps: AgentPluginsDeps) {
    this.looks = new PackageLooks(deps);
    this.ready = deps.store.read().then(
      (all) => void (this.agreed = all),
      (error: unknown) => deps.log(`agent plugins: ${String(error)}`),
    );
  }

  /** The folder he chose in the system's dialog; only such a one can be agreed to. */
  async pick(folder: string): Promise<AgentPluginPick> {
    this.picked = path.resolve(folder);
    return pickOf(await this.looks.read(this.picked));
  }

  /** What lies at the address on GitHub he typed, or the skill of a plugin he wants Pia to have. */
  async lookAt(typed: string): Promise<AgentPluginPick> {
    return pickOf(await this.looks.open(typed));
  }

  /** He looks at his skills: GitHub is asked for what came after the versions in force. */
  async askForNews(): Promise<void> {
    await this.ready;
    await this.looks.askForNews(this.agreed);
  }

  /** What he agreed to, at once, with what is known of each place; `news` tells when more is. */
  async list(): Promise<readonly AgentPluginView[]> {
    await this.ready;
    this.looks.refresh(this.agreed);
    return this.agreed.map((one) => this.viewOf(one));
  }

  /** Resolves when no folder is being read. */
  idle(): Promise<void> {
    return this.looks.idle();
  }

  /** Puts what lies at a place into force when it is what he looked at; what is kept is the text read here, once. */
  async agree(folder: string, seen: string): Promise<AgentPluginOutcome> {
    await this.ready;
    const at = placeOf(folder);
    if (isFolder(at) && !(this.picked !== null && samePlace(this.picked, at)) && !this.agreed.some((one) => samePlace(one.folder, at))) {
      return { kind: 'not-picked' };
    }
    const read = await this.looks.now(at, seen);
    if (read === null) {
      return { kind: 'not-picked' };
    }
    if (read.kind === 'refused') {
      return read;
    }
    const { content, foreign } = read.look;
    if (read.look.seen !== seen) {
      return { kind: 'changed', look: read.look };
    }
    const other = this.agreed.find((one) => one.name === content.name && !samePlace(one.folder, at));
    if (other !== undefined) {
      return { kind: 'same-name', folder: other.folder };
    }
    await this.change((all) => {
      const here = (one: AgreedPackage): boolean => one.name === content.name || samePlace(one.folder, at);
      const before = all.find((one) => one.name === content.name) ?? all.find(here);
      return [...all.filter((one) => !here(one)), agreedOf(at, { content, foreign, before, agreedAt: this.deps.now?.() ?? Date.now() })];
    });
    this.looks.agreed(at, read);
    return { kind: 'done' };
  }

  /** Whether Pia takes a skill by herself; one of a folder he connected goes with the whole folder. */
  async setByItself({ vaultId, path: skill }: { readonly vaultId: string; readonly path: string }, byItself: boolean): Promise<void> {
    await this.changeOne(packageOfPlace(vaultId) ?? '', ({ off = [], ...one }) => {
      const others = off.filter((other) => other !== skill);
      return { ...one, off: byItself || one.origin === undefined ? others : [...others, skill] };
    });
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

  /** The skills in use of the packages that are switched on, and those of Drey's own plugins that Pia was not given yet. */
  async skills(): Promise<readonly ShelvedSkill[]> {
    await this.ready;
    const waiting = (await this.deps.brought.places()).filter((place) => !this.agreed.some(({ folder }) => folder === place));
    const drafts = await Promise.all(waiting.map(async (place) => draftOf(place, await this.deps.brought.read(place))));
    return [...this.inForce().flatMap(skillsOf), ...drafts.flat()];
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
    if (agreed.origin !== undefined) {
      return { closed: null, private: false };
    }
    const { closed, private: isPrivate, foreign } = await this.deps.judge(agreed.folder, reader);
    const source = foreignSourceOf(agreed, foreign);
    return { closed, private: isPrivate, ...(source === undefined ? {} : { foreign: source }) };
  }

  /** What counts for a model. What a plugin brings goes with the plugin. */
  private inForce(): readonly AgreedPackage[] {
    return this.agreed.filter(({ enabled, folder }) => enabled && (!isBroughtPlace(folder) || this.deps.brought.isThere(folder)));
  }

  private viewOf(one: AgreedPackage): AgentPluginView {
    const { data: _data, allowed, foreign: _foreign, ...rest } = one;
    const agreed = { ...rest, approvals: one.servers.map(({ name }) => ({ server: name, id: packagedServerId(one.name, name), approval: allowed.includes(name) ? ('allow' as const) : ('ask' as const) })) };
    const read = this.looks.of(one.folder);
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
  const off = (before?.off ?? []).filter((skill) => content.skills.some(({ path: at }) => at === skill));
  const data = before?.data ?? `${content.name.replace(/[^a-z0-9.-]+/gi, '-')}-${randomBytes(4).toString('hex')}`;
  return { ...content, folder, agreedAt, enabled: before?.enabled ?? true, data, allowed, ...(off.length === 0 ? {} : { off }), ...(foreign === undefined ? {} : { foreign }) };
}
