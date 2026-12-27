/**
 * Attachments of a turn (SDK 1.169, req-944, ADR-0133): what the owner attached to one message — a vault file,
 * an unsaved tab's snapshot, a vault image, or the bytes of an image a client sent itself. They ride
 * `TurnRequest.attachments`; a responder reads them through {@link turnAttachments}. Who may read what is decided
 * elsewhere, once each: main admits a file (its path, the deny list, the excluded folders) and reads its text itself
 * (`electron/conversation/attachment-gate.ts`); a remote turn keeps only the images a client sent (`remote-turn.ts`).
 */
import type { TurnRequest } from './responder';

/** A vault file attached as reference (vault-relative); `text`: what main read for the turn — a renderer's is dropped. */
export interface FileAttachment {
  readonly kind: 'file';
  readonly path: string;
  readonly text?: string;
  /**
   * SDK 1.189 (ADR-0141): the vault main judged and read it in — main stamps it on what it admits, over whatever a
   * window wrote; a stored turn's attachment keeps it, so a replay judges the same file again (absent: an older record,
   * the active vault).
   */
  readonly vaultId?: string;
  /** SDK 1.230: `text` is an open tab's with changes not saved yet, so the file on disk is older. Set by the base. */
  readonly edited?: true;
}

/** An unsaved tab (`path`, its document) attached through its snapshot under `.drafts/`, written at the send. */
export interface ScratchAttachment {
  readonly kind: 'scratch';
  readonly path: string;
  /** The snapshot's vault-relative path; absent until the send wrote it. */
  readonly snapshot?: string;
  readonly text?: string;
  /**
   * SDK 1.170 (milestone 857's third later change): the tab is of no vault file (an unsaved tab), whatever its label
   * says — main judges it as a new file at its name would be, never as a vault file of the same name. Set by the base
   * from the editor's document (`withLiveText`), never by a plugin.
   */
  readonly unsaved?: true;
  /** SDK 1.230: the tab holds changes not saved yet. Set by the base from the editor's document. */
  readonly edited?: true;
}

/** A vault image (vault-relative). */
export interface ImageAttachment {
  readonly kind: 'image';
  readonly path: string;
  /**
   * SDK 1.189 (ADR-0141): the vault main judged and read it in — main stamps it on what it admits, over whatever a
   * window wrote; a stored turn's attachment keeps it, so a replay judges the same file again (absent: an older record,
   * the active vault).
   */
  readonly vaultId?: string;
}

/**
 * The bytes of an image a client sent itself (the phone): no vault content. Only a main-side relay sets one, and no
 * responder in this repository shows it to a model yet: the Assistant's ask takes vault images only and leaves it out,
 * a target's `send` takes text and names it. It is in the contract now so that a relay's turn parses, is checked and
 * is reduced by the one rule; showing it needs an image path that takes bytes (the Assistant's ask, a target's send).
 */
export interface ImageDataAttachment {
  readonly kind: 'image-data';
  /** One of {@link IMAGE_DATA_TYPES}. */
  readonly mime: string;
  /** Base64, without a `data:` prefix; at most {@link IMAGE_DATA_MAX_BYTES} decoded. */
  readonly data: string;
}

/** The image types a client may send as bytes (never SVG: it is a document that can carry script and links). */
export const IMAGE_DATA_TYPES: readonly string[] = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

/** The most bytes an image a client sent may hold, decoded. */
export const IMAGE_DATA_MAX_BYTES = 5 * 1024 * 1024;

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** Whether `data` is base64 of at most {@link IMAGE_DATA_MAX_BYTES} bytes. */
export function isImageData(data: string): boolean {
  if (data.length === 0 || data.length % 4 !== 0 || !BASE64.test(data)) {
    return false;
  }
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  return (data.length / 4) * 3 - padding <= IMAGE_DATA_MAX_BYTES;
}

/**
 * The most characters of one attached file or tab a turn carries, and the line that ends a cut one — the model is told
 * (the Assistant's 100,000 before req-944; one constant since its later change).
 */
export const ATTACHMENT_TEXT_LIMIT = 100_000;
export const ATTACHMENT_TRUNCATED = '\n\n[file truncated]';

/** An attachment's text as a turn carries it: whole, or cut at the limit with the marker. */
export function truncateAttachmentText(text: string): string {
  return text.length <= ATTACHMENT_TEXT_LIMIT ? text : `${text.slice(0, ATTACHMENT_TEXT_LIMIT)}${ATTACHMENT_TRUNCATED}`;
}

