import type { AcceptOutcome, AcceptRequest } from '../../../shared/ipc/change-steps';
import type { CommentsLeftEvent } from '../../../shared/ipc-api';
import { applySidecarOps, MrsfSidecar, type AppliedOps, type SidecarOp } from '../../../shared/review';

/** The comments part of `window.dreyApi` over comment files in memory, changed as main does it: on the file as it stands. */
export class ReviewBridge {
  /** `owner`: the name his own comments carry. */
  constructor(private readonly owner: string) {}

  /** The comment files' text by note path. */
  readonly files = new Map<string, string>();
  /** The notes whose comment file was written, in order. */
  readonly written: string[] = [];
  /** The notes' own text by path, for one that is open in no tab. */
  readonly notes = new Map<string, string>();
  /** Set: the next write fails with it. */
  failure: Error | null = null;

  /** What main does with accepted proposals. */
  accept: (request: AcceptRequest) => AcceptOutcome = () => ({ kind: 'not-written' });

  /** Main says that a move left comments behind. */
  leftBehind: (left: CommentsLeftEvent) => void = () => undefined;

  readonly api = {
    acceptProposed: async (request: AcceptRequest): Promise<AcceptOutcome> => this.accept(request),
    readVaultFileIfPresent: async (path: string): Promise<{ content: string; modifiedMs: number } | null> => {
      const content = this.notes.get(path);
      return content === undefined ? null : { content, modifiedMs: 1 };
    },
    readReviewSidecar: async (_vaultId: string, path: string): Promise<string | null> => this.files.get(path) ?? null,
    changeReviewSidecar: async (_vaultId: string, path: string, ops: readonly SidecarOp[]): Promise<AppliedOps> => {
      if (this.failure !== null) {
        throw this.failure;
      }
      const applied = applySidecarOps(this.files.get(path) ?? null, path, structuredClone(ops));
      this.put(path, applied.text);
      this.written.push(path);
      return applied;
    },
    onCommentsLeft: (listener: (left: CommentsLeftEvent) => void): (() => void) => {
      this.leftBehind = listener;
      return () => undefined;
    },
    reviewAuthor: async (): Promise<string> => this.owner,
  };

  /** Another writer (a comment tool, another window) changes the comment file. */
  elsewhere(path: string, change: (sidecar: MrsfSidecar) => void): void {
    const text = this.files.get(path);
    const read = text === undefined ? null : MrsfSidecar.parse(text);
    if (read?.ok === false) {
      throw new Error(path);
    }
    const sidecar = read?.sidecar ?? MrsfSidecar.create(path);
    change(sidecar);
    this.put(path, sidecar.isEmpty ? null : sidecar.toString());
  }

  private put(path: string, text: string | null): void {
    if (text === null) {
      this.files.delete(path);
    } else {
      this.files.set(path, text);
    }
  }
}
