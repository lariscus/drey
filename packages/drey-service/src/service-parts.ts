import type { ComponentAction, ComponentReply, HandoverReason, RunningServicePart, ServiceComponentRow, ServicePart, ServicePartContext, ServiceReply } from '../../../shared/plugin-api/service-part';
import type { ServicePartView } from '../../../shared/plugin-api/service-view';
import { PLUGIN_API_MAJOR } from '../../../shared/plugin-api/versions';
import { isServicePartId } from '../../../shared/service-open';
import { PartCalls, textOf, type PartCall, type PartLimits } from './part-calls';
import { checkedRow } from './component-row-parser';
import { PartViews, type StartedPart } from './part-views';
import type { ServicePartStanding } from './service-status';
import { PartStart, failedRow, type FailedPart } from './part-start';

const COMPONENT_NAME = /^[a-z]+$/;
/** The shell's own names in the log. */
const SHELL_NAMES: readonly string[] = ['service', 'window'];

/** Whether a part may have this id. */
export const usablePartId = (id: string): boolean => isServicePartId(id) && !SHELL_NAMES.includes(id);

export interface ServicePartsDeps {
  readonly context: (part: ServicePart) => Promise<ServicePartContext>;
  readonly log: (message: string, level: 'warn' | 'error') => void;
  /** `PART_LIMITS_MS` by default; a spec's are shorter. */
  readonly limits?: PartLimits;
}

/** The service home is one part's: another that asks for it does not start. */
function homeProblem(part: ServicePart, others: readonly ServicePart[], homeOwner: string | null): string | null {
  const owner = homeOwner ?? others.find((other) => other.ownsHome === true)?.id ?? part.id;
  return owner === part.id ? null : `the part "${owner}" has the service home for itself`;
}

/** Why `part` cannot run beside `others`, or null; `homeOwner` is the part the home remembers. */
export function partProblem(part: ServicePart, others: readonly ServicePart[], homeOwner: string | null = null): string | null {
  if (!usablePartId(part.id) || others.some((other) => other.id === part.id || other.componentNames.includes(part.id))) {
    return `the part name "${part.id}" is not usable or given twice`;
  }
  if (part.apiVersion !== PLUGIN_API_MAJOR) {
    return `it is built for plugin API ${part.apiVersion}, this service has ${PLUGIN_API_MAJOR}`;
  }
  const taken = [...SHELL_NAMES, ...others.flatMap((other) => [other.id, ...other.componentNames])];
  const bad = part.componentNames.find((name) => !COMPONENT_NAME.test(name) || taken.includes(name));
  if (bad !== undefined) {
    return `its component "${bad}" has a name that is not usable or taken`;
  }
  return part.ownsHome === true ? homeProblem(part, others, homeOwner) : null;
}

/** Where a part says its sessions are, as the lock can hold it. */
function endpointOf(raw: { readonly port: number; readonly token: string } | null | undefined): { readonly port: number; readonly token: string } | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  const { port, token } = raw;
  if (!Number.isInteger(port) || typeof token !== 'string') {
    throw new Error('it is not a port with a token');
  }
  return { port, token };
}

/** The parts of the running service, asked as one. What it promises them: `shared/plugin-api/service-part.ts`. */
export class ServiceParts {
  private started: StartedPart[] = [];
  private failed: FailedPart[] = [];
  private readonly calls: PartCalls;
  private readonly shown: PartViews;
  /** What was wrong in the rows of a part: each is said once. */
  private readonly said = new Set<string>();

  constructor(private readonly deps: ServicePartsDeps) {
    this.calls = new PartCalls(deps.log, deps.limits);
    this.shown = new PartViews(this.calls, deps.log);
  }

  /**
   * Starts the parts side by side, so one that hangs costs its own limit only. A part that fails is kept as failed
   * and the others run; `unloaded` are those whose file did not even load, `homeOwner` the one the home
   * remembers.
   */
  async start(parts: readonly ServicePart[], unloaded: readonly FailedPart[] = [], homeOwner: string | null = null): Promise<void> {
    unloaded.forEach((one) => this.fail(one.id, one.reason));
    const usable = parts.filter((part, at) => {
      const problem = partProblem(part, parts.slice(0, at), homeOwner);
      if (problem !== null) {
        this.fail(part.id, problem);
      }
      return problem === null;
    });
    const starter = new PartStart(this.calls);
    const starts = await Promise.allSettled(usable.map((part) => starter.start(part, this.deps.context)));
    starts.forEach((result, at) => {
      const part = usable[at]!;
      if (result.status === 'fulfilled') {
        this.started.push({ part, running: result.value });
      } else {
        this.fail(part.id, textOf(result.reason));
      }
    });
  }

