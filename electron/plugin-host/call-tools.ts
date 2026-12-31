/**
 * The tools of one plugin chat call (ADR-0049, ADR-0063, ADR-0071), split from `plugin-context.ts`: the vault set's
 * options, the merge of every tool set a call opts into, and the dispatcher that runs a name where it was offered
 * from. The reader of the call is its {@link CallReader} — decided once when the request starts (ADR-0141, M3).
 */
import { knownContextWindow, pluginUse, type AppConfig } from '../../shared/app-config';
import { activeLlm } from '../../shared/config/plugin-model';
import { AWAY_ASKS, resultCharsFor, type ChatAttachment, type ClearedAnswer, type ToolAnswer, type ToolSpec } from '../../shared/llm';
import type { MainPluginContext } from '../../shared/plugin-api';
import { attachmentPath } from '../../shared/conversation';
import { ATTACHMENTS_DIR } from '../../shared/asset-name';
import { isPdfPath } from '../../shared/pdf-text';
import { LookRoom } from '../../shared/pictures';
import { DEFAULT_CHATS_DIR } from '../../shared/structural-folders';
import { companionSignature } from '../../shared/review';
import { i18n } from '../../shared/i18n';
import { WEB_FETCH_TOOL_NAME, WEB_SEARCH_TOOL_NAME } from '../../packages/web-tools/src';
import { guideAsked, guideReadSpec } from '../../shared/guides';
import { errandNames, openedBy } from '../../shared/errands';
import { errandCall, type ErrandCall, GivenTexts, OWN_TABS_SOURCE, nobodyToAsk, stepSession, withForeignSources } from '../../shared/vault-tools';
import { NO_VAULT, suggestSession, type VaultCallOptions, type VaultTools, type VaultWriteRule } from '../mcp';
import type { ChatCalls } from '../abilities';
import type { CallGroupTools } from '../conversation';
import { DREY_TOOL_NAMES } from './drey-tool-names';
import type { PluginHostDeps } from './plugin-host';

/**
 * What a plugin call may do with the vault tools (ADR-0071): the vaults
 * the caller named are the scope of reading AND writing, the vault
 * group's rule decides whether it may write and whether it asks, and the
 * app's own folders stay out. `extra` carries the files that are in scope
 * by themselves (the attached note), the caller's change listener, and
 * the call's cancellation signal. A change to an existing Markdown note
 * becomes suggestions (req-404): every call gets its own suggest session. With `direct` (the owner asked in a
 * conversation) it is written at once instead, and the text before is kept as the step of this call; the suggest
 * session then serves `vault_propose` and the change record of a diagram.
 * Pure, spec-covered.
 */
export function assistantVaultOptions(
  scope: readonly string[] | undefined,
  write: VaultWriteRule,
  extra: { readonly direct?: boolean; readonly given?: GivenTexts } & Pick<VaultCallOptions, 'files' | 'onChange' | 'signal' | 'readOnlyPaths' | 'exclude' | 'author' | 'look' | 'insert' | 'access' | 'bound' | 'foreign' | 'reach' | 'errand' | 'errandNames' | 'resultChars' | 'chats'> = {},
): VaultCallOptions {
  return {
    ...(scope !== undefined ? { scope } : {}),
    write,
    origin: 'assistant',
    protectAppFolders: true,
    // D-199 (closed in req-817): the read deny list holds on this door as on a companion's turn, a link judged by its target.
    denyList: true,
    // req-817: the gate of the assistant's access — inside a workspace the right per folder decides the reach (decision 4).
    ...(extra.access !== undefined ? { access: extra.access } : {}),
    ...(extra.bound !== undefined ? { bound: extra.bound } : {}),
    ...(extra.foreign !== undefined ? { foreign: extra.foreign } : {}),
    ...(extra.reach !== undefined ? { reach: extra.reach } : {}),
    ...(extra.chats !== undefined ? { chats: extra.chats } : {}),
    ...(extra.resultChars !== undefined ? { resultChars: extra.resultChars } : {}),
    // ADR-0113 (req-404), ADR-0124 (req-675): the built-in assistant's change to an existing note waits as
    // tracked changes, one suggestion per change — one session per call.
    // req-829: a review pass signed by a profile never proposes over another author's open suggestion.
    suggest: suggestSession(extra.author ?? companionSignature(i18n.names()['pia']), extra.author !== undefined),
    // A reviewer never writes, whatever its caller says.
    ...(extra.direct === true && extra.author === undefined ? { steps: stepSession() } : {}),
    ...(extra.errand !== undefined ? { errand: extra.errand } : {}),
    ...(extra.errandNames !== undefined ? { errandNames: extra.errandNames } : {}),
    given: extra.given ?? new GivenTexts(),
    // req-698 (SDK 1.127 `vaultToolsAuthor`): a review pass signs its comments with its profile's label.
    ...(extra.author !== undefined ? { author: extra.author } : {}),
    ...(extra.files !== undefined && extra.files.length > 0 ? { files: extra.files } : {}),
    ...(extra.onChange !== undefined ? { onChange: extra.onChange } : {}),
    ...(extra.signal !== undefined ? { signal: extra.signal } : {}),
    // req-581: the companion's memory file — read-only for the assistant's tools while a companion is offered.
    ...(extra.readOnlyPaths !== undefined && extra.readOnlyPaths.length > 0 ? { readOnlyPaths: extra.readOnlyPaths } : {}),
    ...(extra.look !== undefined ? { look: extra.look } : {}),
    ...(extra.insert !== undefined ? { insert: extra.insert } : {}),
    // req-675: the tools the caller left out of this call (SDK 1.110 `vaultToolsExclude`).
    ...(extra.exclude !== undefined && extra.exclude.length > 0 ? { exclude: extra.exclude } : {}),
  };
}

