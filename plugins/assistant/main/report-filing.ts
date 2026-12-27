/**
 * What the card of a report does (`renderer/report-card.ts`): the folders it lists, the look at a name, the note, and the
 * chat told what became of it. The text is always the one in the chat's note as it is now, never one the window sent:
 * a report that waited for hours, or over a restart, is filed as it stands there.
 */
import type { ChatNoteStore } from '../../../shared/conversation';
import type { FilingFolder, FilingPlace, FilingReads, FilingResult, FilingState, NoteFilingApi } from '../../../shared/plugin-api';
import { shownChange } from '../../../shared/change-steps';
import { findReport, type ChatNoteView, type ChatToolEntry, type FoundReport } from '../shared/chat-note.js';
import { folderOf, pathIn, REPORT_IPC, reportName, type ReportFiled, type ReportFileRequest, type ReportLook, type ReportReads, type ReportRef } from '../shared/report.js';

export interface ReportFilingDeps {
  readonly store: Pick<ChatNoteStore, 'read' | 'settleReport'>;
  readonly filing: NoteFilingApi;
  /** What the chat read, and whether its connection may read *Private* folders (`ChatEngine.readsOf`). */
  readonly readsOf: (chat: string, view: ChatNoteView) => Promise<FilingReads>;
  /** The vault in front: where an answer goes when no note is open. */
  readonly activeVaultId: () => Promise<string | null>;
  /** The name of a note whose text has no heading and no words. */
  readonly untitled: () => string;
  readonly log: (message: string) => void;
}

interface Found {
  readonly report: FoundReport;
  readonly reads: FilingReads;
}

/** How many names are tried for an answer whose own name is taken. */
const NAMES_TRIED = 50;

const told = ({ private: priv, foreign }: FilingReads): ReportReads => ({ private: priv, foreign });

export class ReportFiling {
  /** The reports being filed now: a second click finds the first one at work. */
  private readonly running = new Set<string>();

  constructor(private readonly deps: ReportFilingDeps) {}

  /** What the card shows; `near`: the open note, whose folder an answer saved as a note is offered. */
  async look(ref: ReportRef, near: FilingPlace | null): Promise<ReportLook | null> {
    const found = await this.find(ref);
    if (found === null) {
      return null;
    }
    const { report, reads } = found;
    const folders = await this.deps.filing.folders(reads);
    const { entry } = report;
    const place = entry === undefined ? await this.placeFor(report.text, near, folders, reads) : { vaultId: entry.vault, path: entry.path };
    return place === null ? null : { ...told(reads), folders, place, ...(entry?.why === undefined ? {} : { why: entry.why }) };
  }

  async check(chat: string, place: FilingPlace): Promise<FilingState> {
    return this.deps.filing.check(place, await this.deps.readsOf(chat, await this.deps.store.read(chat)));
  }

  async file(request: ReportFileRequest): Promise<ReportFiled> {
    const key = JSON.stringify([request.chat, 'id' in request.at ? request.at.id : request.at.turn]);
    if (this.running.has(key)) {
      return { kind: 'gone' };
    }
    this.running.add(key);
    try {
      return await this.fileNow(request);
    } finally {
      this.running.delete(key);
    }
  }

  /** The text goes into the answer; false: it is settled already. */
  keep({ chat, at }: ReportRef): Promise<boolean> {
    return this.deps.store.settleReport(chat, at, { state: 'kept' });
  }

  private async fileNow({ chat, at, place, add, told: said }: ReportFileRequest): Promise<ReportFiled> {
    const found = await this.find({ chat, at });
    if (found === null) {
      return { kind: 'gone' };
    }
    const { report, reads } = found;
    // The card is the owner's yes (ADR-0141, ADR-0152), so it holds only for what the card said.
    if ((reads.private && !said.private) || reads.foreign.some((source) => !said.foreign.includes(source))) {
      return { kind: 'told', reads: told(reads) };
    }
    const state = await this.deps.filing.check(place, reads);
    if (state !== (add ? 'taken' : 'free')) {
      return { kind: 'moved', state };
    }
    const done = add ? await this.deps.filing.append(place, report.text, reads) : await this.deps.filing.create(place, report.text, reads);
    if (!done.ok) {
      return done.unsaved === true ? { kind: 'unsaved' } : done.declined === true ? { kind: 'declined' } : { kind: 'failed', error: done.error };
    }
    const there = { vaultId: place.vaultId, path: done.path };
    // In the tab alone, the text could still be lost with it: the chat keeps its own.
    return done.unsaved === true ? { kind: 'filed', place: there, added: add, unrecorded: true } : this.record({ chat, at }, there, add, done);
  }

