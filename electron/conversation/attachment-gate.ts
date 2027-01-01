/**
 * What of a turn's attachments may reach a model (SDK 1.169, req-944; req-817 decision 8: "never one of an excluded
 * folder — main decides"). A window names what the owner attached; main admits it here before any responder or target
 * sees it, and reads a file's text itself — the text a window sent is dropped. A file that is not admitted is neither
 * read nor named.
 *
 * - A file or a vault image: a vault-relative path (`attachmentPath`) not in a folder of the active vault the workspace
 *   closes; a file off the whole read deny list, readable, riding with at most `ATTACHMENT_TEXT_LIMIT` characters of
 *   it, a PDF, a Word or an Excel file with one line that says what it is; an image (named, never read) off its keys and credentials.
 * - A tab's text (`scratch`), as the base's renderer read it from the editor, bound to the tab's path (milestone 857's
 *   second later change, `withLiveText`; nothing is written to disk for it). A tab that names a vault file — the file
 *   open with unsaved edits — is judged as that file is, and rides as that file with the text he sees. A tab that names
 *   no file yet is judged as a new file at its name would be: the folder rule of where it would lie (the vault default
 *   for a bare tab label) and the deny list by name. Its snapshot, the name the model may read again, is kept only
 *   under `.drafts/`. A tab without text (closed) rides its snapshot, read as a file; without either it is left out.
 * - An image a client sent: parsed already (`parseTurnAttachment`: the types, base64, the caps).
 *
 * Review of req-944: a path is judged where it really lies — every link followed (`realPath`, as main's read tools do,
 * `resolvedRefusal`): a link out of the vault, or to a file of a closed folder or on the deny list, is refused like the
 * file itself. The rights are those of the reader (ADR-0141): Settings' connection with the turn's model for a responder
 * in main; a target's own connection may read none of *Private*. What was admitted
 * from a *Private* folder, where it really lies, binds the turn (`private`, `onPrivate`); a conversation's own record
 * is closed to a reader without the flag while a rule is *Private* (`attachment-judge.ts`). A file with a second name
 * on disk rides by no door, its open text included; a file outside the vaults is judged by the lists of every workspace
 * that holds it (`electron/access/outside-path.ts`).
 */
import {
  attachmentPath,
  truncateAttachmentText,
  type AdmittedAttachments,
  type AttachmentRefusal,
  type RefusedAttachment,
  type TurnAttachment,
  isAbsoluteNotePath,
  type TurnNote,
} from '../../shared/conversation';
import { isDescribedPath } from '../../shared/described-file';
import { deniedPath, resolvedRefusal, resolvedTextRefusal } from '../../shared/read-deny';
import { isDraftPath } from '../../shared/structural-folders';
import { fromPrivate, nearestRealPlace } from '../../shared/vault-tools';
import type { AdmitOptions, AttachmentGatePorts } from './attachment-gate-ports';
import { closedFor, failure, fromPrivatePlace, imageRefusal, judgeIn, marked, recordClosed, type Judge, type Place } from '../../shared/node/attachment-judge';

type Verdict = TurnAttachment | RefusedAttachment;

/** What main made of a turn's note: the note as a responder may read it, or why it was left out. */
export type NoteVerdict = { readonly note: TurnNote } | { readonly refused: RefusedAttachment };

const refused = (path: string, reason: AttachmentRefusal): RefusedAttachment => ({ path, reason });

/** How a text that rides is bounded: an attachment's with the marker; a note's never (the edit target, ask.ts). */
type Bound = (text: string) => string;
const whole: Bound = (text) => text;
/** The base's word that a tab's text is not saved yet, carried on with the text. */
const editedOf = (from: { readonly edited?: true }): { readonly edited?: true } => (from.edited === true ? { edited: true } : {});
const isRefusal = (value: Place | RefusedAttachment): value is RefusedAttachment => 'reason' in value;

export type { AdmitOptions, AttachmentGatePorts } from './attachment-gate-ports';

export class AttachmentGate {
  constructor(private readonly ports: AttachmentGatePorts) {}