/**
 * Why main left an attachment out (milestone 857's later change): gone (`missing`), out of the vault (`outside`), a
 * key or credential (`secret`), a binary file (`binary`), in a folder closed for the model that reads it (`closed`),
 * no vault open (`no-vault`), or a kind this responder takes no part of (`unsupported`). Milestone 857's second later
 * change: a folder named as a file (`folder`), a file that could not be read (`unreadable`), an entry that does not
 * parse (`malformed`), an image over the turn's budget (`over-budget`), and a check that did not answer (`unchecked`).
 * D-337: a file with a second name on disk, a hard link, whose other names the deny list cannot judge
 * (`linked`). ADR-0186: a picture for a model that sees none (`blind`).
 */
export type AttachmentRefusal =
  | 'missing'
  | 'outside'
  | 'secret'
  | 'binary'
  | 'closed'
  | 'no-vault'
  | 'unsupported'
  | 'blind'
  | 'folder'
  | 'unreadable'
  | 'malformed'
  | 'over-budget'
  | 'unchecked'
  | 'linked';

/** One attachment main left out, named so the composer can say so. */
export interface RefusedAttachment {
  readonly path: string;
  readonly reason: AttachmentRefusal;
}

/** What main admitted of a turn's attachments, each as main read it, and what it left out. */
export interface AdmittedAttachments {
  readonly admitted: readonly TurnAttachment[];
  readonly refused: readonly RefusedAttachment[];
  /** Milestone 937: the selections main refused (`TurnSelectionFile`); absent = none refused. */
  readonly selections?: readonly RefusedAttachment[];
  /** SDK 1.189 (ADR-0141): an admitted file came from a *Private* folder — the turn's conversation is bound. */
  readonly private?: true;
}

/**
 * Milestone 937: the file a selection of a target's turn was made in — main judges it as that
 * file before the target's own model reads the passage (`AttachmentGate.admitSelection`, hosted rights).
 */
export interface TurnSelectionFile {
  readonly path: string;
  readonly vaultId?: string;
  /** M3 (review round 4): the window's mark of a tab that was never saved; without a vault and without it, refused. */
  readonly unsaved?: true;
  /** Only the file's name rides (the open document): one that no file holds yet, or that is no text, is judged by its place. */
  readonly named?: true;
}

/** The catalog key of each reason: one sentence that names the file and, where there is something to do, what. */
export const REFUSAL_KEYS = {
  missing: 'conversation.attachment.refused.missing',
  outside: 'conversation.attachment.refused.outside',
  secret: 'conversation.attachment.refused.secret',
  binary: 'conversation.attachment.refused.binary',
  closed: 'conversation.attachment.refused.closed',
  'no-vault': 'conversation.attachment.refused.no_vault',
  unsupported: 'conversation.attachment.refused.unsupported',
  blind: 'conversation.attachment.refused.blind',
  folder: 'conversation.attachment.refused.folder',
  unreadable: 'conversation.attachment.refused.unreadable',
  malformed: 'conversation.attachment.refused.malformed',
  'over-budget': 'conversation.attachment.refused.over_budget',
  unchecked: 'conversation.attachment.refused.unchecked',
  linked: 'conversation.attachment.refused.linked',
} as const satisfies Record<AttachmentRefusal, string>;

/** The words of the attachments main left out, one sentence each from the catalog. */
export function refusedNotice(refused: readonly RefusedAttachment[], t: (key: (typeof REFUSAL_KEYS)[AttachmentRefusal], params: { path: string }) => string): string {
  return refused.map((one) => t(REFUSAL_KEYS[one.reason], { path: one.path })).join(' ');
}

/** The longest path an attachment may name. */
export const ATTACHMENT_PATH_MAX = 1024;
/** The most images a client may send with one turn, and their bytes together. */
export const IMAGE_DATA_MAX_COUNT = 8;
export const IMAGE_DATA_TOTAL_BYTES = 20 * 1024 * 1024;

/**
 * A vault-relative path as an attachment may name it — forward slashes, no leading slash, no drive, no `..` — or null.
 * Review of req-944: no Windows name form either — no `:` (a drive or an alternate data stream: `id_rsa::$DATA` opens
 * `id_rsa`), and no segment ending in a dot or a space (`.env.` and `Private /` name `.env` and `Private`), so the deny
 * list and the closed folders judge the name Windows opens. What lies in an excluded folder or on the deny list is
 * main's to decide; this only refuses what can never be one.
 */
export function attachmentPath(raw: string): string | null {
  const path = raw.trim().replace(/\\/g, '/');
  const bad = (part: string): boolean => part === '' || part === '..' || part.endsWith('.') || part.endsWith(' ');
  // eslint-disable-next-line no-control-regex
  if (path === '' || path.length > ATTACHMENT_PATH_MAX || path.startsWith('/') || /[:\u0000-\u001f]/.test(path) || path.split('/').some(bad)) {
    return null;
  }
  return path;
}

export type TurnAttachment = FileAttachment | ScratchAttachment | ImageAttachment | ImageDataAttachment;

