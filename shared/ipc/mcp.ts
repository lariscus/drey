/**
 * IPC contract, MCP part: the vault server Drey offers (ADR-0021) and
 * the assistant's external tools (ADR-0063)
 * (`shared/ipc-api.ts` is the barrel).
 */

import type { AbilityNames } from '../config/ability-approval';
import type { OpenTabChange, OpenTabOutcome } from '../change-in-tab';
import type { LinkReplacement } from '../link-scan';
import type { HeldSpan } from '../review';

/**
 * A `vault_write` an MCP client asked for, pushed to the renderer so the
 * user can confirm it in the shared diff dialog before it hits disk
 * (skipped entirely in YOLO mode). The renderer replies via
 * `resolveMcpWrite(id, approved)`. `vaultId`/`vaultName` name the target
 * vault for the dialog's header (absent in old payloads / the default
 * active-vault case).
 */
export interface McpWriteRequest {
  id: number;
  path: string;
  before: string;
  after: string;
  /** `create`: a new file (SDK 1.191, a plugin says so; never derived from an empty `before`). `reply`: `after` is added to the note's comments (SDK 1.201). */
  mode: 'overwrite' | 'append' | 'create' | 'reply';
  vaultId?: string;
  vaultName?: string;
  /** Set when the built-in assistant asks (a tool group on `confirm`, ADR-0063). */
  origin?: 'assistant';
  /** Set when a program on Drey's MCP server asks: the name of its key, null when it sent none. */
  program?: string | null;
  /** ADR-0141 rule 3: asked because the conversation read *Private* — the dialog says so in one line. */
  reason?: 'private-read';
  /** Asked because the conversation read text from others (ADR-0152): the sources, which the dialog names. */
  foreign?: readonly string[];
}

/** One configured external MCP server as the Settings page shows it (ADR-0063). */
export interface McpClientServerStatus {
  id: string;
  state: 'connecting' | 'ready' | 'error';
  error: string | null;
  /** The server's own tool names (without the `mcp__<id>__` prefix). */
  tools: string[];
}

/** The list of blocked sites as Settings shows it: how many sites it names, or why it closes everything. */
export type BlockedSitesState = { readonly count: number } | { readonly fault: 'line'; readonly line: number; readonly text: string } | { readonly fault: 'gone' | 'unreadable' };

/**
 * One external tool call waiting for the user (ADR-0063): pushed to the
 * renderer when the call's source is set to "ask". `source` is `'web'`
 * for the built-in `web_fetch`, `'web_search'` for `web_search`, otherwise
 * the MCP server id.
 */
export interface ToolApprovalRequest {
  id: number;
  source: string;
  sourceName: string;
  /** Of a tool of a plugin's ability: what it and the plugin are called, kept with *Always allow*. */
  names?: AbilityNames;
  tool: string;
  args: Record<string, unknown>;
  /**
   * Asked every time (a move or a delete in the vault, ADR-0071; `source` `'plugin'`: a tool of a plugin's own,
   * ADR-0152): the dialog offers no "Always allow".
   */
  once?: boolean;
  /** Set when a program on Drey's MCP server asks, not the assistant: the name of its key, null when it sent none. */
  program?: string | null;
  /** ADR-0141 rule 3: asked because the conversation read *Private* — the dialog says so in one line. */
  reason?: 'private-read';
  /** Asked because the conversation read text from others (ADR-0152): the sources, which the dialog names. */
  foreign?: readonly string[];
  /**
   * Asked because the chat read one of the owner's own tabs, and only a page the Assistant opened names this address
   * (ADR-0183): the address that would be opened, whole.
   */
  opens?: string;
}

/** The text of one open tab, as the vault tools see it (ADR-0071). */
export interface OpenDocBuffer {
  vaultId: string;
  path: string;
  /** The buffer, `\n` line ends. */
  content: string;
  /** Whether the buffer differs from the file on disk. */
  dirty: boolean;
  /**
   * D-279 (`peek` only): where the tab holds each open change of the note's comments in `content`, by change id and
   * each position with the key of the place it was found for (`of`). The store places a change from there, so an
   * unsaved edit beside it does not hide it from a model's call.
   */
  changes?: Record<string, HeldSpan[]>;
}

/**
 * What a vault tool asks the editor (milestone 78, ADR-0071): a tool reads
 * the buffer of an open file instead of the file on disk, and a change to
 * an open file goes into its tab.
 *
 *  - `peek`: the buffer of one file, when it is open in a tab;
 *  - `dirty`: every open vault file with unsaved changes;
 *  - `apply`: put `after` into the open tab, if that still holds `before`:
 *    `save: true` also saves it (the on-save Actions stay out), `save: false`
 *    leaves it unsaved;
 *  - `moved` / `closed`: the file was moved or deleted on disk — the tab
 *    follows, or closes.
 */
