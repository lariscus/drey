/**
 * What plugins add to Pia (ADR-0204): `ctx.abilities` behind the SDK, the tools of an answer, the owner's click, and the
 * tools for connected programs. Nothing here calls an ability by itself.
 */
import { raceSignal } from '../../shared/vault-tools';
import type { AbilityAsk, AbilityChats, AbilityNewsList, AbilityOpened, AbilityOpener, AbilityOpenRequest, AbilityOutcome, AbilityPress, AbilityPressed, AbilityRequest, AbilityState, AbilityThing, PluginAbility, PluginMcpToolProvider } from '../../shared/plugin-api';
import { AbilityRegistry, isIdOf, type RegisteredAbility, type RegistryPorts } from './ability-registry';
import { chatCalls, type ChatCallPorts, type ChatCallRequest, type ChatCalls } from './ability-chat-calls';
import { programTools, type ProgramPorts } from './ability-mcp';
import { pressCard, type PressPorts } from './ability-press';
import { mayReachWorld, pressedAway } from './ability-rule';
import { outcomeOf, STATE_LIMIT_MS, stateOf, thingOf, toldOf, type AbilityTextPorts } from './ability-texts';
import { newsOf } from './ability-news';
import { AbilityWaiting } from './ability-waiting';

/** The plugin that keeps the owner's chats. */
const CHATS_OF = 'assistant';

export interface AbilitiesPorts extends RegistryPorts, Omit<ChatCallPorts, 'abilities'>, ProgramPorts, Pick<PressPorts, 'inWorkspace'> {
  /** Whether the profile of the running turn may use what a plugin adds. */
  readonly mayUse?: (pluginId: string) => boolean;
  readonly mcp: { register(key: string, provider: PluginMcpToolProvider): void; unregister(key: string): void };
}

export class Abilities {
  private readonly registry: AbilityRegistry;
  private readonly listeners = new Set<() => void>();
  private readonly waits: AbilityWaiting;
  private readonly texts: AbilityTextPorts;

  constructor(
    private readonly ports: AbilitiesPorts,
    stateLimitMs = STATE_LIMIT_MS,
  ) {
    this.registry = new AbilityRegistry(ports);
    this.waits = new AbilityWaiting(() => this.registry.all(), ports.log);
    this.texts = { ...ports, limitMs: stateLimitMs };
  }

  /** `ctx.abilities.register`; the returned function takes the ability off. */
  register(pluginId: string, ability: PluginAbility): () => void {
    try {
      return this.registered(pluginId, ability);
    } catch (error) {
      this.ports.log(`the ability "${String(ability?.id)}" of "${pluginId}" is not taken: ${error instanceof Error ? error.message : String(error)}`);
      return () => undefined;
    }
  }

  /** The tools of one answer in a chat. */
  forChat(request: ChatCallRequest): ChatCalls {
    return chatCalls({ ...this.ports, abilities: () => this.usable() }, request);
  }

  press(press: AbilityPress): Promise<AbilityPressed> {
    const find: PressPorts['find'] = (id, name) => {
      const owner = this.registry.find(id);
      const tool = owner?.tools.find((one) => one.name === name);
      return owner === null || tool === undefined ? null : { owner, tool };
    };
    return pressCard({ ...this.ports, find }, press);
  }

  pressedAway({ ability, tool, args }: AbilityAsk): boolean {
    const found = this.registry.find(ability)?.tools.find(({ name }) => name === tool);
    return found !== undefined && pressedAway(found, args);
  }

  async states(request: AbilityRequest): Promise<readonly AbilityState[]> {
    const read = await Promise.all(this.usable().map((owner) => stateOf(this.texts, owner, request)));
    return read.filter((state) => state !== null);
  }

  async news(request: AbilityRequest): Promise<readonly AbilityNewsList[]> {
    const speaking = this.registry.all().filter(({ ability }) => ability.things?.news !== undefined);
    return Promise.all(speaking.map(async (owner) => ({ ability: owner.ability.id, news: await newsOf(this.texts, owner, request) })));
  }

  async outcome(ability: string, id: string, request: AbilityRequest): Promise<AbilityOutcome | null> {
    const owner = this.registry.find(ability);
    return owner === null ? null : outcomeOf(this.texts, owner, id, request);
  }

  async thing(ability: string, id: string): Promise<AbilityThing | null> {
    const owner = this.registry.find(ability);
    return owner === null ? null : thingOf(this.texts, owner, id);
  }

