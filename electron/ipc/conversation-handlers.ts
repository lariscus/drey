import { ipcMain, type WebContents } from 'electron';
import { IPC_CHANNELS, type TurnRequest, type TurnResult, type TurnSinkEvent } from '../../shared/ipc-api';
import {
  BLOCK_DATA_MAX,
  parseBlockData,
  parseTurnAttachments,
  parseTurnNote,
  sortTurnAttachments,
  type AdmittedAttachments,
  type ContextBlock,
  type TurnAttachment,
  type TurnSelectionFile,
  type TurnSink,
  type ConversationPrivacy,
} from '../../shared/conversation';
import type { ConversationChats, ConversationTurns } from '../conversation';

export interface ConversationHandlerDeps {
  readonly conversationTurns: ConversationTurns;
  /** req-945: the base's chat notes, served to the window. */
  readonly conversationChats: ConversationChats;
}

/**
 * What makes `value` no turn, said for the window (review of 0a957d78a: a block or note that fails to parse names
 * itself); null when it is one.
 */
export function turnProblem(value: unknown): string | null {
  const turn = (value ?? {}) as Record<string, unknown>;
  const ref = (turn['conversation'] ?? null) as Record<string, unknown> | null;
  if (typeof turn['turnId'] !== 'string' || turn['turnId'] === '' || typeof turn['text'] !== 'string' || ref === null || (ref['id'] !== null && typeof ref['id'] !== 'string')) {
    return 'a turn names a responder, a turn id, its conversation and its text';
  }
  if (turn['blocks'] !== undefined) {
    const block = blockProblem(turn['blocks']);
    if (block !== null) {
      return block;
    }
  }
  return turn['note'] === undefined || parseTurnNote(turn['note']) !== null ? null : "the turn's note is no note: a relative vault path (with its vault) or an absolute path outside the vaults, and its text";
}

export const isTurn = (value: unknown): value is TurnRequest => turnProblem(value) === null;

const isStringList = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every((item) => typeof item === 'string');

/**
 * A window's turn as main takes it (req-944): only the fields of a desk turn, each checked — never `remote`, which
 * main alone sets (D-253) — and its attachments parsed (main admits and reads them before the turn runs). Null when
 * it is no turn.
 */
export function parseDeskTurn(value: unknown): TurnRequest | null {
  if (!isTurn(value)) {
    return null;
  }
  const raw = value as unknown as Record<string, unknown>;
  const model = raw['model'];
  const attachments: readonly TurnAttachment[] | undefined = raw['attachments'] === undefined ? undefined : parseTurnAttachments(raw['attachments']);
  // Review of 95f3e3f18: the note main admits before the responder reads it (one that does not parse is no turn).
  const note = raw['note'] === undefined ? null : parseTurnNote(raw['note']);
  return {
    turnId: value.turnId,
    conversation: { id: value.conversation.id },
    text: value.text,
    ...(typeof raw['context'] === 'string' ? { context: raw['context'] } : {}),
    ...(value.blocks !== undefined ? { blocks: value.blocks as readonly ContextBlock[] } : {}),
    ...(isStringList(raw['vaults']) ? { vaults: raw['vaults'] } : {}),
    ...(typeof raw['web'] === 'boolean' ? { web: raw['web'] } : {}),
    ...(typeof model === 'string' || model === null ? { model } : {}),
    ...(attachments !== undefined ? { attachments } : {}),
    ...(note !== null ? { note } : {}),
    // req-945: `extra` is dropped — main decides what a turn reads, for the Assistant too.
  };
}

