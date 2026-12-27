/** What `ToolRunner` takes from the conversation or the panel that calls it, and what it asks of the plugin. */
import type { ApprovalAnswer, ApprovalKind } from '../shared/approvals';
import type { ProjectFile } from '../shared/project-file';
import type { VaultFile } from './project-context';

/** The arguments of one call. */
export type Args = Readonly<Record<string, unknown>>;

/** What the owner is asked before code runs. */
export interface ApprovalQuestion {
  readonly kind: ApprovalKind;
  /** The script's vault path; '' for the model's own code. */
  readonly path: string;
  /** What will run, whole. */
  readonly code: string;
  /** The conversation read *Private*, or the script lies there: tagged so, and *Always allow* is not offered. */
  readonly privateRead: boolean;
  /** The conversation read text from others, or the script lies among some (ADR-0152): the sources, named in the question; asked every time then. */
  readonly foreign: readonly string[];
  /** The version of the Blender that will run it. */
  readonly blender: string;
}

/** Who a call runs for: a turn of the Blender conversation, or the owner in a panel or the Files menu. */
export interface ToolCaller {
  /** The conversation read *Private* (ADR-0141 rule 3): code is asked every time, a render outside *Private* too. */
  readonly bound: boolean;
  /** Whether the connection may read *Private*; every file the call runs or imports is judged for it. */
  readonly mayReadPrivate: boolean;
  /** The project as this caller may read it. */
  readonly project: ProjectFile;
  /** A file from a *Private* folder went into Blender, where the model sees it: the conversation is bound. */
  readPrivate(): void;
  /** The sources of text from others the conversation read (ADR-0152): code is asked every time then; absent: none. */
  readonly foreign?: readonly string[];
  /** A script of a folder with text from others ran, and the model reads what it printed. */
  readForeign?(sources: readonly string[]): void;
  /** False once the conversation the call belongs to has ended: nothing more runs for it, and its picture is not kept. */
  current(): boolean;
  /** Ends when the turn is stopped, and every question of the call with it; absent: the owner's own click. */
  readonly signal?: AbortSignal;
}

export interface ToolRunnerPorts {
  /** Asks the owner (the renderer's dialog); resolves with the answer, a refusal when no window can show it. */
  ask(question: ApprovalQuestion, signal?: AbortSignal): Promise<ApprovalAnswer>;
  /** Asks the owner for a call after text from others (ADR-0152); null: he agreed, else the refusal the model reads. */
  confirmCall(call: { readonly tool: string; readonly args: Args; readonly foreign: readonly string[]; readonly signal?: AbortSignal }): Promise<string | null>;
  /** Hands a ticket to the Tickets plugin through the renderer; resolves false when it is not there. */
  makeTicket(ticket: { readonly title: string; readonly description: string; readonly imageBase64: string | null }, signal?: AbortSignal): Promise<boolean>;
  /** A vault file was written behind the app's back (a render). */
  announce(vaultId: string, path: string): void;
  /** ADR-0141 rule 3: whether a render saved at `file` by a conversation that read *Private* is asked (`renderAsks`). */
  privateAsks(file: VaultFile): Promise<boolean>;
  /** Shows the owner the render about to be saved, tagged *Private*; resolves whether it may be saved. */
  confirmPrivate(file: VaultFile, signal?: AbortSignal): Promise<boolean>;
}
