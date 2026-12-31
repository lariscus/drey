/**
 * The Assistant's ask from a turn (SDK 1.169, req-944; req-945): built from the base's fields alone — the words, the
 * conversation, the model, the turn's vaults, the Web chip, the attachments (through `turnAttachments`, the rule
 * of a remote turn, D-253), the selection block, the note (`TurnRequest.note`, as main admitted it: its vault, its path
 * and its text, which is also where the vault tools may write) — and from one block of the Assistant's own,
 * `assistant.ask`: what only the Assistant asks (a review's hand-over, a reply, the questions' answers, the doc key a
 * new chat binds to, what a proposed view may name), as the block's typed `data`. No `extra`: main decides what a turn reads, for the Assistant too
 * (review of req-944; review of 95f3e3f18).
 */
import {
  BASE_SELECTION_CONTEXT,
  type BlockData,
  type ContextBlock,
  turnAttachments,
  scopedTurn,
  type TurnRequest,
  type TurnNote,
} from '../../../shared/conversation';
import { MAX_IMAGES, parseAskPayload, type AskFile, type AskRequest } from './ask.js';

/** The block of what only the Assistant asks, its fields as the block's data — its parser takes only its own. */
export const ASSISTANT_ASK_CONTEXT = 'assistant.ask';

/** The fields of an ask that ride the `assistant.ask` block; everything else is the base's. */
const OWN_FIELDS = ['noteKey', 'profile', 'pickedModel', 'reply', 'review', 'author', 'answers', 'typed', 'views', 'window', 'foreign', 'effort', 'again', 'goOn', 'errand', 'skills', 'about', 'things'] as const;

/**
 * The blocks of a request, for the turn the renderer starts: the Assistant's own, and the selection its chip showed
 * (req-490) as the base's selection block (review of 95f3e3f18: it was lost on the way to main).
 */
export function askBlocks(request: AskRequest): ContextBlock[] {
  const own: Record<string, unknown> = { noteKey: request.noteKey };
  for (const key of OWN_FIELDS) {
    if (request[key] !== undefined) {
      own[key] = request[key];
    }
  }
  // A JSON round trip: the data is what main will see, never an object of the window's.
  const blocks: ContextBlock[] = [{ source: ASSISTANT_ASK_CONTEXT, text: '', data: JSON.parse(JSON.stringify(own)) as BlockData }];
  if (request.selection !== undefined) {
    // Third later change of 858: the file it was made in, whatever the note chip says — main judges it as that file.
    const file = request.selectionIn ?? (request.note === null ? null : { path: request.note.path, ...(request.note.vaultId === undefined ? {} : { vaultId: request.note.vaultId }) });
    blocks.push({ source: BASE_SELECTION_CONTEXT, text: '', subject: { path: file?.path ?? null, text: request.selection, ...(file?.vaultId === undefined ? {} : { vaultId: file.vaultId }) } });
  }
  return blocks;
}

/** The note of a request as the turn names it: its path and vault — the base binds the editor's text, main decides. */
export function askNote(request: AskRequest): TurnNote | undefined {
  const note = request.note;
  return note === null ? undefined : { path: note.path, ...(note.vaultId === undefined ? {} : { vaultId: note.vaultId }) };
}

/** What only the Assistant asks of a turn main started itself: main holds it, for a remote turn carries no blocks. */
export type AwayAsk = Partial<Pick<AskRequest, 'back' | 'about' | 'things' | 'answers' | 'typed' | 'images' | 'imageVaults' | 'profile' | 'pickedModel' | 'effort'>> & {
  /** The PDFs that came with the message, where they are kept now. */
  readonly files?: readonly { readonly path: string; readonly vaultId: string }[];
};

/**
 * The ask of a turn, through the one rule of a remote turn (D-253, `scopedTurn`). One from a page outside Drey is marked
 * so: the engine reaches no note, no code and no window of Drey for it (ADR-0215).
 */
export function askOfTurn(request: TurnRequest, { files: _files, ...own }: AwayAsk = {}): AskRequest {
  const turn = scopedTurn(request);
  return turn.remote === true ? { ...askFromTurn(turn), ...own, away: true } : { ...askFromTurn(turn), ...(own.back === undefined ? {} : { back: own.back }) };
}

/** A desk turn's ask: the base's fields, the note main admitted, and the Assistant's own block, parsed by the ask's parser. */
export function askFromTurn(turn: TurnRequest): AskRequest {
  const attachments = turnAttachments(turn);
  const imaged = attachments.flatMap((one) => (one.kind === 'image' ? [one] : [])).slice(0, MAX_IMAGES);
  const images = imaged.map((one) => one.path);
  // ADR-0141: the vault main judged each file in rides the ask, so the chat note records where it was read.
  const imageVaults = Object.fromEntries(imaged.flatMap((one) => (one.vaultId === undefined ? [] : [[one.path, one.vaultId] as const])));
  const extraFiles = attachments.flatMap((one): AskFile[] => {
    if (one.kind === 'file' && one.text !== undefined) {
      return [{ path: one.path, body: one.text, ...(one.vaultId === undefined ? {} : { vaultId: one.vaultId }), ...editedOf(one) }];
    }
    if (one.kind === 'scratch' && one.text !== undefined) {
      return [{ path: one.snapshot ?? one.path, body: one.text }];
    }
    return [];
  });
  const vaults = turn.vaults ?? [];
  const own = ownOf(turn.blocks);
  const subject = blockOf(turn.blocks, BASE_SELECTION_CONTEXT)?.subject;
  const selection = subject?.text;
  const { request } = parseAskPayload({
    ...own,
    question: turn.text,
    note: noteOf(turn.note),
    extraFiles,
    images,
    chatPath: turn.conversation.id,
    vaultIds: [...vaults],
    web: turn.web === true,
    ...(typeof selection === 'string' ? { selection } : {}),
  });
  const stamped = Object.keys(imageVaults).length === 0 ? request : { ...request, imageVaults };
  // H-a: the file main judged the selection as, so the chat note records where the quote came from.
  const path = subject?.path;
  return stamped.selection === undefined || typeof path !== 'string' || path === ''
    ? stamped
    : { ...stamped, selectionIn: { path, ...(typeof subject?.vaultId === 'string' ? { vaultId: subject.vaultId } : {}) } };
}

function blockOf(blocks: readonly ContextBlock[] | undefined, source: string): ContextBlock | undefined {
  return blocks?.find((block) => block.source === source);
}

/** The note main admitted as the ask's note: its path, its text and its vault; none without a text. */
function noteOf(note: TurnNote | undefined): AskFile | null {
  if (note === undefined || note.text === undefined) {
    return null;
  }
  return { path: note.path, body: note.text, ...(note.vaultId !== undefined ? { vaultId: note.vaultId } : {}), ...editedOf(note) };
}

const editedOf = (from: { readonly edited?: true }): { edited?: true } => (from.edited === true ? { edited: true } : {});

/** The Assistant's own fields and only those (the ask's parser checks each); an own block without data is an error. */
function ownOf(blocks: readonly ContextBlock[] | undefined): Record<string, unknown> {
  const block = blockOf(blocks, ASSISTANT_ASK_CONTEXT);
  if (block === undefined) {
    return {};
  }
  const data = block.data;
  if (data === undefined || data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error("malformed ask payload: the Assistant's own block carries no data");
  }
  const fields: Record<string, unknown> = {};
  for (const key of OWN_FIELDS) {
    if (data[key] !== undefined) {
      fields[key] = data[key];
    }
  }
  return fields;
}