/**
 * Bridges one model tool call to the base `VaultTools`, flattening the
 * result to text. A failed call reads `Error: …` — the one convention the
 * tool loop and the model go by (ADR-0071).
 */
export async function runVaultTool(
  vaultTools: VaultTools | undefined,
  name: string,
  argsJson: string,
  callOptions?: VaultCallOptions,
): Promise<string> {
  return (await runVaultToolResult(vaultTools, name, argsJson, callOptions)).text;
}

/** What a call answered, and what it read: something of a *Private* folder, or text from others (by its sources). */
interface CallResult {
  readonly text: string;
  readonly pictures?: readonly ChatAttachment[];
  readonly private?: true;
  readonly foreign?: readonly string[];
  /** The one vault it worked in. */
  readonly vault?: string;
  readonly folders?: readonly string[];
}

/** {@link runVaultTool}'s text, and the read point's word on what the call let through. */
export async function runVaultToolResult(
  vaultTools: VaultTools | undefined,
  name: string,
  argsJson: string,
  callOptions?: VaultCallOptions,
): Promise<CallResult> {
  if (!vaultTools) {
    return { text: 'Error: the vault tools are not available.' };
  }
  let args: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(argsJson || '{}');
    if (parsed && typeof parsed === 'object') {
      args = parsed as Record<string, unknown>;
    }
  } catch {
    return { text: `Error: the arguments of ${name} are not valid JSON — send one JSON object.` };
  }
  const result = await vaultTools.call(name, args, callOptions);
  const text = result.content.map((block) => block.text).join('\n');
  return { text: result.isError === true && !text.startsWith('Error:') ? `Error: ${text}` : text, ...(result.pictures === undefined ? {} : { pictures: result.pictures }), ...(result.private === true ? { private: true as const } : {}), ...(result.foreign === undefined ? {} : { foreign: result.foreign }), ...(result.vault === undefined ? {} : { vault: result.vault }) };
}

/** What a call that let through something of a *Private* folder tells its caller (`vaultToolsReadPrivate`, SDK 1.188). */
type ReadPrivate = NonNullable<NonNullable<ChatOptions>['vaultToolsReadPrivate']>;

/** One call of a plugin's chat; what it read of a *Private* folder or from others is reported to the caller, who records it before the text goes on: a record that fails rejects, and the text stays here. */
async function reporting(call: { readonly name: string; readonly argsJson: string; readonly readPrivate: ReadPrivate; readonly workedIn: NonNullable<ChatOptions>['vaultToolsWorkedIn']; readonly reads: ForeignInCall }, result: Promise<CallResult>): Promise<ToolAnswer> {
  const done = await result;
  if (done.vault !== undefined) {
    call.workedIn?.(done.vault, done.folders);
  }
  await call.reads.addRead(done.foreign ?? []);
  if (done.private === true) {
    await call.readPrivate({ name: call.name, argsJson: call.argsJson });
  }
  return done.pictures === undefined ? done.text : { text: done.text, pictures: done.pictures };
}

