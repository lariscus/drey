/**
 * The abilities the plugins registered (ADR-0204). A part that cannot be taken is left out and logged; what came first
 * stays. An ability that went takes its running calls along.
 */
import type { AbilityOpener, AbilityTool, PluginAbility } from '../../shared/plugin-api';
import { DREY_OPENS } from '../../shared/plugin-api/places';

export interface RegisteredAbility {
  readonly pluginId: string;
  readonly ability: PluginAbility;
  /** The tools that were taken. */
  readonly tools: readonly AbilityTool[];
  /** What Pia opens by name: those that were taken. */
  readonly opens: readonly AbilityOpener[];
  /** Whether its guide is among the guides, so its tools can wait for it. */
  readonly guided: boolean;
  /** Aborted when the ability goes. */
  readonly gone: AbortSignal;
}

export interface RegistryPorts {
  /** The names of Drey's own tools. */
  readonly reserved: ReadonlySet<string>;
  /** Puts the ability's guide among the guides; the returned function takes it off again, null: it was refused. */
  readonly guide: (pluginId: string, guide: NonNullable<PluginAbility['guide']>) => (() => void) | null;
  readonly log: (message: string) => void;
}

const TOOL_NAME = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const PART = /^[a-z][a-z0-9-]{0,31}$/;

/** Whether a plugin may name an ability so. */
export const isIdOf = (pluginId: string, id: unknown): boolean => id === pluginId || (typeof id === 'string' && id.startsWith(`${pluginId}.`) && PART.test(id.slice(pluginId.length + 1)));

/** What of a tool has not the form of `AbilityTool`: a plugin may be plain JavaScript. */
function formProblem(tool: Partial<Record<keyof AbilityTool, unknown>> | null | undefined): string | null {
  if (!TOOL_NAME.test(String(tool?.name))) {
    return "its name has another form than a tool's";
  }
  if (typeof tool?.title !== 'string' || typeof tool.description !== 'string') {
    return 'it has no title or no description';
  }
  const parameters = tool.parameters as { readonly type?: unknown } | null | undefined;
  if (typeof parameters !== 'object' || parameters?.type !== 'object') {
    return 'its parameters are no JSON schema of an object';
  }
  return typeof tool.run === 'function' ? null : 'it has no run function';
}

export class AbilityRegistry {
  private entries: readonly RegisteredAbility[] = [];

  constructor(private readonly ports: RegistryPorts) {}

  all(): readonly RegisteredAbility[] {
    return this.entries;
  }

  find(id: string): RegisteredAbility | null {
    return this.entries.find(({ ability }) => ability.id === id) ?? null;
  }

  /** The returned function takes it off; null: it was refused. */
  register(pluginId: string, ability: PluginAbility): (() => void) | null {
    const refused = this.refusal(pluginId, ability);
    if (refused !== null) {
      this.ports.log(`the ability "${String(ability?.id).slice(0, 80)}" of "${pluginId}" is not taken: ${refused}`);
      return null;
    }
    const over = new AbortController();
    const tools = this.taken(ability);
    const guideOff = ability.guide === undefined ? null : this.ports.guide(pluginId, ability.guide);
    const entry: RegisteredAbility = { pluginId, ability, tools, opens: this.opened(ability), guided: guideOff !== null, gone: over.signal };
    this.entries = [...this.entries, entry];
    return () => {
      this.entries = this.entries.filter((one) => one !== entry);
      guideOff?.();
      over.abort();
    };
  }

  private refusal(pluginId: string, ability: PluginAbility): string | null {
    if (!isIdOf(pluginId, ability?.id)) {
      return `its id has to be "${pluginId}" or "${pluginId}.<name>"`;
    }
    if (typeof ability.name !== 'string' || ability.name.trim() === '') {
      return 'it has no name';
    }
    return this.find(ability.id) === null ? null : 'there is one with that id already, and it stays';
  }

  private opened(ability: PluginAbility): readonly AbilityOpener[] {
    const kinds = new Set<string>([...DREY_OPENS, ...this.entries.flatMap(({ opens }) => opens.map(({ kind }) => kind))]);
    return (ability.opens ?? []).filter((opener) => {
      const formed = PART.test(String(opener?.kind)) && typeof opener.names === 'string' && typeof opener.open === 'function';
      if (!formed || kinds.has(opener.kind)) {
        this.ports.log(`what the ability "${ability.id}" opens as "${String(opener?.kind).slice(0, 80)}" is not offered: ${formed ? 'that word is taken' : 'it has not the form of one'}`);
        return false;
      }
      kinds.add(opener.kind);
      return true;
    });
  }

  private taken(ability: PluginAbility): readonly AbilityTool[] {
    const names = new Set([...this.ports.reserved, ...this.entries.flatMap(({ tools }) => tools.map(({ name }) => name))]);
    return (ability.tools ?? []).filter((tool) => {
      const problem = formProblem(tool) ?? (names.has(tool.name) ? 'another tool has that name, and it stays' : null);
      if (problem !== null) {
        this.ports.log(`the tool "${String(tool?.name).slice(0, 80)}" of the ability "${ability.id}" is not offered: ${problem}`);
        return false;
      }
      names.add(tool.name);
      return true;
    });
  }
}