  /** The attachments that may ride, in their order, each as main read it; and those left out, each with its reason. */
  async admit(attachments: readonly TurnAttachment[], options: AdmitOptions = {}): Promise<AdmittedAttachments> {
    const judge = this.judgeOf(this.ports.activeVaultId(), options);
    const verdicts: Verdict[] = await Promise.all(attachments.map((attachment) => this.one(attachment, judge)));
    // SDK 1.189: an admitted file or image names the vault main judged it in, over what a window wrote.
    const stamp = (verdict: TurnAttachment): TurnAttachment => (judge !== null && (verdict.kind === 'file' || verdict.kind === 'image') ? { ...verdict, vaultId: judge.vaultId } : verdict);
    return {
      admitted: verdicts.filter((verdict): verdict is TurnAttachment => !('reason' in verdict)).map(stamp),
      refused: verdicts.filter((verdict): verdict is RefusedAttachment => 'reason' in verdict),
      ...(judge?.seen.private === true ? { private: true as const } : {}),
    };
  }

  /**
   * Review of 95f3e3f18: the turn's note, decided as an attachment is — in the vault it names (one of the registry; an
   * unsaved tab: the active one), the path, the deny list, the closed folders of the model that reads it — then read by
   * main, or with the editor's text the base bound to it. Never cut (review of 0a957d78a): the note is the edit target,
   * and a proposal or a write made against a cut text would drop its tail. A file outside the vaults rides only the
   * editor's text ({@link outside}). Main cannot verify that the editor's text belongs to the path;
   * what it decides is whether that path may be read and written.
   */
  async admitNote(note: TurnNote, options: AdmitOptions = {}): Promise<NoteVerdict> {
    if (note.external === true) {
      const out = await this.outside(note.path, options);
      return out !== null || note.text === undefined ? { refused: out ?? refused(note.path, 'missing') } : { note: { path: note.path, external: true, text: note.text } };
    }
    const judge = this.judgeOf(note.vaultId ?? this.ports.activeVaultId(), options);
    const verdict = await this.noteVerdict(note, judge);
    return 'note' in verdict ? told(judge, options, verdict) : verdict;
  }

  private async noteVerdict(note: TurnNote, judge: Judge | null): Promise<NoteVerdict> {
    if (note.vaultId !== undefined && !this.ports.knowsVault(note.vaultId)) {
      return { refused: refused(note.path, 'outside') };
    }
    if (note.vaultId === undefined) {
      const tab = await this.scratch({ kind: 'scratch', path: note.path, unsaved: true, ...(note.text === undefined ? {} : { text: note.text }) }, judge, whole);
      if ('reason' in tab) {
        return { refused: tab };
      }
      const text = 'text' in tab ? tab.text : undefined;
      return { note: { path: 'path' in tab ? tab.path : note.path, ...(text === undefined ? {} : { text }) } };
    }
    const vaultId = note.vaultId;
    const place = await this.open(note.path, 'file', judge);
    if (isRefusal(place)) {
      return place.reason === 'missing' && note.text !== undefined && judge !== null ? this.goneNote(note.path, vaultId, note.text, judge) : { refused: place };
    }
    if (note.text !== undefined) {
      return marked(judge!, place.private, { note: { path: place.path, vaultId, text: note.text, ...editedOf(note) } });
    }
    const read = await this.read(place, judge, (text) => ({ kind: 'file', path: place.path, text }), whole);
    return 'reason' in read ? { refused: read } : { note: { path: place.path, vaultId, ...('text' in read && read.text !== undefined ? { text: read.text } : {}) } };
  }

  /**
   * Review of 0a957d78a: a selection is text of a file — the path it names is judged in its vault (the active one when
   * it names none) as that file would be (one gone on disk, as an unsaved tab at its name); an absolute path, as
   * a file outside the vaults. A selection of no path is not judged here. M1: a target's selection (`options.target`) that
   * names its vault and a file missing there is refused — its text rides to a model main cannot judge. M3 (review
   * round 4, replacing round 3's L-b): a target's selection that names no vault rides only with the window's mark of a
   * never-saved tab — then no folder holds it, and it is judged as an unsaved tab at its name; without the mark it is
   * refused (the file of a vault whose id was lost is no unsaved tab). `options.named`: only the name rides (the open
   * document), so a picture may, and a note that no file holds yet.
   */
  async admitSelection(path: string, vaultId?: string, options: AdmitOptions = {}): Promise<RefusedAttachment | null> {
    if (isAbsoluteNotePath(path)) {
      return this.outside(path, options);
    }
    if ((vaultId !== undefined && !this.ports.knowsVault(vaultId)) || (options.target === true && vaultId === undefined && options.unsaved !== true)) {
      return refused(path, 'outside');
    }
    const judge = this.judgeOf(vaultId ?? this.ports.activeVaultId(), options);
    const place = await this.open(path, options.named === true ? 'image' : 'file', judge); // a name is judged as an image's: never read
    if (!isRefusal(place)) {
      return told(judge, options, marked(judge!, place.private, null));
    }
    if (place.reason !== 'missing' || judge === null || (options.target === true && vaultId !== undefined && options.named !== true)) {
      return place;
    }
    const at = attachmentPath(path) ?? path; // the folders of a backslash path are judged too
    const tab = await this.unsavedTab({ kind: 'scratch', path: at, unsaved: true, text: '' }, at, judge, whole);
    return 'reason' in tab ? tab : told(judge, options, null);
  }

