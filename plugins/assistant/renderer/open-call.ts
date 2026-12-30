/** The window's half of `open` (ADR-0224): finds what Drey itself can show by the name he used, and shows it. */
import { externalDocumentExtension } from '../../../shared/external-document';
import { headingLine } from '../../../shared/heading-line';
import type { DreyPluginApi, VaultFileEntry } from '../../../shared/plugin-api/renderer';
import type { PlaceKind } from '../../../shared/plugin-api/places';
import type { ChatSummary } from '../shared/chat-note.js';
import type { OpenCall, OpenVerdict } from '../shared/open.js';

export interface OpenDeps {
  readonly api: {
    readonly backend: Pick<DreyPluginApi['backend'], 'invoke'>;
    readonly vault: Pick<DreyPluginApi['vault'], 'listVaults' | 'listFiles' | 'readFile'>;
    readonly documents: Pick<DreyPluginApi['documents'], 'get' | 'open'>;
    readonly ui: Pick<DreyPluginApi['ui'], 'places'>;
    readonly i18n: Pick<DreyPluginApi['i18n'], 't'>;
  };
  readonly chats: {
    /** Newest first; null: they could not be read. */
    list(): readonly Pick<ChatSummary, 'path' | 'title'>[] | null;
    /** Shows it once the answer that is being written has ended, unless he went to another chat meanwhile. */
    openAfterAnswer(path: string): void;
  };
}

interface FoundFile {
  readonly vaultId: string;
  readonly path: string;
}

const refused = (why: string): OpenVerdict => ({ ok: false, why });
const plain = (text: string): string => text.trim().toLowerCase();
const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

/** Answers one `chat:open` call, also one that fails: the turn waits. A payload without an id is dropped. */
export async function answerOpenCall(deps: OpenDeps, data: unknown): Promise<void> {
  const call = (data ?? {}) as OpenCall;
  if (typeof call.id !== 'string') {
    return;
  }
  const verdict = await opened(deps, call).catch((error: unknown) => refused(error instanceof Error ? error.message : String(error)));
  await deps.api.backend.invoke('chat:openResult', { id: call.id, verdict });
}

function opened(deps: OpenDeps, { kind, name, heading }: OpenCall): Promise<OpenVerdict> {
  if (kind === 'file') {
    return openFile(deps.api, name, heading);
  }
  return Promise.resolve(kind === 'chat' ? openChat(deps, name) : openPlace(deps.api, kind, name));
}

async function openFile(api: OpenDeps['api'], name: string, heading: string | undefined): Promise<OpenVerdict> {
  const found = fileNamed(await filesOf(api), name);
  if (typeof found === 'string') {
    return refused(found);
  }
  const { vaultId, path } = found;
  if (externalDocumentExtension(path) !== null) {
    return refused('This file opens in another program, and only the owner starts one: from the Files panel.');
  }
  const line = heading === undefined || !/\.md$/i.test(path) ? null : headingLine(await textOf(api, found), heading);
  await api.documents.open(path, line ?? undefined, { vaultId });
  return { ok: true, title: nameOf(path), ...(heading !== undefined && line === null ? { noHeading: true as const } : {}) };
}

/** Of the open tab first: a heading he has not saved counts. */
async function textOf(api: OpenDeps['api'], { vaultId, path }: FoundFile): Promise<string> {
  const open = api.documents.get(path, { vaultId });
  return open?.kind === 'text' ? open.buffer : (await api.vault.readFile(path, { vaultId })).content;
}

/** The files of every folder of the workspace, those of the one in front first. */
async function filesOf(api: OpenDeps['api']): Promise<readonly FoundFile[]> {
  const vaults = [...(await api.vault.listVaults())].sort((a, b) => Number(b.active === true) - Number(a.active === true));
  const trees = await Promise.all(vaults.map(async ({ id }) => pathsIn(await api.vault.listFiles({ vaultId: id }).catch(() => [])).map((path) => ({ vaultId: id, path }))));
  return trees.flat();
}

const pathsIn = (entries: readonly VaultFileEntry[]): string[] => entries.flatMap(({ type, relativePath, children }) => (type === 'directory' ? pathsIn(children ?? []) : [relativePath]));

/**
 * The file a name means: its path, else the one file that is called so or whose path ends so; `.md` may be missing. A text
 * says why there is none, and never which files there are: their names may be private.
 */
export function fileNamed(files: readonly FoundFile[], name: string): FoundFile | string {
  const wanted = plain(name).replaceAll('\\', '/').replace(/^\.?\/+/, '');
  const isMeant = (path: string): boolean => path === wanted || path === `${wanted}.md`;
  const exact = files.find(({ path }) => isMeant(plain(path)));
  if (exact !== undefined) {
    return exact;
  }
  const ending = files.filter(({ path }) => plain(path).endsWith(`/${wanted}`) || plain(path).endsWith(`/${wanted}.md`));
  if (ending.length === 1) {
    return ending[0]!;
  }
  return ending.length === 0 ? `there is no file "${name}" in this workspace.` : `${ending.length} files are called "${name}"; give the path.`;
}

function openChat({ api, chats }: OpenDeps, words: string): OpenVerdict {
  const all = chats.list();
  if (all === null) {
    return refused('the chats could not be read.');
  }
  const wanted = plain(words).split(/\s+/);
  const chat = all.find(({ title }) => wanted.every((word) => plain(title).includes(word)));
  if (chat === undefined) {
    return refused(`no chat has "${words}" in its title.`);
  }
  chats.openAfterAnswer(chat.path);
  // By his words: the title may be of a chat that read something private, and this answer goes to the model.
  return { ok: true, title: api.i18n.t('assistant.open.chat', { words }) };
}

function openPlace({ ui, i18n }: OpenDeps['api'], kind: PlaceKind, name: string): OpenVerdict {
  const places = ui.places.list().filter((place) => place.kind === kind);
  const wanted = plain(name);
  const exact = places.filter(({ id, title }) => plain(title) === wanted || plain(id) === wanted);
  const near = exact.length > 0 ? exact : places.filter(({ title }) => plain(title).includes(wanted));
  const place = near.length === 1 || exact.length > 0 ? near[0] : undefined;
  if (place === undefined || !ui.places.open(place)) {
    const titles = places.filter(({ on }) => on === undefined).map(({ title }) => title);
    return refused(`there is no ${kind === 'settings' ? 'page of the settings' : kind} "${name}". There are: ${titles.join(', ')}.`);
  }
  return { ok: true, title: kind === 'settings' ? i18n.t('assistant.open.settings', { title: place.title }) : place.title };
}
