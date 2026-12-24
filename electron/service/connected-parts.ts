import type { ServiceLock } from '../../packages/drey-service/src/service-lock';
import type { ServiceFollowOutcome } from '../../shared/plugin-api';
import type { PluginInService } from '../../shared/ipc/plugins';
import type { ServiceConnection } from './service-connection';
import { PartAsks } from './part-asks';
import { wordsOf, workOf, type PartWork, type QuitWork } from './part-words';
import { messageOf, missingIn, type DreyServicePart, type Log } from './service-types';

/** A registered part with its connection. */
export interface HeldPart {
  readonly part: DreyServicePart;
  readonly connection: ServiceConnection;
  /** The plugin that brings it; null for one of Drey's own. */
  readonly plugin: string | null;
}

/** The parts of this Drey, asked as one. */
export class ConnectedParts {
  private readonly held = new Map<string, HeldPart>();
  /** By id, why a part that asks for the service's home cannot have it. */
  private homeless: ReadonlyMap<string, string> = new Map();

  constructor(
    private readonly log: Log,
    private readonly asks: PartAsks = new PartAsks(),
  ) {}

  /** The answer takes the part out again. */
  add(one: HeldPart): () => void {
    const { id } = one.part;
    if (this.held.has(id)) {
      throw new Error(`Drey Service has a part "${id}" already`);
    }
    this.held.set(id, one);
    return () => void (this.held.get(id) === one && this.held.delete(id));
  }

  all(): readonly HeldPart[] {
    return [...this.held.values()];
  }

  /** Whether the part is still in: its plugin may have ended meanwhile. */
  has(part: DreyServicePart): boolean {
    return this.held.get(part.id)?.part === part;
  }

  /** Why the first part that is not connected is not. */
  unconnected(): string | null {
    return this.all().map(({ connection }) => connection.standing.reason).find((reason) => reason !== null) ?? null;
  }

  /** The parts of the real service: those with a stand-in have their own, and one that may not have the home it asks for is in none. */
  ofService(): readonly DreyServicePart[] {
    return this.inService().map(({ part }) => part);
  }

  private inService(): readonly HeldPart[] {
    return this.all().filter(({ part }) => part.standIn === undefined && !this.homeless.has(part.id));
  }

  /** The parts that ask for the service's home. */
  claims(): readonly DreyServicePart[] {
    return this.all().filter(({ part }) => part.standIn === undefined && part.ownsHome === true).map(({ part }) => part);
  }

  /** Those that cannot have it, by id and with the reason: they stay out of the service. */
  leaveOut(homeless: ReadonlyMap<string, string>): void {
    this.homeless = homeless;
  }

  /** What became of those still here: they are not started. */
  leftOut(): readonly (readonly [string, Error])[] {
    return [...this.homeless].filter(([id]) => this.held.has(id)).map(([id, reason]) => [id, new Error(reason)] as const);
  }

  /** Whether every part that runs in this service can be talked to. */
  async answer(service: ServiceLock): Promise<boolean> {
    const asked = this.ofService().filter(({ id }) => missingIn(service, id) === null);
    const answers = await Promise.all(asked.map((part) => this.asks.ask(part, 'answers', () => part.answers?.(service)).then((answer) => answer !== false, () => false)));
    return answers.every((one) => one);
  }

  /** The work that ends with the service, of every part. */
  async work(): Promise<PartWork> {
    return workOf(await Promise.all(this.all().map(async ({ part }) => [part, await this.asks.ask(part, 'work', () => part.work?.()).then((count) => count ?? 0, () => 0)] as const)), this.log);
  }

  /** What each plugin runs in this service, with its work in the words of its part. */
  async ofPlugins(service: ServiceLock): Promise<readonly PluginInService[]> {
    const there = this.inService().filter(({ part }) => missingIn(service, part.id) === null);
    const told = there.map(async ({ part, plugin }): Promise<readonly PluginInService[]> => {
      if (plugin === null) {
        return [];
      }
      const count = await this.asks.ask(part, 'work', () => part.work?.()).then((n) => n ?? 0, () => 0);
      const { words } = workOf([[part, count]], this.log);
      return [{ pluginId: plugin, state: 'runs', work: count, words: words[0] ?? null }];
    });
    return (await Promise.all(told)).flat();
  }

  /** The same with the work that waits to start, and whether every part could say. */
  async workAtQuit(): Promise<QuitWork> {
    let sure = true;
    const count = (what: 'work' | 'waiting') =>
      Promise.all(this.all().map(async ({ part }) => [part, await this.asks.ask(part, what, () => part[what]?.()).then((n) => n ?? 0, () => ((sure = false), 0))] as const));
    const [running, waiting] = await Promise.all([count('work'), count('waiting')]);
    return { ...workOf(running, this.log), waiting: workOf(waiting, this.log, 'waiting'), sure };
  }

  /** What keeps the service running, in the words of the parts; null when none says it. */
  stays(): string | null {
    const said = this.ofService().map((part) => wordsOf(part, (words) => words.stays?.(), this.log)).filter((words) => words !== null);
    return said.length === 0 ? null : said.join(' ');
  }

  async endWork(): Promise<void> {
    await Promise.all(this.all().map(({ part }) => this.asks.ask(part, 'endWork', () => part.endWork?.()).catch((error: unknown) => this.log(`${part.id}: its work was not ended: ${messageOf(error)}`, 'warn'))));
  }

  /** What the parts found after a break; `moved` answers for one that does not look itself. */
  async follow(moved: (part: DreyServicePart) => Promise<ServiceFollowOutcome>): Promise<readonly (readonly [ServiceConnection, ServiceFollowOutcome])[]> {
    const looked = this.inService().map(async ({ part, connection }) => [connection, await this.found(part, moved)] as const);
    return Promise.all(looked);
  }

  /** A part that cannot say what it found is as if its service did not answer: the next break asks again. */
  private async found(part: DreyServicePart, moved: (part: DreyServicePart) => Promise<ServiceFollowOutcome>): Promise<ServiceFollowOutcome> {
    try {
      return (await this.asks.ask(part, 'follow', () => (part.follow === undefined ? moved(part) : part.follow()))) ?? 'silent';
    } catch (error) {
      this.log(`${part.id}: ${messageOf(error)}`, 'warn');
      return 'silent';
    }
  }
}