  /** A vault note open in a tab but gone on disk: judged as an unsaved tab at its path is, riding the editor's text. */
  private async goneNote(raw: string, vaultId: string, text: string, judge: Judge): Promise<NoteVerdict> {
    const path = attachmentPath(raw) ?? raw;
    const tab = await this.unsavedTab({ kind: 'scratch', path, unsaved: true, text }, path, judge, whole);
    return 'reason' in tab ? { refused: tab } : { note: { path, vaultId, text, edited: true } }; // no file holds it
  }

  /** Why a file outside the vaults is left out; null when it may ride. One a workspace marks *Private* binds the turn. */
  private async outside(path: string, options: AdmitOptions): Promise<RefusedAttachment | null> {
    if (this.ports.readOnlyExternal?.(path) === true) {
      return refused(path, 'outside');
    }
    const { refusal, private: isPrivate } = await this.ports.outside(path, this.reads(options));
    if (refusal === null && isPrivate) {
      options.onPrivate?.();
    }
    return refusal === null ? null : refused(path, refusal);
  }

  /** Whether the reader of this admission may read *Private*. */
  private reads(options: AdmitOptions): boolean {
    return options.target === true ? false : this.ports.readsPrivate(options.model);
  }

  private judgeOf(vaultId: string | null, options: AdmitOptions): Judge | null {
    const { ports } = this;
    if (vaultId === null) {
      return null;
    }
    const fileLine = ports.fileLine === undefined || options.target === true ? null : (path: string) => ports.fileLine!(vaultId, path, options.signal);
    return judgeIn(vaultId, ports.access(this.reads(options)), ports.chatsDirOf?.(vaultId), fileLine);
  }

  private async one(attachment: TurnAttachment, judge: Judge | null): Promise<Verdict> {
    switch (attachment.kind) {
      case 'image-data':
        return attachment;
      case 'image': {
        const place = await this.open(attachment.path, 'image', judge);
        return isRefusal(place) ? place : marked(judge!, place.private, { kind: 'image', path: place.path });
      }
      case 'file': {
        const place = await this.open(attachment.path, 'file', judge);
        return isRefusal(place) ? place : this.read(place, judge, (text) => ({ kind: 'file', path: place.path, text }));
      }
      case 'scratch':
        return this.scratch(attachment, judge);
    }
  }

  /** A tab's text, read by main from its snapshot; a tab that names a vault file is admitted as that file is too. */
  private async scratch(attachment: Extract<TurnAttachment, { kind: 'scratch' }>, judge: Judge | null, bound: Bound = truncateAttachmentText): Promise<Verdict> {
    const path = attachmentPath(attachment.path);
    if (path === null) {
      return refused(attachment.path, 'outside');
    }
    if (judge === null) {
      return refused(path, 'no-vault');
    }
    // Milestone 857's third later change: an unsaved tab stays a tab, even when a vault file bears its label.
    const exists = attachment.unsaved !== true && (await this.ports.realPath(judge.vaultId, path).then(() => true, () => false));
    if (exists) {
      const file = await this.open(path, 'file', judge);
      if (isRefusal(file) || attachment.text === undefined) {
        return isRefusal(file) ? file : this.read(file, judge, (text) => ({ kind: 'file', path, text }), bound);
      }
      return marked(judge, file.private, { kind: 'file', path, text: bound(attachment.text), ...editedOf(attachment) });
    }
    return this.unsavedTab(attachment, path, judge, bound);
  }

