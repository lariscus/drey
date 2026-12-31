/**
 * What one question of the Assistant carries beside its words (split from `state.ts`, req-945 B2): the parts of the
 * turn the base host handed over whole (`ConversationTarget.sendTurn`, SDK 1.174), or — for a question the chat asks
 * itself (a Retry, an answered question, an opening) — those of the state's own chips; and the attached files read.
 * Every part is only named: the base binds the editor's text and main reads and judges it (`AttachmentGate`).
 */
import type { TurnRequest } from '../../../shared/plugin-api/renderer';
import { BASE_SELECTION_CONTEXT } from '../../../shared/conversation';
import { isDescribedPath } from '../../../shared/described-file';
import { truncateFileBody, type AskRequest, type SelectionFile } from '../shared/ask.js';
import type { ScratchChip } from './attached-files.js';

export interface AskParts {
  readonly note: AskRequest['note'];
  readonly files: readonly string[];
  readonly scratch: readonly ScratchChip[];
  readonly images: readonly string[];
  readonly selection: string | null;
  readonly selectionIn: SelectionFile | null;
}

/** The parts of a turn the base host handed over; `chips` are the state's snapshots, so a tab keeps the one it has. */
export function partsOfTurn(turn: TurnRequest, chips: readonly ScratchChip[]): AskParts {
  const attachments = turn.attachments ?? [];
  const selected = turn.blocks?.find((block) => block.source === BASE_SELECTION_CONTEXT)?.subject;
  const text = selected?.text ?? '';
  return {
    note: turn.note === undefined ? null : { path: turn.note.path, body: '', ...(turn.note.vaultId === undefined ? {} : { vaultId: turn.note.vaultId }) },
    files: attachments.flatMap((one) => (one.kind === 'file' ? [one.path] : [])),
    scratch: attachments.flatMap((one) => (one.kind === 'scratch' ? [chips.find((chip) => chip.docPath === one.path) ?? { docPath: one.path, snapshotPath: null }] : [])),
    images: attachments.flatMap((one) => (one.kind === 'image' ? [one.path] : [])),
    selection: text.trim() === '' ? null : text,
    selectionIn: typeof selected?.path === 'string' ? { path: selected.path, ...(selected.vaultId === undefined ? {} : { vaultId: selected.vaultId }) } : null,
  };
}

/** What reading the attached files needs of the state's ports. */
export interface FileReader {
  readVaultFile(path: string): Promise<string | null>;
  scratchBody(docPath: string): string | null;
  writeScratchSnapshot(docPath: string, body: string): Promise<string>;
}

export interface GatheredFiles {
  readonly extraFiles: NonNullable<AskRequest['note']>[];
  /** What was left out, as one line each; empty = nothing. */
  readonly skipped: readonly string[];
}

/**
 * Extra files are read at send time (open tabs as their live buffer, the rest from disk); ones that vanished from the
 * vault are skipped and named. Scratch tabs (the search summary) ride as their live buffer, and every send snapshots
 * the current text under `.drafts/` anew — that vault path is what the turn cites and what later replays re-read, so
 * the context survives the tab being closed; a closed tab falls back to its last snapshot.
 */
export async function gatherFiles(reader: FileReader, parts: Pick<AskParts, 'files' | 'scratch'>): Promise<GatheredFiles> {
  const extraFiles: NonNullable<AskRequest['note']>[] = [];
  const unavailable: string[] = [];
  for (const chip of parts.scratch) {
    const file = await scratchFile(reader, chip);
    if (file === null) {
      unavailable.push(chip.docPath);
    } else {
      extraFiles.push(file);
    }
  }
  const missing: string[] = [];
  for (const path of parts.files) {
    if (isDescribedPath(path)) {
      extraFiles.push({ path, body: '' }); // main says what it is
      continue;
    }
    // A file open with unsaved edits goes as he sees it: the base reads its tab's text at the send (`withLiveText`).
    const body = await reader.readVaultFile(path);
    if (body === null) {
      missing.push(path);
    } else {
      extraFiles.push({ path, body: truncateFileBody(body) });
    }
  }
  return {
    extraFiles,
    skipped: [
      ...(missing.length === 0 ? [] : [`Skipped ${missing.join(', ')}: no longer in the workspace.`]),
      ...(unavailable.length === 0 ? [] : [`Skipped ${unavailable.join(', ')}: tab not open and not sent before.`]),
    ],
  };
}

async function scratchFile(reader: FileReader, chip: ScratchChip): Promise<NonNullable<AskRequest['note']> | null> {
  const live = reader.scratchBody(chip.docPath);
  if (live !== null) {
    try {
      chip.snapshotPath = await reader.writeScratchSnapshot(chip.docPath, live);
      return { path: chip.snapshotPath, body: truncateFileBody(live), snapshotOf: chip.docPath };
    } catch {
      // Snapshot failed — without a prior one there is nothing to send.
    }
  }
  const body = chip.snapshotPath === null ? null : await reader.readVaultFile(chip.snapshotPath);
  return body === null || chip.snapshotPath === null ? null : { path: chip.snapshotPath, body: truncateFileBody(body) };
}
