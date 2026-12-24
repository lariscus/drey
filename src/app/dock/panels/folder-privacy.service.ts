import { Injectable, computed, inject } from '@angular/core';
import type { WorkspaceView } from '../../../../shared/ipc-api';
import {
  PIA_ACCESS_INITIAL,
  piaAccessOf,
  piaFolderPath,
  piaFolderRules,
  piaSourceRule,
  piaUnreadable,
  type PiaAccess,
  type PiaAccessState,
  type PiaChange,
} from '../../../../packages/workspace/src/pia-access';
// eslint-disable-next-line drey/module-barrel -- through the barrel this import closes a runtime ring (check-cycles)
import { WorkspaceService } from '../../workspace/workspace.service';
// eslint-disable-next-line drey/module-barrel -- through the barrel this import closes a runtime ring (check-cycles)
import { piaRuleKeyFor } from '../../workspace/pia-rule-key';

/** What the folder menu offers about the Private list. */
export type PrivacyAction = 'mark' | 'unmark';

/** A folder as the access lists of one workspace see it. */
interface ListedFolder {
  readonly workspace: WorkspaceView;
  readonly right: PiaAccess;
  /** The source the folder lies in, and the folder inside it; '' is the source's own root. */
  readonly source: string;
  readonly folder: string;
  /** The rule on exactly this folder, under the key the definition holds. */
  readonly own: { readonly key: string; readonly state: PiaAccessState } | undefined;
}

/**
 * The Private list from the Files panel: the same entry, written the same way
 * (`WorkspaceService.update`), as the card in Settings → Workspace.
 *
 * In the notes folder (ADR-0149) the marks of its own workspace count and those
 * of the open project, when that holds the folder too. A new mark goes into the
 * notes folder's own workspace, where it counts beside every project.
 */
@Injectable({ providedIn: 'root' })
export class FolderPrivacyService {
  private readonly ws = inject(WorkspaceService);

  private readonly anyPrivate = computed(() =>
    [this.ws.active(), this.ws.notes()].some((view) => [...Object.values(view?.pia?.sources ?? {}), ...Object.values(view?.pia?.folders ?? {})].includes('local')),
  );

  /** On the Private list itself, not merely under a folder that is. */
  isPrivate(vaultId: string, relativePath: string): boolean {
    return this.anyPrivate() && this.find(vaultId, relativePath).some((found) => found.own?.state === 'local');
  }

  /**
   * *Unmark* for a folder on the Private list; *Mark* for one on no list that is
   * not already closed by its surroundings (a rule below *Deny* would open it).
   * Nothing while the lists in the workspace file cannot be read whole: a write
   * would drop what was not read.
   */
  actionFor(vaultId: string, relativePath: string): PrivacyAction | null {
    const found = this.find(vaultId, relativePath);
    if (found.length === 0 || found.some(({ workspace }) => piaUnreadable(workspace.problems))) {
      return null;
    }
    if (found.some(({ own }) => own?.state === 'local')) {
      return 'unmark';
    }
    if (found.some(({ own }) => own !== undefined && own.state !== 'ask')) {
      return null;
    }
    const around = found.map(({ right, source, folder }) => piaAccessOf(right, source, folder));
    return around.includes('local') || around.includes('none') ? null : 'mark';
  }

  async apply(action: PrivacyAction, vaultId: string, relativePath: string): Promise<void> {
    const found = this.find(vaultId, relativePath);
    // Every mark on the folder goes, or it would stay private; a new one stands once.
    const places = action === 'mark' ? found.slice(0, 1) : found.filter(({ own }) => own?.state === 'local');
    for (const { workspace, source, folder, own } of places) {
      const list = folder === '' ? 'sources' : 'folders';
      const change: PiaChange =
        own !== undefined && action === 'unmark'
          ? { op: 'remove', list, key: own.key, guarded: true }
          : { op: 'set', list, key: folder === '' ? source : `${source}/${folder}`, state: 'local', guarded: true };
      await this.ws.update(workspace.id, { piaChange: change });
    }
  }

  /** The folder in every workspace whose marks count for it here; in the notes folder that of the notes first. */
  private find(vaultId: string, relativePath: string): ListedFolder[] {
    const notes = this.ws.notes();
    const active = this.ws.active();
    const notesRoot = notes?.sources.find((s) => s.kind === 'main' && s.vaultId === vaultId);
    const root = notesRoot ?? active?.sources.find((s) => s.vaultId === vaultId);
    if (root === undefined) {
      return [];
    }
    const place = relativePath === '' ? root.path : `${root.path}/${relativePath}`;
    const counting = [notesRoot === undefined ? null : notes, active].filter((view) => view !== null);
    return [...new Map(counting.map((view) => [view.id, view])).values()]
      .map((view) => this.listed(view, place))
      .filter((found) => found !== null);
  }

  private listed(workspace: WorkspaceView, place: string): ListedFolder | null {
    const key = piaRuleKeyFor(place, workspace.sources);
    if (key === null) {
      return null;
    }
    const at = key.indexOf('/');
    const source = at < 0 ? key : key.slice(0, at);
    const folder = at < 0 ? '' : piaFolderPath(key.slice(at + 1));
    const right = workspace.pia ?? PIA_ACCESS_INITIAL;
    const wanted = `${source}/${folder}`.toLowerCase();
    const own = folder === '' ? piaSourceRule(right, source) : piaFolderRules(right).find((rule) => rule.key.toLowerCase() === wanted);
    return { workspace, right, source, folder, own };
  }
}
