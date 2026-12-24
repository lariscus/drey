import { AsyncLocalStorage } from 'node:async_hooks';
import { workspacesUnread, type RuledWorkspace } from '../../packages/workspace/src/registered';
import type { VaultStatus } from '../../shared/plugin-api/vault-types';

/** What stands in front in the window. */
export interface ProjectPorts {
  activeVaultId(): string | null;
  listVaults(): readonly VaultStatus[];
  listWorkspaces(): readonly RuledWorkspace[];
}

/** What stood in front when a turn began. */
interface Begun {
  readonly activeVaultId: string | null;
  readonly vaults: readonly VaultStatus[];
  readonly workspace: RuledWorkspace | undefined;
}

/**
 * The project a running turn belongs to: the one in front when it was sent. A switch meanwhile changes what is in
 * front, not what the turn asks, what it may read or where its chat lies (ADR-0149). Outside a turn: what is in front.
 */
export class TurnProject {
  private readonly turn = new AsyncLocalStorage<Begun>();

  constructor(private readonly inFront: ProjectPorts) {}

  /** Runs a turn, or a part of one, that stays with the project in front now. */
  within<T>(work: () => Promise<T>): Promise<T> {
    return this.turn.getStore() === undefined ? this.turn.run(this.begin(), work) : work();
  }

  runs(): boolean {
    return this.turn.getStore() !== undefined;
  }

  activeVaultId(): string | null {
    const begun = this.turn.getStore();
    return begun === undefined ? this.inFront.activeVaultId() : begun.activeVaultId;
  }

  listVaults(): readonly VaultStatus[] {
    return this.turn.getStore()?.vaults ?? this.inFront.listVaults();
  }

  /** The lists as they stand now, so a mark set meanwhile counts; which workspace is the open one is the turn's. */
  listWorkspaces(): readonly RuledWorkspace[] {
    const now = this.inFront.listWorkspaces();
    const own = this.turn.getStore()?.workspace;
    if (own === undefined || workspacesUnread(now)) {
      return now;
    }
    const pinned = this.withOwn(now);
    return pinned.some((workspace) => workspace.id === own.id) ? pinned : [...pinned, own];
  }

  /** `workspaces` with the turn's one as the open one. */
  withOwn<T extends { readonly id: string; readonly active: boolean }>(workspaces: readonly T[]): T[] {
    const own = this.turn.getStore()?.workspace;
    return own === undefined ? [...workspaces] : workspaces.map((workspace) => ({ ...workspace, active: workspace.id === own.id }));
  }

  private begin(): Begun {
    const workspaces = this.inFront.listWorkspaces();
    return {
      activeVaultId: this.inFront.activeVaultId(),
      vaults: this.inFront.listVaults(),
      workspace: workspacesUnread(workspaces) ? undefined : workspaces.find(({ active }) => active),
    };
  }
}