  /** The note is written; a chat that cannot be told keeps the text, and the card says so. */
  private async record({ chat, at }: ReportRef, place: FilingPlace, added: boolean, done: FilingResult & { ok: true }): Promise<ReportFiled> {
    const written = stepEntry(place, done);
    const settled = await this.deps.store.settleReport(chat, at, { state: 'filed', vault: place.vaultId, path: place.path, ...(written === null ? {} : { written }) }).catch((error: unknown) => {
      this.deps.log(`chat ${chat}: the report was filed at ${place.path}, and the chat could not be told: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    });
    return { kind: 'filed', place, added, ...(settled ? {} : { unrecorded: true as const }) };
  }

  private async find({ chat, at }: ReportRef): Promise<Found | null> {
    const view = await this.deps.store.read(chat);
    const report = findReport(view.turns, at);
    return report === null ? null : { report, reads: await this.deps.readsOf(chat, view) };
  }

  /** A free place for an answer: beside the open note where that is a place to file in, else the vault's top level. */
  private async placeFor(text: string, near: FilingPlace | null, folders: readonly FilingFolder[], reads: FilingReads): Promise<FilingPlace | null> {
    const home = near?.vaultId ?? (await this.deps.activeVaultId());
    const folder =
      folders.find((one) => near !== null && one.vaultId === near.vaultId && one.path === folderOf(near.path)) ??
      folders.find((one) => one.vaultId === home && one.path === '') ??
      folders[0];
    if (folder === undefined) {
      return null;
    }
    const name = reportName(text, this.deps.untitled());
    for (let n = 1; n <= NAMES_TRIED; n++) {
      const place = { vaultId: folder.vaultId, path: pathIn(folder.path, n === 1 ? name : `${name} ${n}`) };
      if ((await this.deps.filing.check(place, reads)) !== 'taken') {
        return place;
      }
    }
    return { vaultId: folder.vaultId, path: pathIn(folder.path, name) };
  }
}

/** The step of the note the text was added to, as the turn's record names one; null for a new note. */
function stepEntry(place: FilingPlace, { step }: FilingResult & { ok: true }): Extract<ChatToolEntry, { kind: 'written' }> | null {
  if (step === undefined) {
    return null;
  }
  const part = { request: step.step, origin: '', at: 0, before: step.before, after: step.after };
  return { kind: 'written', path: place.path, sections: [], vault: place.vaultId, step: step.step, places: shownChange(part, step.after).places.length };
}

/** The window's calls, each with the shape it must have; anything else rejects. */
export function handleReports(handle: (channel: string, run: (payload: unknown) => unknown) => void, filing: ReportFiling): void {
  handle(REPORT_IPC.look, (payload) => {
    const { near } = payload as { near?: FilingPlace | null };
    return filing.look(refOf(payload), near ?? null);
  });
  handle(REPORT_IPC.check, (payload) => filing.check(refOf(payload).chat, placeOf(payload)));
  handle(REPORT_IPC.file, (payload) => {
    const { add, told: said } = payload as ReportFileRequest;
    return filing.file({ ...refOf(payload), place: placeOf(payload), add: add === true, told: { private: said?.private === true, foreign: Array.isArray(said?.foreign) ? said.foreign : [] } });
  });
  handle(REPORT_IPC.keep, (payload) => filing.keep(refOf(payload)));
}

function refOf(payload: unknown): ReportRef {
  const { chat, at } = (payload ?? {}) as { chat?: unknown; at?: { id?: unknown; turn?: unknown; text?: unknown } };
  if (typeof chat === 'string' && typeof at?.id === 'string') {
    return { chat, at: { id: at.id } };
  }
  if (typeof chat === 'string' && typeof at?.turn === 'number' && typeof at.text === 'string') {
    return { chat, at: { turn: at.turn, text: at.text } };
  }
  throw new Error('a report is named by its chat and its place in it'); // i18n-ignore: a fault of the caller
}

function placeOf(payload: unknown): FilingPlace {
  const { place } = payload as { place?: { vaultId?: unknown; path?: unknown } };
  if (typeof place?.vaultId !== 'string' || typeof place.path !== 'string') {
    throw new Error('a report is filed at a vault and a path'); // i18n-ignore: a fault of the caller
  }
  return { vaultId: place.vaultId, path: place.path };
}