/** req-883: what is wrong with a turn's context blocks (each a source, its text, its subject and its data), or null. */
function blockProblem(value: unknown): string | null {
  if (!Array.isArray(value)) {
    return "a turn's blocks are a list";
  }
  for (const [index, block] of value.entries()) {
    const entry = (block ?? null) as Record<string, unknown> | null;
    if (entry === null || typeof entry['source'] !== 'string' || typeof entry['text'] !== 'string') {
      return `block ${index} names no source and text`;
    }
    if (!isSubject(entry['subject'])) {
      return `block ${index} (${entry['source']}): its subject is a path or null, an optional text and an optional vault`;
    }
    if (entry['data'] !== undefined && parseBlockData(entry['data']) === null) {
      return `block ${index} (${entry['source']}): its data is no plain JSON object within the bounds (${BLOCK_DATA_MAX} characters, depth 8)`;
    }
  }
  return null;
}

/** A block's subject (SDK 1.169): a path or null, an optional text and (858's third later change) an optional vault. */
const isSubject = (value: unknown): boolean => {
  if (value === undefined) {
    return true;
  }
  const subject = (value ?? null) as Record<string, unknown> | null;
  return (
    subject !== null &&
    (subject['path'] === null || typeof subject['path'] === 'string') &&
    (subject['text'] === undefined || typeof subject['text'] === 'string') &&
    (subject['vaultId'] === undefined || (typeof subject['vaultId'] === 'string' && subject['vaultId'] !== ''))
  );
};

/** The sink of one turn: every event goes to the window that started it, while that window lives. */
function sinkTo(sender: WebContents, turnId: string): TurnSink {
  const send = (event: TurnSinkEvent): void => {
    if (!sender.isDestroyed()) {
      sender.send(IPC_CHANNELS.conversationSink, event);
    }
  };
  return {
    delta: (text) => send({ turnId, kind: 'delta', text }),
    reasoning: (text) => send({ turnId, kind: 'reasoning', text }),
    step: (step) => send({ turnId, kind: 'step', step }),
  };
}

/**
 * D-314: a turn's result as it can cross to the window. A `detail` the structured clone refuses would make the window's
 * invoke reject after the turn was written — an unsent message there, its words given back. It is dropped instead, and
 * a written turn says so beside its answer.
 */
export function deliverable(result: TurnResult): TurnResult {
  if (result.detail === undefined) {
    return result;
  }
  try {
    structuredClone(result.detail);
    return result;
  } catch {
    const { detail: _dropped, ...rest } = result;
    const lost = { step: 'detail' as const }; // the catalog words it (`conversation.after_write.detail`)
    return rest.conversationId === undefined ? rest : { ...rest, afterWrite: [...(rest.afterWrite ?? []), lost] };
  }
}

/** A conversation's turn on a responder in main, and its Stop (req-878, ADR-0133). */
/** req-945: an id and a turn index as a window sends them, checked; never cast. */
export const isId = (value: unknown): value is string => typeof value === 'string' && value !== '';
export const isTurnIndex = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;

/** req-945 (ADR-0133): the base's chat notes — list, read, truncate, and the owning responder's annotations. */
function registerChatHandlers(chats: ConversationChats): void {
  ipcMain.handle(IPC_CHANNELS.conversationChatsList, () => chats.list());
  ipcMain.handle(IPC_CHANNELS.conversationChatsRead, (_event, id: unknown) => {
    if (!isId(id)) {
      throw new Error('a chat note is read by its id');
    }
    return chats.read(id);
  });
  // D-313: a restart names the words of every turn it cuts, as shown; the store cuts only while the note still holds them.
  ipcMain.handle(IPC_CHANNELS.conversationChatsTruncate, (_event, id: unknown, turnIndex: unknown, shown: unknown) => {
    if (!isId(id) || !isTurnIndex(turnIndex) || !isStringList(shown) || shown.length === 0) {
      throw new Error('a chat note is truncated by its id, a turn index and the words of the turns it cuts');
    }
    return chats.truncate(id, turnIndex, shown);
  });
  ipcMain.handle(IPC_CHANNELS.conversationChatsAnnotations, (_event, responderId: unknown, id: unknown) =>
    isId(responderId) && isId(id) ? chats.annotations(responderId, id) : Promise.resolve(null),
  );
}

