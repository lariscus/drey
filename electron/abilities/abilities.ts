/**
 * What plugins add to Pia (ADR-0204): `ctx.abilities` behind the SDK, the tools of an answer, the owner's click, and the
 * tools for connected programs. Nothing here calls an ability by itself.
 */
import type { AbilityPress, AbilityPressed, AbilityRequest, AbilityState, AbilityThing, PluginAbility, PluginMcpToolProvider } from '../../shared/plugin-api';
import { raceSignal } from '../../shared/vault-tools';
import { AbilityRegistry, type RegisteredAbility, type RegistryPorts } from './ability-registry';
import { chatCalls, type ChatCallPorts, type ChatCallRequest, type ChatCalls } from './ability-chat-calls';
import { programTools, type ProgramPorts } from './ability-mcp';
import { pressCard, type PressPorts } from './ability-press';
import { mayReachWorld } from './ability-rule';
import { judgedText } from './judged-text';

/** A line on how things stand comes from memory; without a limit a plugin that hangs would hold back every message. */
export const STATE_LIMIT_MS = 5_000;

export interface AbilitiesPorts extends RegistryPorts, Omit<ChatCallPorts, 'abilities'>, ProgramPorts, Pick<PressPorts, 'inWorkspace'> {
  readonly mcp: { register(key: string, provider: PluginMcpToolProvider): void; unregister(key: string): void };
}

export class Abilities {
  private readonly registry: AbilityRegistry;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly ports: AbilitiesPorts,
    private readonly stateLimitMs = STATE_LIMIT_MS,
  ) {
    this.registry = new AbilityRegistry(ports);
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
    return chatCalls({ ...this.ports, abilities: () => this.registry.all() }, request);
  }

  press(press: AbilityPress): Promise<AbilityPressed> {
    const find: PressPorts['find'] = (id, name) => {
      const owner = this.registry.find(id);
      const tool = owner?.tools.find((one) => one.name === name);
      return owner === null || tool === undefined ? null : { owner, tool };
    };
    return pressCard({ ...this.ports, find }, press);
  }

  async states(request: AbilityRequest): Promise<readonly AbilityState[]> {
    const read = await Promise.all(this.registry.all().map((owner) => this.stateOf(owner, request)));
    return read.filter((state) => state !== null);
  }

  async thing(ability: string, id: string): Promise<AbilityThing | null> {
    return (await this.registry.find(ability)?.ability.things?.read(id)) ?? null;
  }

  openThing(ability: string, id: string, windowId: number): void {
    this.registry.find(ability)?.ability.things?.open?.(id, windowId);
  }

  /** Whether a tool is there that reaches the internet, or may. */
  reachesWorld(): boolean {
    return this.registry.all().some(({ tools }) => tools.some(mayReachWorld));
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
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
    return () => {
      takeOff();
      this.changed();
      quiet?.();
    };
  }

  private async stateOf(owner: RegisteredAbility, request: AbilityRequest): Promise<AbilityState | null> {
    const { ability } = owner;
    if (ability.state === undefined) {
      return null;
    }
    const over = new AbortController();
    const timer = setTimeout(() => over.abort(), this.stateLimitMs);
    const signal = AbortSignal.any([request.signal, owner.gone, over.signal]);
    try {
      const said = await raceSignal(new Promise<Awaited<ReturnType<NonNullable<PluginAbility['state']>>>>((resolve) => resolve(ability.state!({ ...request, signal }))), signal);
      if (said === null || (typeof said === 'string' ? said : said.text).trim() === '') {
        return null;
      }
      const judged = await judgedText(this.ports, typeof said === 'string' ? { text: said, files: [] } : said, request.mayReadPrivate);
      return judged.closed ? null : { ability: ability.name, text: judged.text, private: judged.private, foreign: judged.foreign };
    } catch (error) {
      if (request.signal.aborted) {
        throw error;
      }
      if (owner.gone.aborted) {
        return null;
      }
      this.ports.log(`the state of the ability "${ability.id}" was left out: ${over.signal.aborted ? `nothing within ${this.stateLimitMs} ms` : error instanceof Error ? error.message : String(error)}`);
      return { ability: ability.name, text: null, private: false, foreign: [] };
    } finally {
      clearTimeout(timer);
    }
  }
}
