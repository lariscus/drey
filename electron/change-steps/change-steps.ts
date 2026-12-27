import { randomUUID } from 'node:crypto';
import { editsFit, withEdits } from '../../shared/change-blocks';
import { changeOf, undoPlace, undoWhole, type ChangeStep, type ClashAnswer, type StepRange, type StepWrite, type UndoPlan } from '../../shared/change-steps';
import { linkedPictures } from '../../shared/drawn-pictures';
import type { AcceptOutcome, AcceptRequest, UndoOutcome, UndoRequest } from '../../shared/ipc/change-steps';
import { currentText, writeText, type ToolVault, type VaultToolDeps } from '../../shared/vault-tools';
import type { ChangeStepStore, NoteAt, RecordedWrite } from './change-step-store';

export interface ChangeStepsDeps extends Pick<VaultToolDeps, 'openDocs' | 'announce'> {
  readonly vault: Pick<ToolVault, 'readFile' | 'writeFile'>;
  readonly store: ChangeStepStore;
  /** Whether the file is really gone: a folder that cannot be reached has lost none. */
  readonly isGone: (note: NoteAt) => Promise<boolean>;
  /** Tells the window that the steps of a note changed. */
  readonly changed: (note: NoteAt) => void;
}

/**
 * The steps of the notes for the window and the vault tools: a write is recorded with the text before it, and Undo
 * writes that text back through the same way a tool writes, the open tab first. What is taken back is worked out
 * here, from the texts, at the moment it is written.
 */
export class ChangeSteps {
  constructor(private readonly deps: ChangeStepsDeps) {}

  list(note: NoteAt): Promise<readonly ChangeStep[]> {
    return this.deps.store.list(note);
  }

  /** Where the note of a step is now; null: the step is not kept any more. */
  find(stepId: string): Promise<NoteAt | null> {
    return this.deps.store.find(stepId);
  }

  /** Before the write: a request that cannot keep the text before does not write. */
  async record(note: NoteAt, write: StepWrite): Promise<RecordedWrite> {
    const recorded = await this.deps.store.record(note, write);
    return {
      stepId: recorded.stepId,
      drop: async () => {
        await recorded.drop();
        this.deps.changed(note);
      },
    };
  }

  /** The write is made: the window reads the steps again. */
  written(note: NoteAt): void {
    this.deps.changed(note);
  }

  async finish(note: NoteAt, range: StepRange): Promise<void> {
    await this.deps.store.remove(note, range);
    this.deps.changed(note);
  }

  async rename(from: NoteAt, to: NoteAt): Promise<void> {
    await this.deps.store.rename(from, to);
    this.deps.changed(to);
  }

  async forget(gone: NoteAt): Promise<void> {
    await this.deps.store.forget(gone);
    this.deps.changed(gone);
  }

  /** Files another program is said to have deleted. A tab that still holds the text keeps the steps with it. */
  async goneOutside(vaultId: string, paths: readonly string[]): Promise<void> {
    for (const path of paths) {
      const held = await this.deps.openDocs?.peek(vaultId, path);
      if ((held ?? null) === null && (await this.deps.isGone({ vaultId, path }))) {
        await this.forget({ vaultId, path });
      }
    }
  }

  /**
   * Writes proposals he accepts, as one step, so that Undo takes back what one press did. The edits belong to the text
   * they were worked out in: a note that reads differently by now takes none of them.
   */
  async accept({ vaultId, path, before, edits }: AcceptRequest): Promise<AcceptOutcome> {
    const file = await currentText(this.deps, vaultId, path);
    if (file === null) {
      return { kind: 'gone' };
    }
    if (file.text !== before) {
      return { kind: 'changed' };
    }
    if (!editsFit(before, edits)) {
      return { kind: 'not-written' };
    }
    // One part of a proposal can lay open what the whole of it hid.
    const allowed = linkedPictures(before, withEdits(before, edits));
    if ('refused' in allowed) {
      return { kind: 'not-written' };
    }
    const after = allowed.text;
    if (after === before) {
      return { kind: 'done', unsaved: file.dirty === true };
    }
    const kept = await this.record({ vaultId, path }, { request: randomUUID(), origin: 'accept', at: Date.now(), before, after }).catch(() => null);
    if (kept === null) {
      return { kind: 'not-written' };
    }
    const outcome = await writeText(this.deps, { vaultId, path, file, after, origin: 'accept', save: file.dirty !== true, reveal: false }).catch(() => 'refused' as const);
    if (outcome === 'saved' || outcome === 'unsaved') {
      this.written({ vaultId, path });
      return { kind: 'done', unsaved: outcome === 'unsaved' };
    }
    // Without an answer the tab may hold the change after all: then the text before must stay.
    await (outcome === 'unanswered' ? undefined : kept.drop());
    return { kind: outcome === 'changed' ? 'changed' : 'not-written' };
  }

  async undo(request: UndoRequest): Promise<UndoOutcome> {
    const { vaultId, path } = request;
    const change = changeOf(await this.deps.store.list(request), request.range);
    const file = await currentText(this.deps, vaultId, path);
    if (change === null || file === null) {
      return { kind: 'gone' };
    }
    const plan = settledPlan(request, (answers) => (request.place === undefined ? undoWhole(file.text, change, answers) : undoPlace(file.text, change, request.place, answers)));
    if (plan.kind !== 'write') {
      return plan;
    }
    const outcome =
      plan.text === file.text
        ? file.dirty === true
          ? 'unsaved'
          : 'saved'
        : await writeText(this.deps, { vaultId, path, file, after: plan.text, origin: 'undo', save: file.dirty !== true, reveal: false });
    if (outcome !== 'saved' && outcome !== 'unsaved') {
      return { kind: 'not-written' };
    }
    // An Undo that is not saved can still be discarded with the tab: then the change is in the file, and so must its step be.
    if (request.place === undefined && outcome === 'saved') {
      await this.finish(request, request.range);
    }
    return { kind: 'done', unsaved: outcome === 'unsaved' };
  }
}

/** The plan with his answers, as long as they are about the very clashes there are now; else he is asked again. */
function settledPlan(request: UndoRequest, plan: (answers?: readonly ClashAnswer[]) => UndoPlan): UndoPlan {
  const asked = plan();
  const { settled } = request;
  if (asked.kind !== 'ask' || settled === undefined || JSON.stringify(settled.clashes) !== JSON.stringify(asked.clashes)) {
    return asked;
  }
  return plan(settled.answers);
}