export function registerConversationHandlers({ conversationTurns, conversationChats }: ConversationHandlerDeps): void {
  registerChatHandlers(conversationChats);
  // D-312: `caller` is the plugin whose `startTurn` this is, as the window's plugin host stamps it; absent = the base.
  ipcMain.handle(IPC_CHANNELS.conversationTurn, (event, responderId: unknown, value: unknown, caller: unknown): Promise<TurnResult> => {
    const turn = parseDeskTurn(value);
    if (typeof responderId !== 'string' || turn === null || (caller !== undefined && !isId(caller))) {
      return Promise.resolve({ text: '', error: typeof responderId !== 'string' ? 'a turn names a responder' : turn === null ? (turnProblem(value) ?? 'no turn') : 'a turn names its caller by a plugin id' });
    }
    // Milestone 857's second later change: what the parse left out joins what main left out, so the composer says it.
    const parseRefused = sortTurnAttachments((value as { attachments?: unknown }).attachments).refused;
    return conversationTurns
      .runDesk(responderId, turn, sinkTo(event.sender, turn.turnId), caller)
      .then((result) => deliverable(parseRefused.length === 0 ? result : { ...result, refused: [...parseRefused, ...(result.refused ?? [])] }));
  });
  // req-944: a turn on a target runs in the window, so it asks here which of its attachments may ride, read by main.
  ipcMain.handle(IPC_CHANNELS.conversationAdmit, async (_event, value: unknown, rawSelections: unknown, targetId: unknown): Promise<AdmittedAttachments> => {
    // Only a target's turn asks here (it runs in the window); its model is its own. SDK 1.189 (ADR-0141): the reader its
    // plugin registered for it says whether that connection may read *Private*; none, or an unnamed target, may not.
    const parsed = sortTurnAttachments(value);
    const targetReadsPrivate = await conversationTurns.targetReadsPrivate(isId(targetId) ? targetId : null);
    const admitted = await conversationTurns.admit(parsed.kept, { target: true, targetReadsPrivate });
    // Milestone 937: a selection of a file rides a target only as that file would.
    let selectedPrivate = false;
    const selections = await conversationTurns.refusedSelections(selectionFilesOf(rawSelections), { targetReadsPrivate, onPrivate: () => (selectedPrivate = true) });
    const bound = admitted.private === true || selectedPrivate ? { private: true as const } : {};
    return { ...admitted, ...bound, refused: [...parsed.refused, ...admitted.refused], ...(selections.length === 0 ? {} : { selections }) };
  });
  // D-293: whether a chat has read *Private* content, as the plugin that owns its target answers.
  ipcMain.handle(IPC_CHANNELS.conversationPrivacy, (_event, targetId: unknown, chatId: unknown): Promise<ConversationPrivacy> =>
    isId(targetId) && isId(chatId) ? conversationTurns.privacy.of(targetId, chatId) : Promise.resolve('unknown'),
  );
  ipcMain.handle(IPC_CHANNELS.conversationCancel, (_event, turnId: unknown): boolean =>
    typeof turnId === 'string' && conversationTurns.cancel(turnId),
  );
}

/** The files a target's selections were made in, as the window named them; anything malformed is dropped. */
function selectionFilesOf(raw: unknown): TurnSelectionFile[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return (raw as unknown[]).flatMap((item) => {
    const one = item as { path?: unknown; vaultId?: unknown; unsaved?: unknown; named?: unknown } | null;
    if (one === null || typeof one !== 'object' || typeof one.path !== 'string' || one.path === '') {
      return [];
    }
    // M3 (review round 4): only a literal `true` marks a never-saved tab.
    return [{ path: one.path, ...(typeof one.vaultId === 'string' ? { vaultId: one.vaultId } : one.unsaved === true ? { unsaved: true as const } : {}), ...(one.named === true ? { named: true as const } : {}) }];
  });
}
