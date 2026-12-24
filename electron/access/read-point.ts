/**
 * The one read point of Drey's main process (ADR-0141, owner 2026-12-21). Every door of this process
 * that hands vault or repository content to a reader asks here: the vault and repository tools of a plugin's call
 * (`plugin-context.ts`), the attachments, note and selection of a turn (`AttachmentGate`), the companion's journal
 * (through the call's options), and the programs on Drey's MCP server. The rules are `shared/vault-tools/access.ts`:
 *
 * 1. a *Private* folder is read only by a reader whose connection the owner marked *May read private folders*;
 * 2. a *Deny* folder and a secret file are read by nobody.
 *
 * The reader comes from the running request: the connection the request runs on and the model it picked
 * ({@link ReadPoint.readsPrivate}); a target's turn, a program on the MCP server and an agent's run are readers without
 * the flag. Pia's turns in Drey Service take their reader from the route the turn really runs on, judged by the
 * same function.
 */
import type { RepoRef } from '../../shared/repo-tools';
import { folderAccessOf, readsPrivate, vaultAccessOf, type FolderAccess, type FolderReader, type FolderWorkspace, type VaultAccess, type VaultCallOptions } from '../../shared/vault-tools';
import { workspaceRepositories, type WorkspaceReader } from '../repo-tools';
import { modelOfCall } from '../llm';
import { RequestRoute, routeKey, type ConnectionView, type RequestReader } from './request-route';

export interface ReadPointPorts {
  /** Every registered workspace with its rights (the active one first is the builder's job). */
  workspaces(): readonly FolderWorkspace[];
  /** The workspace manager, for the repositories on this device. */
  readonly repositories: WorkspaceReader;
  /** The Assistant's connection as it is now: its flag, its own model, the provider and its address. */
  connection(): ConnectionView;
}

export class ReadPoint {
  constructor(private readonly ports: ReadPointPorts) {}

  /** Rule 1's reader of a request on the Assistant's connection: its flag, with the model the request picked. */
  readsPrivate(model?: string | null): boolean {
    const connection = this.ports.connection();
    return readsPrivate({ mayReadPrivate: connection.mayReadPrivate ?? false, model: modelOfCall(model, connection.model) });
  }

  /**
   * The reader of a request that starts now, pinned to the connection it was judged on (M3): `check()` refuses a
   * round once Settings would send the request elsewhere.
   */
  route(model?: string | null): RequestReader {
    const key = (): string => routeKey(this.ports.connection(), model);
    return new RequestRoute(this.readsPrivate(model), key(), key);
  }

  /** The rights of every workspace as a reader with or without the flag reads them; undefined outside a workspace. */
  access(mayReadPrivate: boolean): VaultAccess | undefined {
    return vaultAccessOf(this.ports.workspaces(), mayReadPrivate);
  }

  /** What a reader that no workspace speaks for may read of all folders (ADR-0130). */
  folders(reader: FolderReader): FolderAccess {
    return folderAccessOf(this.ports.workspaces(), reader);
  }

  /** The active workspace's repositories, each with the right as the reader reads it. */
  repositories(mayReadPrivate: boolean): RepoRef[] {
    return workspaceRepositories(this.ports.repositories, mayReadPrivate);
  }

  /**
   * What a call of a program connected to Drey's MCP server (Claude Desktop, Claude Code, Cursor) carries: a reader
   * without the flag — *Private* and *Deny* closed — and the read deny list.
   */
  mcpCallOptions(): VaultCallOptions {
    const access = this.access(false);
    return { denyList: true, ...(access === undefined ? {} : { access }) };
  }
}
