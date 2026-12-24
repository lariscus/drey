// i18n: catalog
import { ChangeDetectionStrategy, Component, effect, inject, input, signal, untracked } from '@angular/core';
import type { WorkspaceSourceView, WorkspaceView } from '../../../../shared/ipc-api';
import { WorkspaceService } from '../../workspace';
import { VaultService } from '../../vault';
import { I18nPipe, I18nService } from '../../i18n';
import { SettingsCard, SettingsRow } from '../settings-card/settings-card';
import { OverlayGuardDirective } from '../../services/overlay-guard.directive';

/**
 * *Folders* of one workspace (req-600; its own component since req-602 put it on
 * every workspace's page): one list, the main folder first; a line says what Drey
 * found (a Git repository or a folder), the *Read only* switch sits on the row
 * (req-703); clone / locate / remove, and *Add folder*.
 */
@Component({
  selector: 'app-workspace-sources',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, OverlayGuardDirective, SettingsCard, SettingsRow],
  templateUrl: './workspace-sources.html',
  styles: `
    .ws-tag { font-size: var(--fs-text); color: var(--text-4); white-space: nowrap; }
    .ws-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: var(--space-2); min-width: 0; }
    .ws-ro { display: inline-flex; flex: none; align-items: center; gap: var(--space-2); }
    :host { display: contents; }
    .ws-missing { color: var(--status-modified); }
    .ws-failed { color: var(--ink-error); }
    .ws-add { position: relative; }
    .ws-add-backdrop { position: fixed; inset: 0; z-index: 40; }
    .ws-add-menu { position: absolute; right: 0; top: 32px; z-index: 41; display: flex; flex-direction: column; min-width: 240px; padding: var(--space-1); background: var(--bg-input); border: 1px solid var(--popover-border); border-radius: var(--radius-card); box-shadow: var(--popover-shadow); }
    .ws-add-menu button { height: 28px; padding: 0 10px; border: 0; border-radius: var(--radius-control); background: transparent; color: var(--text-primary); font-family: var(--font-sans); font-size: var(--fs-text); text-align: left; cursor: pointer; }
    .ws-add-menu button:hover { background: var(--hover-bg-strong); }
    button:disabled { opacity: 0.5; }
  `,
})
export class WorkspaceSources {
  readonly workspace = input.required<WorkspaceView>();

  protected readonly ws = inject(WorkspaceService);
  private readonly vaults = inject(VaultService);
  private readonly i18n = inject(I18nService);
  protected readonly addMenu = signal(false);
  protected readonly cloneUrlOpen = signal(false);
  /** The repository whose *Add remote…* row is open (req-644b), its refusal, and whether it runs. */
  protected readonly remoteFor = signal<string | null>(null);
  protected readonly remoteError = signal<string | null>(null);
  protected readonly addingRemote = signal(false);
  /** The Branch fields (req-645): each repository folder's branches once read, the one being written, a refusal. */
  protected readonly branchesOf = signal<Readonly<Record<string, readonly string[]>>>({});
  protected readonly settingBranch = signal<string | null>(null);
  protected readonly branchError = signal<{ readonly name: string; readonly detail: string } | null>(null);

  constructor() {
    effect(() => this.loadBranches(this.workspace().sources));
  }

  /**
   * A source's second line: its URL where it has one (or *Git · main · no remote*), then its folder on
   * this device. A repository on this device shows its branch in its own Branch row (req-645).
   */
  protected sourceLine(source: WorkspaceSourceView): string {
    const where = source.exists || source.clone !== undefined ? source.path : this.i18n.t('workspace.missing');
    const local = source.localGit !== undefined ? this.i18n.t('workspace.settings.local_git', { branch: source.localGit.branch }) : undefined;
    const branch = source.exists ? undefined : source.branch;
    const what = this.i18n.t(source.kind === 'main' ? 'workspace.settings.what.main' : source.git === true ? 'workspace.settings.what.git' : 'workspace.settings.what.folder');
    return [what, source.url, branch, local, where].filter((part) => part !== undefined && part !== '').join(' · ');
  }

  /** The Branch field's choices (req-645): the repository's branches as git lists them, the written one always among them. */
  protected branchChoices(source: WorkspaceSourceView): readonly string[] {
    const listed = this.branchesOf()[source.path] ?? [];
    const current = source.branch;
    return current === undefined || listed.includes(current) ? listed : [current, ...listed];
  }

  /** Reads each repository's branches once per folder while the page shows it (git is not asked at every draw). */
  private loadBranches(sources: readonly WorkspaceSourceView[]): void {
    const known = untracked(() => this.branchesOf());
    for (const source of sources) {
      if (source.kind === 'repository' && source.exists && known[source.path] === undefined) {
        void this.ws.branches(source.path).then((branches) => this.branchesOf.update((all) => ({ ...all, [source.path]: branches })));
      }
    }
  }

  /** Written into `.drey/workspace.md` as it is chosen (board req-645, frame 1); git's refusal is the row's line. */
  protected async setBranch(name: string, branch: string): Promise<void> {
    this.branchError.set(null);
    this.settingBranch.set(name);
    const refused = await this.ws.setBranch(this.workspace().id, name, branch);
    this.settingBranch.set(null);
    if (refused !== null) {
      this.branchError.set({ name, detail: refused });
    }
  }

  protected reveal(source: WorkspaceSourceView): void {
    void this.vaults.revealVaultFolder(source.vaultId);
  }

  protected openCloneUrl(): void {
    this.addMenu.set(false);
    this.cloneUrlOpen.set(true);
  }

  protected async cloneFrom(url: string): Promise<void> {
    if (url.trim() !== '') {
      this.cloneUrlOpen.set(false);
      await this.ws.addClone(this.workspace().id, url.trim());
    }
  }

  protected openRemote(name: string): void {
    this.remoteError.set(null);
    this.remoteFor.set(this.remoteFor() === name ? null : name);
    setTimeout(() => document.getElementById('ws-remote-url')?.focus());
  }

  protected closeRemote(): void {
    this.remoteFor.set(null);
    this.remoteError.set(null);
  }

  /** *Add remote…* (req-644b): checked with `git ls-remote`, then added; a refusal is the row's outcome line. */
  protected async addRemote(name: string, url: string): Promise<void> {
    if (url.trim() === '' || this.addingRemote()) {
      return;
    }
    this.addingRemote.set(true);
    const refused = await this.ws.addRemote(this.workspace().id, name, url.trim());
    this.addingRemote.set(false);
    if (refused === null) {
      this.closeRemote();
    } else {
      this.remoteError.set(refused);
    }
  }

  protected async add(): Promise<void> {
    this.addMenu.set(false);
    await this.ws.addSource(this.workspace().id);
  }
}