/** The text from others one request read, beside what its conversation read before (the caller says so; ADR-0152). */
class ForeignInCall {
  private here: readonly string[] = [];

  constructor(
    private readonly options: ChatOptions,
    private readonly tabsBrought: (chat: string) => void = () => undefined,
  ) {}

  readonly sources = (): readonly string[] => withForeignSources(this.options?.vaultToolsForeign?.() ?? [], this.here);

  /** What the record of another chat says is among it. */
  async addRead(sources: readonly string[]): Promise<void> {
    if (sources.includes(OWN_TABS_SOURCE) && this.options?.webTabs !== undefined) {
      this.tabsBrought(this.options.webTabs.chat);
    }
    await this.add(sources);
  }

  /** Rejects while the caller cannot record it: the text then stays here, and the next read tries again. */
  async add(sources: readonly string[]): Promise<void> {
    if (sources.length > 0) {
      this.here = withForeignSources(this.here, sources);
      await this.options?.vaultToolsReadForeign?.(this.here);
    }
  }
}

/** What the chat facade asks of the companion seam (req-581): the files the assistant's tools may not change. */
export interface CompanionGuard {
  readOnlyPaths(): readonly string[];
}

export const NO_COMPANION: CompanionGuard = { readOnlyPaths: () => [] };

/** What `ctx.llm.chat` and `ctx.llm.toolSpecs` both read of a call's options (SDK 1.96). */
export type ChatOptions = Parameters<MainPluginContext['llm']['chat']>[1];
export type ToolDeps = Pick<PluginHostDeps, 'appConfig' | 'turnProfiles' | 'vaultManager' | 'vaultTools' | 'assistantToolbox' | 'repoTools' | 'readPoint' | 'conversationTools' | 'abilities' | 'guides' | 'turnProject' | 'pictures' | 'webTabs' | 'log' | 'judgeChat'>;

/** The settings with the rights of the turn's profile. */
const settingsOf = ({ appConfig, turnProfiles }: Pick<ToolDeps, 'appConfig' | 'turnProfiles'>): AppConfig => (turnProfiles ?? appConfig).get();

/** A call's tools: the merged definitions, and the dispatcher that runs each name where it was offered from. */
export interface CallTools {
  /** A tool can come in while the answer is written: one that waits for the guide of its ability. */
  readonly merged: ToolSpec[];
  /** Null when the call offers no tool. */
  readonly run: ((name: string, argsJson: string, signal?: AbortSignal) => Promise<ToolAnswer>) | null;
  readonly maxToolRounds: number;
  /** An answer no longer goes to the model: what it had given counts as not given. */
  cleared(answer: ClearedAnswer): void;
  /** Another request of the call goes to the model. */
  nextRound(): void;
}

/**
 * The read point's reader of one call: rule 1's flag, decided when the request starts, and — for a request that runs
 * — the check that it still goes to the connection it was judged on (`RequestRoute`). `toolSpecs` measures without it.
 */
export interface CallReader {
  readonly readsPrivate: boolean;
  check?(): void;
}

/** What one call's tools are built from besides the deps and the options. */
export interface CallContext {
  readonly signal?: AbortSignal;
  readonly companion: CompanionGuard;
  readonly reader: CallReader;
  /** Whether Drey quits: then no tool of a running answer runs any more. */
  readonly closing?: () => boolean;
}

/** The access a vault-tool call of this process carries, for its reader — none outside a workspace. */
function callAccess(deps: { readonly readPoint: Pick<PluginHostDeps['readPoint'], 'access'> }, reader: CallReader): Pick<VaultCallOptions, 'access'> {
  const access = deps.readPoint.access(reader.readsPrivate);
  return access === undefined ? {} : { access };
}

/** The pictures of a call that takes them: its model, asked only over the connection the call was judged on. */
function lookOf({ pictures }: Pick<ToolDeps, 'pictures'>, options: ChatOptions, reader: CallReader, room: LookRoom): Pick<VaultCallOptions, 'look'> {
  if (pictures === undefined || options?.vaultToolsPictures !== true) {
    return {};
  }
  const { model } = options;
  return { look: { model: pictures.modelName(model), sight: (signal) => pictures.sight(model, { ...(signal === undefined ? {} : { signal }), beforeRound: () => reader.check?.() }), room } };
}

