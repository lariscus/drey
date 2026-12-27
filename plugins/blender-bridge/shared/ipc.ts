/**
 * The plugin's own IPC contract (req-638): the methods its renderer calls
 * through `api.backend.invoke` and the events its main side emits through
 * `ctx.ipc.emit`. Plain data only.
 */
import type { ApprovalAnswer, ApprovalKind } from './approvals';
import type { PropRow } from './props-view';
import type { ThreadState } from './thread';

/** The panel's head and Settings' outcome line. */
export type StatusView =
  | { readonly state: 'connected'; readonly address: string; readonly blender: string; readonly addon: string; readonly protocol: number; readonly tested: boolean; /** Blender runs on this computer: pictures, renders and imports go through its disk. */ readonly sharesFiles: boolean }
  | { readonly state: 'offline'; readonly address: string; readonly reason: string }
  | { readonly state: 'incompatible'; readonly address: string; readonly protocol: number; readonly needs: number; readonly missing: readonly string[] };

export interface PictureView {
  /** `data:image/png;base64,…`, ready for an `<img>`. */
  readonly src: string;
  readonly source: 'viewport' | 'render' | 'user-view' | 'dropped';
  readonly at: string;
  readonly path: string | null;
  /** Pia has not seen it yet: it goes with the next turn. */
  readonly unsent: boolean;
  /** The picture that goes with the next turn, where the panel has taken a newer one since. */
  readonly waiting?: PictureView;
}

export interface PropsView {
  readonly scene: string;
  readonly scenes: readonly string[];
  readonly rows: readonly PropRow[];
}

export interface ProjectView {
  readonly exists: boolean;
  /** `.drey/blender.md` */
  readonly path: string;
  readonly blend: string | null;
  readonly scene: string | null;
}

export interface ApprovalRequest {
  readonly id: string;
  readonly kind: ApprovalKind;
  /** The script's vault path for `script`; '' for `execute`. */
  readonly subject: string;
  /** What will run, whole: the model's code or the script's text. */
  readonly code: string;
  readonly address: string;
  readonly blender: string;
  /** ADR-0141 rule 3: the conversation read *Private* — the dialog carries the tag and offers no *Always allow*. */
  readonly privateRead?: boolean;
  /** ADR-0152: the sources of text from others the conversation read: named in the dialog, which then offers no *Always allow* either. */
  readonly foreign?: readonly string[];
}

export interface TicketRequest {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly imageBase64: string | null;
}

/** `api.backend.invoke(method, payload)` → result. */
export interface BridgeMethods {
  status: { payload: void; result: StatusView };
  look: { payload: { maxSize?: number }; result: PictureView };
  picture: { payload: void; result: PictureView | null };
  clearPicture: { payload: void; result: true };
  dropPicture: { payload: { base64: string; mediaType: string }; result: PictureView };
  props: { payload: { scene?: string | null }; result: PropsView };
  setProp: { payload: { name: string; value: boolean | number | string; scene?: string | null }; result: PropsView };
  setScene: { payload: { scene: string }; result: PropsView };
  proofRender: { payload: void; result: PictureView };
  thread: { payload: void; result: ThreadState };
  /** `tickets`: Crew is switched on and takes one, so the turn may offer to hand work over. */
  send: { payload: { text: string; thread?: string; tickets?: boolean }; result: ThreadState };
  newThread: { payload: void; result: ThreadState };
  approvalAnswer: { payload: { id: string; answer: ApprovalAnswer }; result: true };
  ticketDone: { payload: { id: string; ok: boolean }; result: true };
  runFile: { payload: { vaultId: string | null; path: string }; result: string };
  importFile: { payload: { vaultId: string | null; path: string }; result: string };
  openBlend: { payload: { vaultId: string | null; path: string }; result: true };
  project: { payload: void; result: ProjectView };
  createProject: { payload: void; result: ProjectView };
  chooseProgram: { payload: void; result: string | null };
  /** The window can show questions (the plugin started in it); any question of an earlier window is refused. */
  windowReady: { payload: void; result: true };
  /** The plugin stops in the window: open and later questions are refused. */
  windowGone: { payload: void; result: true };
}

/** `api.backend.on(event, listener)`. */
export interface BridgeEvents {
  status: StatusView;
  picture: PictureView | null;
  thread: ThreadState;
  approval: ApprovalRequest;
  /** The turn that asked was stopped: its question goes. */
  withdrawn: { id: string };
  ticket: TicketRequest;
}