  /** A tab of no vault file: judged as a new file at its name would be; its text, or else its snapshot read as a file. */
  private async unsavedTab(attachment: Extract<TurnAttachment, { kind: 'scratch' }>, path: string, judge: Judge, bound: Bound): Promise<Verdict> {
    if (deniedPath(path)?.reason === 'secret') {
      return refused(path, 'secret');
    }
    if (this.closed(judge, path)) {
      return refused(path, 'closed');
    }
    const { refusal, landing } = await this.landing(path, judge);
    if (refusal !== null || recordClosed(judge, path, landing)) {
      return refused(path, refusal ?? 'closed');
    }
    const named = attachment.snapshot === undefined ? null : attachmentPath(attachment.snapshot);
    const snapshot = named !== null && isDraftPath(named) ? named : undefined;
    const lies = fromPrivate(judge.access, judge.vaultId, path) || fromPrivatePlace(judge, path, landing); // a tab of a Private folder rides as Private, one a link leads to included
    if (attachment.text !== undefined) {
      return marked(judge, lies, { kind: 'scratch', path, ...(snapshot === undefined ? {} : { snapshot }), text: bound(attachment.text) });
    }
    if (snapshot === undefined) {
      return refused(path, 'missing');
    }
    const place = await this.open(snapshot, 'file', judge);
    return isRefusal(place) ? refused(path, place.reason) : this.read({ ...place, private: place.private || lies }, judge, (text) => ({ kind: 'scratch', path, snapshot, text }), bound);
  }

  /** Reads what a place really holds, bounded with the marker; a failed read says why (gone, a folder, unreadable). */
  private async read(place: Place, judge: Judge | null, wrap: (text: string) => TurnAttachment, bound: Bound = truncateAttachmentText): Promise<Verdict> {
    if (judge === null) {
      return refused(place.path, 'no-vault');
    }
    try {
      return marked(judge, place.private, wrap(bound(await this.textOf(judge, place))));
    } catch (error) {
      return refused(place.path, failure(error));
    }
  }

  /** A file's text, or the line of a PDF, a Word or an Excel file: the model reads that itself. */
  private textOf({ vaultId, fileLine }: Judge, { path, real }: Place): Promise<string> {
    return isDescribedPath(path) && fileLine !== null ? fileLine(real) : this.ports.readFile(vaultId, real);
  }

  /**
   * Where a path lies when it may be named at all: in the active vault, and — by its name and where its links lead — in
   * no closed folder and off the deny list (an image: only its keys and credentials, since an image is named, never
   * read). Otherwise the reason.
   */
  private async open(raw: string, as: 'file' | 'image', judge: Judge | null): Promise<Place | RefusedAttachment> {
    const path = attachmentPath(raw);
    if (path === null) {
      return refused(raw, 'outside');
    }
    if (judge === null) {
      return refused(path, 'no-vault');
    }
    let real: string | null;
    try {
      real = await this.ports.realPath(judge.vaultId, path);
    } catch (error) {
      return refused(path, failure(error));
    }
    const reason = as === 'image' ? imageRefusal(path, real) : (judge.fileLine === null ? resolvedRefusal : resolvedTextRefusal)(path, real)?.reason;
    if (reason !== undefined) {
      return refused(path, reason);
    }
    if (this.closed(judge, path) || (real !== null && this.closed(judge, real)) || recordClosed(judge, path, real)) {
      return refused(path, 'closed');
    }
    try {
      if (await this.ports.otherNames(judge.vaultId, real ?? path)) {
        return refused(path, 'linked');
      }
    } catch (error) {
      return refused(path, failure(error));
    }
    return { path, real: real ?? path, private: fromPrivatePlace(judge, path, real ?? path) };
  }

  /**
   * Third later change of 858: a path no file holds yet is judged where its nearest existing folder really lies — a
   * link among its folders that leaves the vault, or leads onto the deny list or into a closed folder, refuses it. `landing`: where the file would really lie.
   */
  private async landing(path: string, judge: Judge): Promise<{ readonly refusal: AttachmentRefusal | null; readonly landing: string }> {
    // D-274: the same walk judges where a tool's write would land (`shared/vault-tools/write-place.ts`).
    const place = await nearestRealPlace(path, (rel) => this.ports.realPath(judge.vaultId, rel), { fromParent: true });
    switch (place.kind) {
      case 'none':
        return { refusal: null, landing: path };
      case 'failed':
        return { refusal: failure(place.error), landing: path };
      case 'outside':
        return { refusal: 'outside', landing: path };
      case 'at':
        return { refusal: deniedPath(place.path)?.reason ?? (this.closed(judge, place.path) ? 'closed' : null), landing: place.path };
    }
  }

  private closed(judge: Judge, path: string): boolean {
    return closedFor(judge, path);
  }
}

/** The admission's verdict, after telling the caller once that it came from a *Private* folder (`onPrivate`). */
function told<T>(judge: Judge | null, options: AdmitOptions, verdict: T): T {
  if (judge?.seen.private === true) {
    options.onPrivate?.();
  }
  return verdict;
}