/** The way of a picture of the web into a note: only where the owner sees the conversation and pages may be read. */
function insertOf(deps: Pick<ToolDeps, 'assistantToolbox' | 'appConfig' | 'turnProfiles'>, options: ChatOptions): Pick<VaultCallOptions, 'insert'> {
  const { assistantToolbox } = deps;
  const chat = options?.webTabs?.chat;
  const ask = options?.askForPicture;
  if (chat === undefined || ask === undefined || options?.externalTools !== true || assistantToolbox === undefined || !settingsOf(deps).tools.webFetch.enabled) {
    return {};
  }
  return { insert: { fetched: (args) => assistantToolbox.web.pictures.fetched(chat, args), ask } };
}

/** The files of the call, each in the vault it belongs to (an unnamed one: the active vault). */
function callFiles(options: ChatOptions, activeVaultId: string | null): VaultCallOptions['files'] {
  return (options?.vaultToolsFiles ?? []).flatMap((file) => {
    const vaultId = file.vaultId === null ? NO_VAULT : (file.vaultId ?? activeVaultId);
    return vaultId === null
      ? []
      : [{ vaultId, path: file.path, ...(file.live === true ? { live: true } : {}), ...(file.liveSeen !== undefined ? { liveSeen: file.liveSeen } : {}) }];
  });
}

/** The texts of its files the call's message carries. */
function givenTexts(options: ChatOptions, activeVaultId: string | null): GivenTexts {
  const given = new GivenTexts();
  for (const file of options?.vaultToolsFiles ?? []) {
    const vaultId = file.vaultId === null ? NO_VAULT : (file.vaultId ?? activeVaultId);
    if (vaultId !== null && file.text !== undefined) {
      given.whole(vaultId, file.path, file.text.replace(/\r\n/g, '\n'));
    }
  }
  return given;
}

/** Takes back what a cleared answer had given: the text of a note that was read, the places of pictures. */
function forget({ call, pictures }: ClearedAnswer, given: GivenTexts | undefined, room: LookRoom): void {
  room.cleared(pictures);
  if (call?.function.name === 'vault_read') {
    given?.cleared(JSON.parse(call.function.arguments) as Record<string, unknown>);
  }
}

/** What a writing tool group answers in a bound conversation (ADR-0141 rule 3): its calls are not asked. */
export const GROUP_BOUND =
  'Error: this conversation read a Private folder, and this tool changes things without asking the user — it does not run here. Tell the user what you would have done instead.';

/** All that a message from a page outside Drey may do with a file (ADR-0215): read the PDF that came with it. */
const AWAY_TOOLS: ReadonlySet<string> = new Set(['vault_read', 'vault_look']);

/** Of the files a caller names for such a message, the PDFs beside a chat: what a page sends is kept there. */
function awayFiles(files: VaultCallOptions['files'], vaults: readonly { readonly id: string; readonly chatsDir?: string }[]): NonNullable<VaultCallOptions['files']> {
  return (files ?? []).filter(({ vaultId, path }) => {
    const vault = vaults.find(({ id }) => id === vaultId);
    return vault !== undefined && isPdfPath(path) && attachmentPath(path) === path && path.startsWith(`${vault.chatsDir ?? DEFAULT_CHATS_DIR}/`) && path.split('/').at(-2) === ATTACHMENTS_DIR;
  });
}