  openThing(ability: string, id: string, windowId: number): void {
    this.registry.find(ability)?.ability.things?.open?.(id, windowId);
  }

  openers(): readonly Pick<AbilityOpener, 'kind' | 'names'>[] {
    return this.usable().flatMap(({ opens }) => opens.map(({ kind, names }) => ({ kind, names })));
  }

  /** Waits as long as the plugin takes: his Stop ends it. */
  async openNamed({ kind, name, windowId, ...request }: AbilityOpenRequest): Promise<AbilityOpened> {
    const owner = this.usable().find(({ opens }) => opens.some((one) => one.kind === kind));
    const opener = owner?.opens.find((one) => one.kind === kind);
    if (owner === undefined || opener === undefined) {
      return { why: `nothing here opens "${kind}" any more.` };
    }
    const signal = AbortSignal.any([request.signal, owner.gone]);
    try {
      const title = await raceSignal(Promise.resolve().then(() => opener.open(name, windowId, { ...request, signal })), signal);
      return { ability: owner.ability.id, title: String(title) };
    } catch (error) {
      if (request.signal.aborted) {
        throw error;
      }
      return { why: error instanceof Error ? error.message : String(error) };
    }
  }

  thingOfTab(key: string, vaultId?: string): { readonly ability: string; readonly id: string } | null {
    for (const { ability } of this.registry.all()) {
      const id = this.guarded(ability.id, () => ability.things?.ofTab?.(key, vaultId));
      if (typeof id === 'string' && id !== '') {
        return { ability: ability.id, id };
      }
    }
    return null;
  }

  async told(ability: string, id: string, request: AbilityRequest): Promise<AbilityState | null> {
    const owner = this.usable().find((one) => one.ability.id === ability) ?? null;
    return owner === null ? null : toldOf(this.texts, owner, id, request);
  }

  /** `ctx.abilities.openChat`: only for a thing of the plugin's own ability. */
  openChat(pluginId: string, thing: { readonly ability: string; readonly id: string }, windowId: number): boolean {
    const chats = this.waits.held();
    if (chats === null || !isIdOf(pluginId, thing.ability) || this.registry.find(thing.ability) === null) {
      return false;
    }
    chats.open(thing.ability, thing.id, windowId);
    return true;
  }

  openDay(windowId: number): boolean {
    const chats = this.waits.held();
    chats?.openDay(windowId);
    return chats !== null;
  }

  holdChats(pluginId: string, chats: AbilityChats): () => void {
    if (pluginId !== CHATS_OF) {
      this.ports.log(`the plugin "${pluginId}" may not keep the chats of the abilities`);
      return () => undefined;
    }
    return this.waits.hold(chats);
  }

  /** Resolves once every ability knows what waits in its chats. */
  idle(): Promise<void> {
    return this.waits.idle();
  }

  /** Whether a tool is there that reaches the internet, or may. */
  reachesWorld(): boolean {
    return this.usable().some(({ tools }) => tools.some(mayReachWorld));
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  private usable(): readonly RegisteredAbility[] {
    return this.registry.all().filter(({ pluginId }) => this.ports.mayUse?.(pluginId) !== false);
  }

  /** Whether a plugin brought one. */
  isOf(pluginId: string): boolean {
    return this.registry.all().some((one) => one.pluginId === pluginId);
  }

  private guarded<T>(ability: string, ask: () => T): T | undefined {
    try {
      return ask();
    } catch (error) {
      this.ports.log(`the ability "${ability}": ${error instanceof Error ? error.message : String(error)}`);
      return undefined;
    }
  }

  private readonly changed = (): void => this.listeners.forEach((listener) => listener());

  private registered(pluginId: string, ability: PluginAbility): () => void {
    const off = this.registry.register(pluginId, ability);
    const owner = off === null ? null : this.registry.find(ability.id);
    if (off === null || owner === null) {
      return () => undefined;
    }
    const key = `ability#${ability.id}`;
    const onMcp = owner.tools.some(({ mcp }) => mcp !== undefined);
    const takeOff = (): void => {
      off();
      if (onMcp) {
        this.ports.mcp.unregister(key);
      }
    };
    let quiet: (() => void) | undefined;
    try {
      if (onMcp) {
        this.ports.mcp.register(key, programTools(this.ports, owner));
      }
      quiet = ability.onChange?.(this.changed);
    } catch (error) {
      takeOff();
      throw error;
    }
    this.changed();
    this.waits.look();
    return () => {
      takeOff();
      this.changed();
      quiet?.();
    };
  }
}