  private fail(id: string, reason: string): void {
    this.failed.push({ id, reason });
    this.deps.log(`${id} did not start, the service runs without it until it starts again: ${reason}`, 'error');
  }

  /** Every component, and one row for each part that did not start. */
  rows(): Record<string, ServiceComponentRow> {
    return Object.assign({}, ...this.failed.map(failedRow), ...this.started.map((one) => this.rowsOf(one))) as Record<string, ServiceComponentRow>;
  }

  private rowsOf({ part, running }: StartedPart): Record<string, ServiceComponentRow> {
    const names = part.componentNames;
    const broken = (reason: string): Record<string, ServiceComponentRow> => Object.fromEntries(names.map((name) => [name, { state: 'failed' as const, detail: reason }]));
    return this.calls.look(part.id, 'its state', () => Object.fromEntries(Object.entries(running.components()).flatMap(([name, raw]) => this.rowOf(part, name, raw))), broken);
  }

  private rowOf({ id, componentNames }: ServicePart, name: string, raw: unknown): readonly (readonly [string, ServiceComponentRow])[] {
    if (!componentNames.includes(name)) {
      this.sayOnce(`${id}: its component "${name}" is left out, the part does not name it in componentNames`);
      return [];
    }
    const { row, problems } = checkedRow(raw);
    if (problems.length > 0) {
      this.sayOnce(`${id}: the row of its component "${name}" is wrong at ${problems.join(', ')}`);
    }
    return [[name, row]];
  }

  private sayOnce(message: string): void {
    if (!this.said.has(message)) {
      this.said.add(message);
      this.deps.log(message, 'warn');
    }
  }

  /** The parts this service was started with, whether they run or not. */
  ids(): readonly string[] {
    return [...this.started.map(({ part }) => part.id), ...this.failed.map(({ id }) => id)];
  }

  /** Those that did not start: each is one row under its own id. */
  notStarted(): readonly string[] {
    return this.failed.map(({ id }) => id);
  }

  /** Where each part's sessions are asked for, by its id; those that have none are left out. */
  sessions(): Readonly<Record<string, { readonly port: number; readonly token: string }>> {
    const endpoints = this.started.map(({ part, running }) => [part.id, this.calls.look(part.id, 'where its sessions are', () => endpointOf(running.sessions?.endpoint()), () => null)] as const);
    return Object.fromEntries(endpoints.flatMap(([id, endpoint]) => (endpoint === null ? [] : [[id, endpoint] as const])));
  }

  /** The first reason a part has to keep the service. */
  heldBy(): string | null {
    return this.started.map((one) => this.holdOf(one)).find((reason) => reason !== null) ?? null;
  }

  /** Whether a part has work that a Drey which vanished comes back for. */
  waitForDrey(): boolean {
    return this.started.some(({ part, running }) => this.calls.look(part.id, 'whether it waits for a Drey', () => running.waitsForDrey?.() === true, () => false));
  }

  /** A part that cannot say is one that may have work. */
  private holdOf({ part, running }: StartedPart): string | null {
    return this.calls.look(part.id, 'whether it has work', () => running.keepsAlive()?.reason ?? null, () => `${part.id} does not say whether it has work`);
  }

  /** Each part by itself; `files`: where those that are not built in come from. */
  standings(files: Readonly<Record<string, string>> = {}): readonly ServicePartStanding[] {
    const holds = new Map(this.started.map((one) => [one.part.id, this.holdOf(one)] as const));
    return this.ids().map((id) => ({ id, entry: files[id] ?? null, holds: holds.get(id) ?? null }));
  }

  /** Takes one part out for good: it ends its work and stops, the others go on. */
  async end(id: string): Promise<void> {
    const going = this.started.filter(({ part }) => part.id === id);
    this.started = this.started.filter((one) => !going.includes(one));
    this.failed = this.failed.filter((one) => one.id !== id);
    await this.each(going, 'endWork', (running) => running.endWork?.());
    await this.each(going, 'stop', (running) => running.stop());
  }