/** The vault set's options for one call (ADR-0071): the caller's scope, the group's rule, the reader's access. */
function callVaultOptions(deps: ToolDeps, options: ChatOptions, call: CallContext, { room, ...read }: { readonly bound: () => boolean; readonly foreign: () => readonly string[]; readonly room: LookRoom }): VaultCallOptions {
  const { signal, companion, reader } = call;
  // With the rights, the vaults they are for: a project opened since the turn was sent is none of them.
  const reach = {
    vaults: deps.turnProject?.listVaults() ?? deps.vaultManager.listVaults(),
    activeVaultId: deps.turnProject === undefined ? deps.vaultManager.getActiveVaultId() : deps.turnProject.activeVaultId(),
  };
  // `tasks_list` is not part of the set — the assistant brings its own and leaves it out on purpose where the task
  // index would answer for the wrong vault.
  const config = settingsOf(deps);
  const llm = activeLlm(config.llm);
  const contextTokens = knownContextWindow(llm, options?.model?.trim() || llm.model);
  const names = errandNames(i18n.names()['pia'] ?? '', config.assistant.name);
  const vaultOptions = assistantVaultOptions(options?.vaultToolsScope, config.tools.vault.write, {
    files: callFiles(options, reach.activeVaultId),
    given: givenTexts(options, reach.activeVaultId),
    errandNames: names,
    // ADR-0176: all but its own place waits, whatever the caller says about the rest.
    ...(options?.vaultToolsErrand !== undefined ? { errand: errandCall(options.vaultToolsErrand, names) } : options?.vaultToolsChanges === 'write' ? { direct: true } : {}),
    ...(options?.onVaultChange !== undefined ? { onChange: options.onVaultChange } : {}),
    ...(signal !== undefined ? { signal } : {}),
    readOnlyPaths: companion.readOnlyPaths(),
    ...(options?.vaultToolsExclude !== undefined ? { exclude: options.vaultToolsExclude } : {}),
    ...(options?.vaultToolsAuthor !== undefined && options.vaultToolsAuthor.trim() !== '' ? { author: options.vaultToolsAuthor.trim() } : {}),
    // The read point judges the reader of this call: its connection with the model it picked.
    ...callAccess(deps, reader),
    ...lookOf(deps, options, reader, room),
    ...insertOf(deps, options),
    // ADR-0226: an answer in a chat he sees; an errand, a review and a comment thread have no need of his chats.
    ...(deps.judgeChat !== undefined && options?.abilities !== undefined && options.vaultToolsErrand === undefined ? { chats: deps.judgeChat } : {}),
    reach,
    ...read,
    ...(contextTokens === null ? {} : { resultChars: resultCharsFor(contextTokens) }),
  });
  if (options?.away === true) {
    return { ...vaultOptions, filesOnly: true, files: awayFiles(vaultOptions.files, reach.vaults) };
  }
  // An empty scope is a call for its files alone, also where the rights name vaults.
  return options?.vaultToolsScope?.length === 0 ? { ...vaultOptions, filesOnly: true } : vaultOptions;
}

/** The specs one call offers, by where each runs. */
interface Offered {
  /** The caller's own tools, those that come with a guide included. */
  readonly pluginNames: ReadonlySet<string>;
  /** Those by the id of their guide; one that was read is gone from here. */
  readonly guided: Map<string, readonly ToolSpec[]>;
  readonly vaultSpecs: readonly ToolSpec[];
  readonly repoSpecs: readonly ToolSpec[];
  readonly repos: ReturnType<NonNullable<ToolDeps['repoTools']>['repositories']>;
  readonly grouped: CallGroupTools | null;
  readonly externalSpecs: readonly ToolSpec[];
  /** ADR-0175: the tool that reads a guide, while there is one. */
  readonly guideSpecs: readonly ToolSpec[];
  /** ADR-0204: the tools of the abilities, each held to its rule. Null: this is no turn of a chat the owner sees. */
  readonly abilities: ChatCalls | null;
  readonly merged: ToolSpec[];
}

/** What of the tools outside Drey an errand may use: the web, no server of the owner's. */
const WEB_TOOLS: ReadonlySet<string> = new Set([WEB_FETCH_TOOL_NAME, WEB_SEARCH_TOOL_NAME]);

/** Whether the owner is asked before each call of a web tool. */
const asksFirst = (tools: AppConfig['tools'], name: string): boolean => (name === WEB_SEARCH_TOOL_NAME ? tools.webSearch : tools.webFetch).approval === 'ask';

/** Keeps what an errand read of the web: only a page that came is one its result may link to. */
function noteWeb(errand: ErrandCall, name: string, call: { readonly argsJson: string; readonly text: string }): void {
  errand.pages.lookedUp = true;
  const url = argsShown(call.argsJson)['url'];
  if (name === WEB_FETCH_TOOL_NAME && !call.text.startsWith('Error:') && typeof url === 'string') {
    openedBy(url).forEach((address) => errand.pages.opened.add(address));
  }
}

/** The plugin's own tools of the call, without one that takes the name of a tool of Drey's. */
function ownTools(deps: ToolDeps, tools: readonly ToolSpec[]): ToolSpec[] {
  return tools.filter((tool) => {
    if (!DREY_TOOL_NAMES.has(tool.name)) {
      return true;
    }
    deps.log(`a plugin's tool "${tool.name}" is not offered to the model: a tool of Drey's own has that name`, 'warn');
    return false;
  });
}

