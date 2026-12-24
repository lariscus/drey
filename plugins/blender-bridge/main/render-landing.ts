/**
 * ADR-0141 rule 3 for Pia's renders: a Blender conversation that read a *Private* folder asks the owner before a
 * render is saved where it does not land in a *Private* folder — the same question the vault tools and the
 * Assistant's template tools put (`writeAsks`), judged where the file really lands (`ctx.vault.landingOf`). Lists
 * that cannot be read, or a landing that cannot be told, count as outside: asked.
 */
import { vaultAccessOf, writeAsks, type AccessWorkspace } from '../../../shared/vault-tools';
import type { VaultFile } from './project-context';

export interface RenderLandingDeps {
  /** The workspaces with their access lists (`ctx.vault.listWorkspaces`). */
  workspaces(): Promise<readonly AccessWorkspace[]>;
  /** Where a change at `path` of `vaultId` really lands, links followed; absent: its own name. */
  landingOf?(path: string, vaultId: string): Promise<string>;
}

/** Whether saving a render at `file` from a bound conversation is asked — it does not land in a *Private* folder. */
export async function renderAsks(deps: RenderLandingDeps, file: VaultFile): Promise<boolean> {
  const workspaces = await deps.workspaces().catch(() => null);
  if (workspaces === null) {
    return true;
  }
  const landing = deps.landingOf === undefined ? file.path : await deps.landingOf(file.path, file.vaultId).catch(() => null);
  return landing === null || writeAsks(vaultAccessOf(workspaces, false), file.vaultId, landing, true);
}
