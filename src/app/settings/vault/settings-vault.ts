// i18n: catalog
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { UPDATE_LINKS_MODES, UpdateLinksMode } from '../../../../shared/app-config';
import { SettingsService } from '../../services/settings.service';
import { VaultService } from '../../vault';
import { DEFAULT_WORKSPACE_COLOR, WorkspaceService, workspaceInitial } from '../../workspace';
import type { WorkspaceView } from '../../../../shared/ipc-api';
import { Icon } from '../../icons/icon';
import { I18nPipe, I18nService } from '../../i18n';
import { ConfirmDialogService } from '../../services/confirm-dialog.service';
import { SettingsCard, SettingsRow, type SettingsRowData } from '../settings-card/settings-card';
import { SettingsPane } from '../settings-pane/settings-pane';
import { linkFallbackRows } from './link-fallback-rows';
import { WorkspacePage } from './workspace-page';
import { WorkspaceSettingsNav } from './workspace-settings-nav';

/**
 * The "Workspace" settings category (ADR-0116, req-494; the category id stays
 * `vault` until the identifiers are renamed). A list with drill-down (req-602,
 * board `workspace-settings-2.html`): *General* — what this device does for
 * every workspace (New workspaces in, external changes with the opt-in
 * chokidar watcher of ADR-0045, links, local history) — then the workspaces;
 * a click opens that workspace's own page (`WorkspacePage`), active or not.
 * Without workspaces the page keeps this device's note folders and link
 * fallbacks, and offers *New workspace…*.
 *
 * Pure view; the change goes into the self-saving draft and with the save
 * reaches the main process's `syncVaultWatcher`.
 */
@Component({
  selector: 'app-settings-vault',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, I18nPipe, SettingsCard, SettingsPane, SettingsRow, WorkspacePage],
  templateUrl: './settings-vault.html',
  styles: `
    .ws-part { display: flex; align-items: center; gap: 10px; margin: 22px 0 0 var(--space-1); font-family: var(--font-sans); font-size: var(--fs-text); font-weight: 600; line-height: 28px; color: var(--text-heading); }
    .ws-part-next { margin-top: 34px; padding-top: 22px; border-top: 1px solid var(--divider-faint); }
    .ws-part app-icon { color: var(--text-4); }
    .ws-item { position: relative; isolation: isolate; align-items: center; gap: var(--space-2); }
    .ws-item:hover::before, .ws-item.shown::before { content: ''; position: absolute; inset: 0 -18px; z-index: -1; background: var(--fill); }
    .ws-link { display: flex; flex: 1; min-width: 0; align-items: center; gap: var(--space-3); padding: 0; border: 0; border-radius: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
    .ws-link:focus-visible { outline: 2px solid var(--focus-ring, var(--accent)); outline-offset: -2px; }
    .ws-remove { flex: none; }
    .ws-link .sc-ctl { display: flex; align-items: center; gap: var(--space-2); }
    .ws-chip { display: inline-flex; flex: none; align-items: center; justify-content: center; width: 22px; height: 22px; border-radius: var(--radius-control); color: var(--accent-contrast); font-size: var(--fs-text); font-weight: 600; line-height: 1; }
    .ws-chip-icon { color: inherit; font-size: var(--fs-title); }
    .ws-tag { display: inline-flex; align-items: center; height: 22px; padding: 0 var(--space-2); border-radius: var(--radius-chip); background: var(--fill); color: var(--text-4); font-size: var(--fs-text); }
    .ws-chevron { color: var(--text-4); }
    .ws-new { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 var(--space-3); border: 0; border-radius: var(--radius-control); background: var(--fill); color: var(--text-heading); font-family: var(--font-sans); font-size: var(--fs-text); cursor: pointer; }
    .ws-new:hover { background: var(--hover-bg-strong); }
  `,
})
export class SettingsVault {
  private readonly settings = inject(SettingsService);
  private readonly vaults = inject(VaultService).vaults;
  protected readonly ws = inject(WorkspaceService);
  protected readonly nav = inject(WorkspaceSettingsNav);
  private readonly i18n = inject(I18nService);
  private readonly dialogs = inject(ConfirmDialogService);
  private readonly t = this.i18n.facade.t;

  protected readonly watchRows = computed<readonly SettingsRowData[]>(() => [{
    key: 'vault.watch', id: 'vault-watch', label: this.t('settings.vault.watch'),
    description: this.t('settings.vault.watch_desc'),
    toggle: { value: this.settings.draft()?.vault.watch ?? false, onChange: (watch) => this.settings.patchVault({ watch }) },
  }]);