/** Whether the caller keeps what a conversation read from others, and says it again: without both, the rules for one that read his own tabs would not hold. */
const keepsForeign = (options: ChatOptions): boolean => options?.vaultToolsForeign !== undefined && options.vaultToolsReadForeign !== undefined;

/** What the answer's other tools leave to the abilities. */
function abilityCalls(deps: ToolDeps, options: ChatOptions, reader: CallReader, call: { readonly vault: VaultCallOptions; readonly bound: () => boolean; readonly foreign: () => readonly string[]; readonly taken: ReadonlySet<string>; readonly guides: boolean }): ChatCalls | null {
  const { abilities, turnProject } = deps;
  if (options?.abilities === undefined || abilities === undefined || options.vaultToolsErrand !== undefined) {
    return null;
  }
  const { bound, foreign, taken, guides, vault } = call;
  const turn = deps.turnProfiles?.get();
  const web = (): boolean => options.externalTools === true && deps.turnProfiles?.lost('web', '') == null;
  return abilities.forChat({ ...(vault.look === undefined ? {} : { look: vault.look }), ...(turn === undefined ? {} : { profile: turn.profiles.default }), ...(options.away === true ? { away: true as const } : {}), conversation: options.abilities, bound, foreign, taken, guides, web, vaultIds: guideVaults(options, vault), workspaceId: turnProject?.workspaceId() ?? null, mayReadPrivate: reader.readsPrivate });
}

/** The merge (the names of Drey's own tools are reserved; then the plugin's tools, the repositories, the groups, the external tools, the abilities). */
function offered(deps: ToolDeps, options: ChatOptions, reader: CallReader, vault: { readonly options: VaultCallOptions; readonly bound: () => boolean; readonly foreign: () => readonly string[] }): Offered {
  const pluginTools = ownTools(deps, options?.tools ?? []);
  const guided = new Map(Object.entries(options?.guidedTools ?? {}).map(([guide, tools]) => [guide, ownTools(deps, tools)]));
  // A name that comes later is taken from the start.
  const pluginNames = new Set([...pluginTools, ...[...guided.values()].flat()].map((tool) => tool.name));
  // req-817: offered only where the call reaches a vault or a file — the right's vaults count (decision 4).
  // ADR-0215: a message from a page outside Drey reaches no note, no code, no group and no server of his, whatever the caller says.
  const away = options?.away === true;
  const reaches = options?.vaultTools === true && (!away || (vault.options.files ?? []).length > 0);
  const vaultSpecs =
    reaches && deps.vaultTools !== undefined && deps.vaultTools.reaches(vault.options)
      ? deps.vaultTools.toolSpecs(vault.options).filter(({ name }) => !away || AWAY_TOOLS.has(name))
      : [];
  // req-611: the repository tools, read once per call — none outside a workspace or without a repository.
  const repoHost = !away && options?.repoTools === true ? deps.repoTools : undefined;
  const repos = repoHost?.repositories(reader.readsPrivate) ?? [];
  const repoSpecs = repoHost === undefined ? [] : repoHost.tools.specs(repos);
  // req-883 (SDK 1.163): a writing group only while the call reaches a vault and the vault set writes unasked
  // (`tools.vault.write` is auto) — a group's call is not asked; ADR-0141 rule 3: never in a bound conversation.
  const writable = (options?.vaultToolsScope ?? []).length > 0 && settingsOf(deps).tools.vault.write === 'auto' && !vault.bound();
  // An errand gets no group at all: whether a group changes something is only what its plugin says of itself.
  const grouped = away || options?.toolGroups === undefined || deps.conversationTools === undefined || options.vaultToolsErrand !== undefined ? null : deps.conversationTools.forCall({ groups: options.toolGroups, mayUse: (pluginId) => deps.turnProfiles?.mayUse(pluginId) !== false, writable, taken: new Set([...pluginNames, ...DREY_TOOL_NAMES]) });
  const taken = new Set([...pluginNames, ...vaultSpecs, ...repoSpecs, ...(grouped?.specs ?? [])].map((spec) => (typeof spec === 'string' ? spec : spec.name)));
  const toolbox = deps.assistantToolbox;
  const externalSpecs = options?.externalTools === true && toolbox !== undefined ? toolbox.specs(!away && options.webTabs !== undefined, keepsForeign(options)).filter((spec) => !taken.has(spec.name) && ((options.vaultToolsErrand === undefined && !away) || WEB_TOOLS.has(spec.name))) : [];
  const guideSpecs = options?.guides === true && (deps.guides?.list().length ?? 0) > 0 ? [guideReadSpec()] : [];
  const others = [...pluginTools, ...vaultSpecs, ...repoSpecs, ...guideSpecs, ...(grouped?.specs ?? []), ...externalSpecs];
  const abilities = abilityCalls(deps, options, reader, { vault: vault.options, bound: vault.bound, foreign: vault.foreign, taken: new Set([...others.map(({ name }) => name), ...DREY_TOOL_NAMES]), guides: guideSpecs.length > 0 });
  return { pluginNames, guided, vaultSpecs, repoSpecs, repos, grouped, externalSpecs, guideSpecs, abilities, merged: [...others, ...(abilities?.specs ?? [])] };
}

