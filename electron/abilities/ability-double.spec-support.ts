/** Drey's side of the abilities with stand-ins for the read point and the owner, and a plugin that has nothing behind it. */
import type { AbilityAsk, AbilityCall, AbilityConversation, AbilityDone, AbilityThings, AbilityTool, PluginAbility, PluginMcpToolProvider } from '../../shared/plugin-api';
import { LookRoom, type LookSession, type Sight } from '../../shared/pictures';
import { Abilities, type WorldQuestion } from './index';

export const tool = (name: string, more: Partial<AbilityTool> = {}): AbilityTool => ({
  name,
  title: `Title of ${name}`,
  description: 'For the model.',
  parameters: { type: 'object', properties: { what: { type: 'string' } } },
  does: 'reads',
  run: async () => 'done',
  ...more,
});

/** The things of an ability; every id is one. */
export const things = (more: Partial<AbilityThings> = {}): { readonly things: AbilityThings } => ({ things: { read: async (id) => ({ title: `Thing ${id}` }), ...more } });

/** The pictures a model of this sight can be shown. */
export const lookOf = (kind: Exclude<Sight['kind'], 'unknown'>): LookSession => ({ model: 'Mock 1', sight: async () => ({ kind }), room: new LookRoom() });

export const HASH = 'a'.repeat(32);

export function abilityHost(more: { readonly stateLimitMs?: number; readonly mayUse?: (pluginId: string) => boolean } = {}) {
  const log: string[] = [];
  const worldAsked: WorldQuestion[] = [];
  const programAsked: string[] = [];
  const programs = new Map<string, PluginMcpToolProvider>();
  const guides = new Set<string>();
  const says = { world: true, program: null as string | null, workspaces: ['w1'] };
  const host = new Abilities(
    {
      ...(more.mayUse === undefined ? {} : { mayUse: more.mayUse }),
      reserved: new Set(['vault_read']),
      log: (message) => void log.push(message),
      guide: (_plugin, guide) => (guides.has(guide.id) ? null : (guides.add(guide.id), () => void guides.delete(guide.id))),
      judge: async (path, { mayReadPrivate }) => ({
        closed: path.startsWith('closed/') || (path.startsWith('private/') && !mayReadPrivate) ? 'Error: that folder is closed.' : null,
        private: path.startsWith('private/'),
        ...(path.startsWith('mails/') ? { foreign: 'Mails' } : {}),
      }),
      pictures: { picture: async (source) => ({ kind: 'made', picture: { attachment: { kind: 'image', mediaType: 'image/jpeg', base64: Buffer.from((await source())!).toString('base64') }, width: 4, height: 3, hash: HASH } }) },
      vaults: () => [{ id: 'v1', path: 'E:/home' }],
      askWorld: async (question) => (worldAsked.push(question), says.world),
      askOwner: async (call) => (programAsked.push(call.tool), says.program),
      workspaceId: () => 'w1',
      inWorkspace: (id, work) => (says.workspaces.includes(id ?? '') ? work([`vault of ${id}`]) : null),
      mcp: { register: (key, provider) => void programs.set(key, provider), unregister: (key) => void programs.delete(key) },
    },
    more.stateLimitMs,
  );
  const register = (parts: Partial<PluginAbility> = {}): (() => void) => host.register('demo', { id: 'demo', name: 'Demo', ...parts });
  /** One answer of a chat, and what it left. */
  const chat = ({ web = false, isPrivate = false, pointed = false, foreign = [] as readonly string[], guides: canRead = true, guidesRead = [] as readonly string[], mayReadPrivate = true, taken = [] as readonly string[], away = false, look = undefined as LookSession | undefined } = {}) => {
    const asks: AbilityAsk[] = [];
    const done: AbilityDone[] = [];
    const conversation: AbilityConversation = { guidesRead, pointed, onAsk: (ask) => void asks.push(ask), onDone: (one) => void done.push(one) };
    const calls = host.forChat({ conversation, taken: new Set(taken), guides: canRead, web: () => web, bound: () => isPrivate, foreign: () => foreign, vaultIds: ['v1'], workspaceId: 'w1', mayReadPrivate, ...(away ? { away: true as const } : {}), ...(look === undefined ? {} : { look }) });
    return { calls, asks, done, call: (name: string, args: Record<string, unknown> = {}, signal = new AbortController().signal) => calls.run(name, args, signal) };
  };
  const press = (ask: AbilityAsk, more: { readonly isPrivate?: boolean; readonly signal?: AbortSignal; readonly starting?: () => Promise<void> } = {}) =>
    host.press({ ask, mayReadPrivate: true, private: more.isPrivate === true, signal: more.signal ?? new AbortController().signal, starting: more.starting ?? (async () => undefined) });
  return { host, log, says, worldAsked, programAsked, programs, guides, register, chat, press };
}

/** A tool that keeps the calls it got. */
export function recorded(name: string, more: Partial<AbilityTool> = {}) {
  const got: { readonly args: Record<string, unknown>; readonly call: AbilityCall }[] = [];
  return { got, tool: tool(name, { run: async (args, call) => (got.push({ args: { ...args }, call }), 'done'), ...more }) };
}