export type OpenDocsRequest = { id: number } & (
  | { kind: 'peek'; vaultId: string; path: string }
  | { kind: 'dirty' }
  | ({
      kind: 'apply';
      vaultId: string;
      path: string;
      save: boolean;
      /** Who changed it, for the local note history. */
      origin: string;
      /** Whether the tab comes to the front, with the focus. */
      reveal: boolean;
    } & OpenTabChange)
  /** Links exchanged in the tab's text as it is now; unsaved, like typing (ADR-0059). */
  | { kind: 'relink'; vaultId: string; path: string; replacements: LinkReplacement[] }
  /** Tabs that save by themselves write what waits of this file (`PluginDocKindContrib.settle`). */
  | { kind: 'settle'; vaultId: string; path: string }
  | { kind: 'moved'; vaultId: string; from: string; to: string }
  | { kind: 'closed'; vaultId: string; path: string }
);

/** The answer to an {@link OpenDocsRequest}; fields the request did not ask for are absent. */
export interface OpenDocsReply {
  /** `peek`: one entry or none; `dirty`: all of them. */
  buffers?: OpenDocBuffer[];
  /** `dirty`: the absolute paths of unsaved files opened from outside any vault; absent when there are none. */
  external?: string[];
  /** `settle`: whether the file on disk holds everything. */
  settled?: boolean;
  /** `relink`: whether the tab took the change. */
  applied?: boolean;
  /** `apply`: what became of the change. */
  outcome?: OpenTabOutcome;
}

/** What `getMcpStatus` reports for the Settings pane. */
export interface McpStatus {
  enabled: boolean;
  httpListening: boolean;
  httpPort: number | null;
  /** Absolute path to the stdio bridge script, for the client config snippet. */
  stdioBridgePath: string;
  /** Whether this computer can store a key of the server encrypted; without that none is made. */
  canStoreKey: boolean;
}

/** One change of the server's keys, by the name of the program. */
export interface McpKeyChange {
  readonly op: 'add' | 'renew' | 'remove';
  readonly name: string;
}

/** The MCP vault server and the external tool servers. */
export interface McpIpc {
  /** Current MCP vault server state for the Settings pane (ADR-0021). */
  getMcpStatus(): Promise<McpStatus>;

  /** Changes one of the server's keys; the settings that hold them follow. Rejects when a key cannot be made. */
  changeMcpKey(change: McpKeyChange): Promise<void>;

  /**
   * Subscribes to `vault_write` requests from an MCP client. The renderer
   * shows the shared confirmation diff and answers with
   * `resolveMcpWrite(request.id, approved)`. Never fires in YOLO mode.
   * Returns an unsubscribe; the raw IPC event is never forwarded.
   */
  onMcpWriteRequest(listener: (request: McpWriteRequest) => void): () => void;

  /** A question nobody waits for any more (Stop, or a program that waited long enough): its dialog goes. */
  onMcpWriteWithdrawn(listener: (id: number) => void): () => void;

  /** Answers an `onMcpWriteRequest` (approve / reject the write). */
  resolveMcpWrite(id: number, approved: boolean): Promise<void>;

  /** The question stands on the screen, no longer behind another one: a program's two minutes begin. */
  mcpWriteShown(id: number): Promise<void>;

  /** Connection state of the configured external MCP servers (ADR-0063). */
  getToolsStatus(): Promise<McpClientServerStatus[]>;
  /** Forgets what sites left in the Assistant's tabs and closes them (ADR-0177); false: the plugin with the tabs is off. */
  clearWebTabs(): Promise<boolean>;
  /** What the owner's list of sites the Assistant never reads says now. */
  getBlockedSites(): Promise<BlockedSitesState>;
  /** Opens that list in the owner's program for text; false: it did not open. */
  openBlockedSites(): Promise<boolean>;

  /** Drops and re-opens one external MCP server connection. */
  reconnectToolServer(id: string): Promise<McpClientServerStatus[]>;

  /**
   * Subscribes to external tool calls that need the user's approval
   * (ADR-0063). Answer with `resolveToolApproval(request.id, approved)`.
   */
  onToolApprovalRequest(listener: (request: ToolApprovalRequest) => void): () => void;

  /** A question nobody waits for any more (Stop, or a program that waited long enough): its dialog goes. */
  onToolApprovalWithdrawn(listener: (id: number) => void): () => void;

  resolveToolApproval(id: number, approved: boolean): Promise<void>;

  /** As `mcpWriteShown`. */
  toolApprovalShown(id: number): Promise<void>;

  /**
   * Subscribes to what the vault tools ask about open tabs (ADR-0071).
   * Answer every request with `replyOpenDocs(request.id, reply)`.
   */
  onOpenDocsRequest(listener: (request: OpenDocsRequest) => void): () => void;

  replyOpenDocs(id: number, reply: OpenDocsReply): Promise<void>;
}