/** Why a writing group's call does not run: never in a bound conversation, and after text from others only when the owner agrees. */
async function groupRefusal(deps: ToolDeps, call: { readonly name: string; readonly argsJson: string; readonly signal: AbortSignal | undefined }, read: { readonly bound: boolean; readonly foreign: readonly string[] }): Promise<string | null> {
  if (read.bound) {
    return GROUP_BOUND;
  }
  if (read.foreign.length === 0) {
    return null;
  }
  return deps.vaultTools === undefined ? nobodyToAsk(read.foreign) : deps.vaultTools.askForeign({ tool: call.name, args: argsShown(call.argsJson) }, read.foreign, call.signal);
}

/** A call's arguments as the question shows them. */
function argsShown(argsJson: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(argsJson || '{}');
    return parsed !== null && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : { arguments: argsJson };
  } catch {
    return { arguments: argsJson };
  }
}

/** The vaults a guide may speak about: the scope of the vault tools, all of the call's vaults where it names none. */
function guideVaults(options: ChatOptions, vault: VaultCallOptions): readonly string[] {
  if (options?.vaultTools !== true) {
    return [];
  }
  return options.vaultToolsScope ?? (vault.reach?.vaults ?? []).map(({ id }) => id);
}

const offers = (specs: readonly ToolSpec[], name: string): boolean => specs.some((spec) => spec.name === name);

/**
 * Why a tool that was offered no longer runs: he took the one right it rests on away while the answer is written. The vault
 * set asks the right to notes itself, for the attached note may be changed also with *Read only*; a plugin's own tools are
 * its own to judge.
 */
function lostRight({ turnProfiles }: ToolDeps, { externalSpecs, abilities, grouped }: Offered, name: string): string | null {
  if (turnProfiles === undefined) {
    return null;
  }
  if (offers(externalSpecs, name)) {
    return turnProfiles.lost('web', name);
  }
  const plugin = abilities?.pluginOf(name) ?? grouped?.pluginOf(name) ?? null;
  const lost = plugin === null ? null : turnProfiles.lost({ use: pluginUse(plugin) }, name);
  return lost ?? (grouped?.writes(name) === true ? turnProfiles.lost({ notes: 'unasked' }, name) : null);
}

/**
 * The tools of one call (ADR-0049, ADR-0063, ADR-0071): one merge for the request and for `toolSpecs`, so what a
 * caller measures and records is what the model is given. Each name runs where it was offered from — and a name
 * that was not offered runs nowhere: a vault tool the scope or the group switch left out must not execute because
 * the model asked for it anyway.
 */
