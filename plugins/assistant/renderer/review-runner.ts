/**
 * *Review* (req-698, concept D11): the owner picked one or more review profiles for a concept; each runs as
 * a fresh pass — a new chat bound to the note, so none of the conversation rides along — with the hand-over
 * prompt (`reviewHandOver`), on the Assistant's own model. The pass opens its comment threads itself, signed with the profile's label;
 * the panel does not move (D3), the chat list shows the pass's chat.
 *
 * The passes of one note run one after another; *Stop* cancels the running pass and drops the rest — there
 * is no timeout on generation (ADR-0014). Another note's review runs beside it.
 *
 * Pure of the DOM and the SDK: everything it needs comes in as ports.
 */
import type { AfterWriteFailure } from '../../../shared/conversation';
import type { AskRequest, AssistantOutcome } from '../shared/ask';
import { reviewHandOver, type ReviewProfileSpec } from '../shared/review-handover.js';
import { docKeyOf } from './work.js';

/** The note as its open tab holds it. */
export interface ReviewNote {
  readonly path: string;
  readonly body: string;
  readonly vaultId: string;
}

export interface ReviewRunPorts {
  llmEnabled(): boolean;
  /** The note as its tab holds it now; null when it is no longer open. */
  noteDoc(vaultId: string, path: string): ReviewNote | null;
  ask(request: AskRequest, taskId: string): Promise<{ chatPath: string; outcome: AssistantOutcome; afterWrite?: readonly AfterWriteFailure[] }>;
  cancel(taskId: string): Promise<unknown>;
  /** D-314: the words for steps that failed after a pass was written; the bar shows them once the passes ended. */
  afterWriteReason?(failed: readonly AfterWriteFailure[]): string;
  /** The pass's line in its chat (*Architecture review*). */
  question(profile: ReviewProfileSpec, path: string): string;
  /** A pass's chat was written: the chat list reads again. */
  landed(chatPath: string): void;
  newId(): string;
  /** Something a bar shows changed. */
  changed(): void;
}

/** Where a note's review stands. */
export type ReviewState =
  | { readonly kind: 'running'; readonly profile: string; readonly index: number; readonly count: number }
  | { readonly kind: 'failed'; readonly profile: string; readonly message: string }
  /** D-314's second review: every pass is in its chat, but steps after the last such write failed (`message` says which). */
  | { readonly kind: 'written'; readonly profile: string; readonly message: string };

export interface ReviewRunner {
  /** Starts the passes; false when the model is off, nothing was picked, or the note is under review already. */
  start(vaultId: string, path: string, profiles: readonly ReviewProfileSpec[]): boolean;
  /** Cancels the running pass and drops the rest. */
  stop(vaultId: string, path: string): void;
  state(vaultId: string, path: string): ReviewState | null;
  /** The note closed: forget a failure shown for it. */
  forget(vaultId: string, path: string): void;
  /** Settles when every review under way has ended (specs). */
  idle(): Promise<void>;
}

interface Run {
  stopped: boolean;
  taskId: string | null;
  state: ReviewState;
}

export function createReviewRunner(ports: ReviewRunPorts): ReviewRunner {
  const runs = new Map<string, Run>();
  const pending = new Set<Promise<void>>();

  /** Resolves what failed after the pass was written, in words; null when nothing did (or nothing ran). */
  const passOf = async (run: Run, vaultId: string, path: string, profile: ReviewProfileSpec): Promise<string | null> => {
    const note = ports.noteDoc(vaultId, path);
    if (note === null) {
      run.stopped = true;
      return null;
    }
    const taskId = ports.newId();
    run.taskId = taskId;
    const result = await ports.ask(
      {
        question: ports.question(profile, note.path),
        note: { path: note.path, body: note.body, vaultId: note.vaultId },
        extraFiles: [],
        images: [],
        // A new chat: the pass carries none of the conversation (D11).
        chatPath: null,
        noteKey: docKeyOf(note.vaultId, note.path),
        // The pass is about this note: its tools reach it and nothing else, and nothing leaves the machine.
        vaultIds: [],
        web: false,
        review: reviewHandOver(note.path, profile),
        author: profile.label,
      },
      taskId,
    );
    run.taskId = null;
    ports.landed(result.chatPath);
    return result.afterWrite === undefined ? null : (ports.afterWriteReason?.(result.afterWrite) ?? null);
  };

  const drive = async (key: string, run: Run, vaultId: string, path: string, profiles: readonly ReviewProfileSpec[]): Promise<void> => {
    let written: ReviewState | null = null;
    for (const [index, profile] of profiles.entries()) {
      if (run.stopped) {
        break;
      }
      run.state = { kind: 'running', profile: profile.label, index, count: profiles.length };
      ports.changed();
      try {
        const line = await passOf(run, vaultId, path, profile);
        written = line === null ? written : { kind: 'written', profile: profile.label, message: line };
      } catch (error) {
        run.taskId = null;
        if (!run.stopped) {
          run.state = { kind: 'failed', profile: profile.label, message: error instanceof Error ? error.message : String(error) };
          ports.changed();
          return;
        }
      }
    }
    // D-314's reviews: a pass in its chat whose later steps failed stays on the bar in its own words, not as a failed pass.
    if (written !== null && !run.stopped) {
      run.state = written;
    } else if (runs.get(key) === run) {
      runs.delete(key);
    }
    ports.changed();
  };

  const keyOf = (vaultId: string, path: string): string => `${vaultId}\u0000${path}`;

  return {
    start: (vaultId, path, profiles) => {
      const key = keyOf(vaultId, path);
      if (!ports.llmEnabled() || profiles.length === 0 || runs.get(key)?.state.kind === 'running') {
        return false;
      }
      const run: Run = {
        stopped: false,
        taskId: null,
        state: { kind: 'running', profile: profiles[0]?.label ?? '', index: 0, count: profiles.length },
      };
      runs.set(key, run);
      const done = drive(key, run, vaultId, path, profiles);
      pending.add(done);
      void done.finally(() => pending.delete(done));
      return true;
    },
    stop: (vaultId, path) => {
      const key = keyOf(vaultId, path);
      const run = runs.get(key);
      if (run === undefined) {
        return;
      }
      run.stopped = true;
      if (run.taskId !== null) {
        void ports.cancel(run.taskId);
      }
      runs.delete(key);
      ports.changed();
    },
    state: (vaultId, path) => runs.get(keyOf(vaultId, path))?.state ?? null,
    forget: (vaultId, path) => {
      const key = keyOf(vaultId, path);
      const kind = runs.get(key)?.state.kind;
      if (kind === 'failed' || kind === 'written') {
        runs.delete(key);
      }
    },
    idle: async () => {
      while (pending.size > 0) {
        await Promise.all([...pending]);
      }
    },
  };
}