const optionalText = (value: unknown): boolean => value === undefined || typeof value === 'string';
const editedOf = (item: Record<string, unknown>): { readonly edited?: true } => (item['edited'] === true ? { edited: true } : {});
const filled = (value: unknown): value is string => typeof value === 'string' && value !== '';

/** One attachment read from untrusted data (a plugin's mention source, a turn's JSON): null where it is none. */
export function parseTurnAttachment(value: unknown): TurnAttachment | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const item = value as Record<string, unknown>;
  const path = filled(item['path']) ? attachmentPath(item['path']) : null;
  if ((item['kind'] === 'file' || item['kind'] === 'image') && path !== null) {
    const vault = filled(item['vaultId']) ? { vaultId: item['vaultId'] } : {};
    if (item['kind'] === 'image') {
      return { kind: 'image', path, ...vault };
    }
    return optionalText(item['text']) ? { kind: 'file', path, ...(typeof item['text'] === 'string' ? { text: item['text'] } : {}), ...vault, ...editedOf(item) } : null;
  }
  const snapshot = filled(item['snapshot']) ? attachmentPath(item['snapshot']) : null;
  if (item['kind'] === 'scratch' && path !== null && optionalText(item['text']) && (item['snapshot'] === undefined || snapshot !== null)) {
    return {
      kind: 'scratch',
      path,
      ...(snapshot !== null ? { snapshot } : {}),
      ...(typeof item['text'] === 'string' ? { text: item['text'] } : {}),
      ...(item['unsaved'] === true ? { unsaved: true as const } : {}),
      ...editedOf(item),
    };
  }
  if (item['kind'] === 'image-data' && filled(item['mime']) && IMAGE_DATA_TYPES.includes(item['mime']) && filled(item['data']) && isImageData(item['data'])) {
    return { kind: 'image-data', mime: item['mime'], data: item['data'] };
  }
  return null;
}

/** The valid attachments of a list; anything else is dropped (and logged once per call). */
export function parseTurnAttachments(value: unknown): readonly TurnAttachment[] {
  return sortTurnAttachments(value).kept;
}

/**
 * Milestone 857's second later change: a turn's attachments as parsed, and those left out at the parse — malformed, or
 * images a client sent over the turn's budget — named so the composer can say so (no console line alone).
 */
export function sortTurnAttachments(value: unknown): { readonly kept: readonly TurnAttachment[]; readonly refused: readonly RefusedAttachment[] } {
  if (!Array.isArray(value)) {
    return { kept: [], refused: [] };
  }
  const refused: RefusedAttachment[] = [];
  const parsed = value.flatMap((item: unknown): TurnAttachment[] => {
    const one = parseTurnAttachment(item);
    if (one === null) {
      refused.push({ path: nameOf(item), reason: 'malformed' });
    }
    return one === null ? [] : [one];
  });
  return { kept: withinImageBudget(parsed, refused), refused };
}

/** What a malformed entry called itself, for the notice: its path or its type, else a plain word. */
function nameOf(item: unknown): string {
  const entry = (item ?? {}) as Record<string, unknown>;
  const name = typeof entry['path'] === 'string' ? entry['path'] : entry['mime'];
  return typeof name === 'string' ? name.slice(0, 80) : 'attachment';
}

/** Review of req-944: at most `IMAGE_DATA_MAX_COUNT` images a client sent, of `IMAGE_DATA_TOTAL_BYTES` together; the rest is left out. */
function withinImageBudget(list: readonly TurnAttachment[], refused: RefusedAttachment[]): readonly TurnAttachment[] {
  let count = 0;
  let bytes = 0;
  return list.filter((item) => {
    if (item.kind !== 'image-data') {
      return true;
    }
    const size = (item.data.length / 4) * 3;
    if (count >= IMAGE_DATA_MAX_COUNT || bytes + size > IMAGE_DATA_TOTAL_BYTES) {
      refused.push({ path: item.mime, reason: 'over-budget' });
      return false;
    }
    count += 1;
    bytes += size;
    return true;
  });
}

/** Whether an attachment is vault content — a remote turn reads none (D-253, `remote-turn.ts`). */
export function isVaultContent(attachment: TurnAttachment): boolean {
  return attachment.kind !== 'image-data';
}

/** The valid attachments of a turn, as the turn's scope left them (`scopedTurn`, `remote-turn.ts`). */
export function turnAttachments(turn: Pick<TurnRequest, 'attachments'>): readonly TurnAttachment[] {
  return parseTurnAttachments(turn.attachments);
}

/** The key that tells two attachments apart in a composer (one chip per file). */
export function attachmentKey(attachment: TurnAttachment): string {
  return attachment.kind === 'image-data' ? `image-data:${attachment.data.length}:${attachment.data.slice(0, 32)}` : `${attachment.kind}:${attachment.path}`;
}
