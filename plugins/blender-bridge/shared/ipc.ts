/**
 * The plugin's own IPC contract (req-638): the methods its renderer calls
 * through `api.backend.invoke` and the events its main side emits through
 * `ctx.ipc.emit`. Plain data only.
 */
import type { ApprovalAnswer, ApprovalKind } from './approvals';
import type { PropRow } from './props-view';

/** The panel's head and Settings' outcome line. */
export type StatusView =
  | { readonly state: 'connected'; readonly address: string; readonly blender: string; readonly addon: string; readonly protocol: number; readonly tested: boolean; /** Blender runs on this computer: pictures, renders and imports go through its disk. */ readonly sharesFiles: boolean }
  | { readonly state: 'offline'; readonly address: string; readonly reason: string }
  | { readonly state: 'incompatible'; readonly address: string; readonly protocol: number; readonly needs: number; readonly missing: readonly string[] };

export interface PictureView {
  /** `data:image/png;base64,…`, ready for an `<img>`. */
  readonly src: string;
  readonly source: 'viewport' | 'render' | 'user-view';
  readonly at: string;
  readonly path: string | null;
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

/** `api.backend.invoke(method, payload)` → result. */
export interface BridgeMethods {
  status: { payload: void; result: StatusView };
  look: { payload: { maxSize?: number }; result: PictureView };
  picture: { payload: void; result: PictureView | null };
  props: { payload: { scene?: string | null }; result: PropsView };
  setProp: { payload: { name: string; value: boolean | number | string; scene?: string | null }; result: PropsView };
  setScene: { payload: { scene: string }; result: PropsView };
  proofRender: { payload: void; result: PictureView };
  /** Shows the chat of the open scene in the window that asks; false: no assistant is switched on. */
  talk: { payload: void; result: boolean };
  approvalAnswer: { payload: { id: string; answer: ApprovalAnswer }; result: true };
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
  /** The owner pressed the row of a scene in a chat. */
  showPanel: null;
  approval: ApprovalRequest;
  /** The turn that asked was stopped: its question goes. */
  withdrawn: { id: string };
}