  /** The Dreys connected to the parts: each connects to every part that serves one, so the largest number counts. */
  dreyClients(): number {
    return Math.max(0, ...this.started.map(({ part, running }) => this.calls.look(part.id, 'counting its Dreys', () => running.dreyClients?.() ?? 0, () => 0)));
  }

  /** First whether all can, then all; when one fails after that, those told so far take their work up again. */
  async handOver(reason: HandoverReason | null): Promise<ServiceReply> {
    const answers = await Promise.all(this.started.map((one) => this.reply(one, 'canHandOver', () => one.running.canHandOver?.())));
    const refusal = answers.find((answer) => !answer.ok);
    if (refusal !== undefined) {
      return refusal;
    }
    for (const [at, one] of this.started.entries()) {
      const reply = await this.reply(one, 'handOver', () => one.running.handOver(reason));
      if (!reply.ok) {
        await this.each(this.started.slice(0, at + 1), 'takeBack', (running) => running.takeBack?.());
        return reply;
      }
    }
    return { ok: true };
  }

  private async reply({ part }: StartedPart, what: PartCall, call: () => Promise<ServiceReply> | undefined): Promise<ServiceReply> {
    const answer = await this.calls.ask(part.id, what, call);
    return answer.ok ? (answer.value ?? { ok: true }) : { ok: false, error: `${part.id}: ${answer.error}` };
  }

  async ready(): Promise<void> {
    await Promise.all(this.started.map(({ part, running }) => this.calls.askWhenFree(part.id, 'ready', () => running.ready?.())));
  }

  async tick(): Promise<void> {
    await Promise.all(this.started.map(({ part, running }) => this.calls.askWhenFree(part.id, 'tick', () => running.tick?.())));
  }

  preferencesChanged(): Promise<void> {
    return this.each(this.started, 'preferences', (running) => running.preferencesChanged?.());
  }

  endWork(): Promise<void> {
    return this.each(this.started, 'endWork', (running) => running.endWork?.());
  }

  stop(): Promise<void> {
    return this.each([...this.started].reverse(), 'stop', (running) => running.stop());
  }

  private async each(parts: readonly StartedPart[], what: PartCall, call: (running: RunningServicePart) => Promise<void> | undefined): Promise<void> {
    for (const { part, running } of parts) {
      await this.calls.ask(part.id, what, () => call(running));
    }
  }

  /** Null for a component no part has. */
  async control(component: string, action: ComponentAction): Promise<ComponentReply | null> {
    const owner = this.started.find(({ part }) => part.componentNames.includes(component));
    if (owner === undefined) {
      const failed = this.failed.find(({ id }) => id === component);
      return failed === undefined ? null : { ok: false, error: `${failed.id} did not start (${failed.reason}): restart Drey Service to try it again` };
    }
    const answer = await this.calls.ask(owner.part.id, 'control', () => owner.running.control?.(component, action));
    return answer.ok ? (answer.value ?? { ok: false, error: `${component} runs as long as the service runs` }) : answer;
  }

  /** What each part shows of itself, by its id; a part without a view, or one that cannot say, is left out. */
  async views(): Promise<Readonly<Record<string, ServicePartView>>> {
    const answers = await Promise.all(this.started.map(async (one) => [one.part.id, await this.shown.of(one)] as const));
    return Object.fromEntries(answers.flatMap(([id, view]) => (view === undefined ? [] : [[id, view] as const])));
  }

  /** Takes a choice of the menu to its part, or refuses it; `confirmed`: the owner was asked. Null for a part that is not there. */
  async choose(id: string, entry: string, confirmed: boolean): Promise<ServiceReply | null> {
    const one = this.started.find(({ part }) => part.id === id);
    if (one === undefined) {
      return null;
    }
    const refusal = await this.shown.refusal(one, entry, confirmed);
    return refusal === null ? this.reply(one, 'choose', () => one.running.choose?.(entry) ?? Promise.resolve({ ok: false, error: 'it takes no choice' })) : { ok: false, error: `${id}: ${refusal}` };
  }
}