  protected readonly linkRows = computed<readonly SettingsRowData[]>(() => [
    {
      key: 'vault.links', id: 'vault-update-links', label: this.t('settings.vault.update_links'),
      description: this.t('settings.vault.update_links_desc'),
      select: {
        value: this.settings.draft()?.vault.updateLinksOnRename ?? '',
        options: UPDATE_LINKS_MODES.map((mode) => ({ value: mode, label: this.t(`settings.vault.update_links.${mode}`) })),
        onChange: (mode) => this.settings.patchVault({ updateLinksOnRename: mode as UpdateLinksMode }),
      },
    },
    // Plain vaults have no workspace page: their link fallbacks stay here (req-602).
    ...(this.ws.enabled() ? [] : linkFallbackRows(this.vaults(), this.settings, this.t)),
  ]);

  protected readonly historyRows = computed<readonly SettingsRowData[]>(() => {
    const history = this.settings.draft()?.vault.history;
    return history === undefined ? [] : [
      {
        key: 'vault.history', id: 'vault-history', label: this.t('settings.vault.history'),
        description: this.t('settings.vault.history_desc'),
        toggle: { value: history.enabled, onChange: (enabled) => this.settings.patchVault({ history: { ...history, enabled } }) },
      },
      {
        key: 'vault.historyDays', id: 'vault-history-days', sub: true, label: this.t('settings.vault.history_days'),
        description: this.t('settings.vault.history_days_desc', { n: history.maxPerFile }),
        number: { value: history.keepDays, min: 1, max: 365, disabled: !history.enabled, onChange: (raw) => this.keepDays(Math.round(raw)) },
      },
    ];
  });

  /** req-527, req-600: without a workspace the note folders stay this device's. As typed: `normalizeAppConfig` cleans them on save. */
  protected readonly folderRows = computed<readonly SettingsRowData[]>(() => {
    const templates = this.settings.draft()?.templates;
    return templates === undefined ? [] : [
      {
        key: 'templates.dir', id: 'templates-dir', label: this.t('settings.vault.templates_dir'),
        text: { value: templates.dir, live: true, onChange: (dir) => this.settings.patchTemplates({ dir }) },
      },
      {
        key: 'templates.promptsDir', id: 'prompts-dir', label: this.t('settings.vault.prompts_dir'),
        text: { value: templates.promptsDir, live: true, onChange: (promptsDir) => this.settings.patchTemplates({ promptsDir }) },
      },
    ];
  });

  /** The workspace Add workspace… found already listed (req-771): its row stays marked. */
  protected readonly shown = signal<string | null>(null);
  /** The folder Add workspace… found without a workspace: the page says so and offers New workspace… for it. */
  protected readonly noWorkspace = signal<string | null>(null);

  /** The workspace whose page is open (req-602); a forgotten one falls back to the list. */
  protected readonly opened = computed<WorkspaceView | null>(() => {
    const id = this.nav.openId();
    const notes = this.ws.notes();
    // The notes folder that is no project has the same page, for its marks and its note folders.
    return id === null || !this.ws.enabled() ? null : ([...this.ws.workspaces(), ...(notes === null ? [] : [notes])].find((view) => view.id === id) ?? null);
  });

  constructor() {
    // Settings opens on the list the next time; a search hit or a section opens a workspace's page itself.
    inject(DestroyRef).onDestroy(() => this.nav.back());
  }

  protected colorOf(view: WorkspaceView): string {
    return view.color === '' ? DEFAULT_WORKSPACE_COLOR : view.color;
  }

  protected initialOf(name: string): string {
    return workspaceInitial(name);
  }

  /** *Add workspace…* (req-771): the service picks and opens; the page says what it found. */
  protected async add(): Promise<void> {
    this.shown.set(null);
    this.noWorkspace.set(null);
    const outcome = await this.ws.addWorkspace();
    switch (outcome.kind) {
      case 'listed':
      case 'added':
        this.shown.set(outcome.id);
        break;
      case 'no_workspace':
        this.noWorkspace.set(outcome.folder);
        break;
      case 'failed':
        await this.dialogs.message({ title: this.i18n.t('workspace.add'), message: outcome.error });
        break;
      case 'cancelled':
        break;
    }
  }

  protected newHere(folder: string): void {
    this.noWorkspace.set(null);
    this.ws.creatingFolder.set(folder);
    this.ws.creating.set(true);
  }

  protected async changeNewIn(): Promise<void> {
    const folder = await this.ws.pickFolder(this.i18n.t('workspace.settings.new_in'));
    if (folder !== null) {
      await this.ws.setNewWorkspacesIn(folder);
    }
  }

  /** The folder and its notes stay; only its place beside the projects goes. */
  protected async removeNotes(): Promise<void> {
    const refusal = await this.ws.setNotesFolder(null);
    if (refusal !== null) {
      await this.dialogs.message({ title: this.i18n.t('workspace.notes.title'), message: refusal });
    }
  }

  private keepDays(days: number): void {
    const history = this.settings.draft()?.vault.history;
    if (history && days >= 1) {
      this.settings.patchVault({ history: { ...history, keepDays: Math.min(365, days) } });
    }
  }
}