export function callTools(deps: ToolDeps, options: ChatOptions, call: CallContext): CallTools {
  const { signal, reader } = call;
  // ADR-0193: what he let the Assistant do in his tabs ends with his Stop.
  const chat = options?.webTabs?.chat;
  if (chat !== undefined && signal !== undefined) {
    const stopped = (): void => deps.webTabs?.chatOver(chat);
    signal.addEventListener('abort', stopped, { once: true });
    if (signal.aborted) {
      stopped();
    }
  }
  // ADR-0141 rule 3: the conversation read *Private* before (the caller says so) or a call of this request did.
  let readHere = false;
  const readPrivate: ReadPrivate = async (done) => {
    readHere = true;
    await options?.vaultToolsReadPrivate?.(done);
  };
  const bound = (): boolean => readHere || options?.vaultToolsBound?.() === true;
  // ADR-0152: the same for text from others, whichever tool brought it.
  const reads = new ForeignInCall(options, (chat) => deps.assistantToolbox?.tabsBrought(chat));
  const room = new LookRoom();
  const nextRound = (): void => room.nextRound();
  const vaultOptions = callVaultOptions(deps, options, call, { bound, foreign: reads.sources, room });
  const sized = vaultOptions.resultChars === undefined ? {} : { resultChars: vaultOptions.resultChars };
  const cleared = (answer: ClearedAnswer): void => forget(answer, vaultOptions.given, room);
  const tools = offered(deps, options, reader, { options: vaultOptions, bound, foreign: reads.sources });
  const maxRounds = settingsOf(deps).tools.maxRounds;
  if (tools.merged.length === 0) {
    return { merged: tools.merged, run: null, maxToolRounds: maxRounds, cleared, nextRound };
  }
  const run = async (name: string, argsJson: string, callSignal?: AbortSignal): Promise<ToolAnswer> => {
    if (call.closing?.() === true) {
      return 'Error: Drey is closing, so no tool runs any more.';
    }
    // M3 (ADR-0141): no tool runs for a request whose connection changed in Settings since it was judged.
    reader.check?.();
    const lost = lostRight(deps, tools, name);
    if (lost !== null) {
      return lost;
    }
    if (tools.pluginNames.has(name) && offers(tools.merged, name) && options?.onToolCall !== undefined) {
      return options.onToolCall(name, argsJson, callSignal);
    }
    if (offers(tools.externalSpecs, name) && deps.assistantToolbox !== undefined) {
      // SDK 1.182: the caller may refuse an external call before it runs (a conversation bound to Private readers).
      const refusal = options?.vetExternalCall?.(name, argsJson) ?? null;
      if (refusal !== null) {
        return refusal;
      }
      if (options?.away === true && asksFirst(settingsOf(deps).tools, name)) {
        return AWAY_ASKS;
      }
      const { source, ...answer } = await deps.assistantToolbox.runResult(name, argsJson, { signal: callSignal, chat: options?.away === true ? undefined : options?.webTabs, foreign: reads.sources(), look: vaultOptions.look, ...sized });
      await reads.add(source === undefined ? [] : [source]);
      if (vaultOptions.errand !== undefined && source !== undefined) {
        noteWeb(vaultOptions.errand, name, { argsJson, text: answer.text });
      }
      return answer.pictures === undefined ? answer.text : answer;
    }
    if (deps.guides !== undefined && offers(tools.guideSpecs, name)) {
      const text = await deps.guides.read({ argsJson, vaultIds: guideVaults(options, vaultOptions), signal: callSignal ?? signal });
      if (!text.startsWith('Error:')) {
        const guide = guideAsked(argsJson);
        tools.merged.push(...(tools.guided.get(guide) ?? []), ...(tools.abilities?.afterGuide(guide) ?? []));
        tools.guided.delete(guide);
      }
      return text;
    }
    if (tools.abilities?.has(name) === true) {
      return reporting({ name, argsJson, readPrivate, workedIn: undefined, reads }, tools.abilities.run(name, argsShown(argsJson), callSignal ?? signal ?? new AbortController().signal, signal));
    }
    if (offers(tools.vaultSpecs, name)) {
      return reporting({ name, argsJson, readPrivate, workedIn: options?.vaultToolsWorkedIn, reads }, runVaultToolResult(deps.vaultTools, name, argsJson, { ...vaultOptions, write: settingsOf(deps).tools.vault.write, ...(callSignal === undefined ? {} : { signal: callSignal }) }));
    }
    if (deps.repoTools !== undefined && offers(tools.repoSpecs, name)) {
      return reporting({ name, argsJson, readPrivate, workedIn: options?.vaultToolsWorkedIn, reads }, deps.repoTools.tools.runResult(name, argsJson, tools.repos, { signal: callSignal ?? signal, ...sized }));
    }
    if (tools.grouped !== null && offers(tools.grouped.specs, name)) {
      const refusal = tools.grouped.writes(name) ? await groupRefusal(deps, { name, argsJson, signal: callSignal ?? signal }, { bound: bound(), foreign: reads.sources() }) : null;
      if (refusal !== null) {
        return refusal;
      }
      const text = await tools.grouped.run(name, argsJson, callSignal ?? signal);
      const source = tools.grouped.foreign(name);
      await reads.add(source === null ? [] : [source]);
      return text;
    }
    return Promise.resolve(`Error: there is no tool "${name}" in this call.`);
  };
  return { merged: tools.merged, run, maxToolRounds: options?.maxToolRounds ?? maxRounds, cleared, nextRound };
}
