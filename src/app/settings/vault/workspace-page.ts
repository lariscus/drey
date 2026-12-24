// i18n: catalog
import { ChangeDetectionStrategy, Component, computed, inject, input, signal, type WritableSignal } from '@angular/core';
import type { WorkspacePatch, WorkspaceView } from '../../../../shared/ipc-api';
import { WORKSPACE_COLORS } from '../../../../packages/workspace/src/workspace';
import type { ForeignChange } from '../../../../packages/workspace/src/foreign-marks';
import { DEFAULT_CHATS_DIR } from '../../../../packages/workspace/src/chats-folder';
import { PIA_ACCESS_INITIAL, type PiaAccess, type PiaAccessState, type PiaChange } from '../../../../packages/workspace/src/pia-access';
import { DEFAULT_WORKSPACE_COLOR, WorkspaceService, workspaceInitial, piaRuleKeyFor } from '../../workspace';
import { SettingsService } from '../../services/settings.service';
import { EmojiPickerService } from '../../emoji-picker/emoji-picker.service';
import { Icon } from '../../icons/icon';
import { I18nPipe, I18nService } from '../../i18n';
import { SettingsCard, SettingsRow } from '../settings-card/settings-card';
import { SettingsPane } from '../settings-pane/settings-pane';
import { WorkspacePluginCards } from './workspace-plugin-cards';
import { WorkspaceAccess } from './workspace-access';
import { WorkspaceForeign } from './workspace-foreign';
import { WorkspaceSettingsNav } from './workspace-settings-nav';
import { WorkspaceSources } from './workspace-sources';

/** The four folders a workspace keeps in its main folder, as its page shows them. */
interface NoteFolders {
  readonly templates: string;
  readonly prompts: string;
  readonly chats: string;
  readonly daily: string;
}

/**
 * One workspace's page in Settings → Workspace (req-602, board
 * `workspace-settings-2.html`): reached from the list, the same for the
 * active workspace and the others, so a workspace is set up without
 * switching to it. Every write goes into that workspace's definition, except
 * the link fallbacks, which stay this device's (`vault.linkFallbackVaults`).
 */
@Component({
  selector: 'app-workspace-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, I18nPipe, SettingsCard, SettingsPane, SettingsRow, WorkspacePluginCards, WorkspaceAccess, WorkspaceForeign, WorkspaceSources],
  templateUrl: './workspace-page.html',
  styles: `
    .ws-page-title { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; }
    .ws-back { margin-left: -34px; }
    .ws-chip { display: inline-flex; flex: none; align-items: center; justify-content: center; width: 22px; height: 22px; border-radius: var(--radius-control); color: var(--accent-contrast); font-size: var(--fs-text); font-weight: 600; line-height: 1; }
    .ws-chip-icon { color: inherit; font-size: var(--fs-title); }
    .ws-page-end { display: flex; gap: var(--space-2); margin-left: auto; }
    .ws-open { height: 28px; padding: 0 var(--space-3); border: 0; border-radius: var(--radius-control); background: var(--fill); color: var(--text-heading); font-family: var(--font-sans); font-size: var(--fs-text); font-weight: 400; cursor: pointer; }
    .ws-open:hover:not(:disabled) { background: var(--hover-bg-strong); }
    .ws-tag { display: inline-flex; align-items: center; height: 22px; padding: 0 var(--space-2); border-radius: var(--radius-chip); background: var(--fill); color: var(--text-4); font-size: var(--fs-text); font-weight: 400; }
    .ws-swatches { display: flex; flex-wrap: wrap; gap: var(--space-2); }
    .ws-swatch { width: 20px; height: 20px; padding: 0; border: 0; border-radius: var(--radius-control); cursor: pointer; }
    .ws-swatch.on { box-shadow: 0 0 0 2px var(--surface-chrome), 0 0 0 4px var(--text-primary); }
    .ws-purpose { min-height: 66px; resize: vertical; font-family: var(--font-sans); font-size: var(--fs-text); }
    .ws-icon-pick { width: 28px; height: 28px; padding: 0; border: 0; border-radius: var(--radius-control); background: var(--bg-input); font-size: var(--fs-text); cursor: pointer; }
    .ws-icon-pick .glyph { display: inline-block; transform: scale(1.25); }
    .ws-problem { color: var(--status-modified); }
    :is(input, textarea, select, button):disabled { opacity: 0.5; }
  `,
})
export class WorkspacePage {
  readonly workspace = input.required<WorkspaceView>();

  protected readonly ws = inject(WorkspaceService);
  protected readonly nav = inject(WorkspaceSettingsNav);
  private readonly settings = inject(SettingsService);
  private readonly emoji = inject(EmojiPickerService);
  private readonly i18n = inject(I18nService);
  protected readonly colors = WORKSPACE_COLORS;

  /** Pia's access (req-814) as the workspace holds it. */
  protected readonly piaNow = computed<PiaAccess>(() => this.workspace().pia ?? PIA_ACCESS_INITIAL);
  /** Why *Add folder…* on Pia's access placed nothing. */
  protected readonly piaNotice = signal<string | null>(null);

  constructor() {
    // This device's note folders may have changed since the state was read (req-602).
    void this.ws.refresh();
  }

  /**
   * The folders this workspace reads: its own keys, else this device's (req-600). The device's
   * come with the workspace state; from an older main the open draft holds them for the active one.
   */
  protected readonly folders = computed<NoteFolders>(() => {
    const view = this.workspace();
    const device = this.ws.state().deviceNoteFolders;
    const draft = this.settings.draft();
    return {
      templates: view.noteFolders.templates ?? device?.templates ?? draft?.templates.dir ?? '',
      prompts: view.noteFolders.prompts ?? device?.prompts ?? draft?.templates.promptsDir ?? '',
      chats: view.chats ?? DEFAULT_CHATS_DIR,
      daily: view.noteFolders.daily ?? device?.daily ?? draft?.daily.dir ?? '',
    };
  });

  /** The sources a link may fall back to (req-602, 4A): this workspace's folders on this device. */
  protected readonly linkSources = computed(() => this.workspace().sources.filter((source) => source.exists));
  protected readonly fallbacks = computed(() => this.settings.draft()?.vault.linkFallbackVaults ?? []);

  protected colorOf(view: WorkspaceView): string {
    return view.color === '' ? DEFAULT_WORKSPACE_COLOR : view.color;
  }

  protected initialOf(name: string): string {
    return workspaceInitial(name);
  }

  protected rename(name: string): void {
    if (name.trim() !== '') {
      void this.ws.update(this.workspace().id, { name: name.trim() });
    }
  }

  protected pickIcon(event: MouseEvent): void {
    const id = this.workspace().id;
    this.emoji.openFor(event.currentTarget as HTMLElement, (glyph) => void this.ws.update(id, { icon: glyph }));
  }

  /**
   * A note folder edited here (req-600): written into this workspace's definition (an empty field
   * removes the key); the active workspace's is then read back as main lays it over the config.
   */
  protected async setNoteFolder(patch: Pick<WorkspacePatch, 'dailyFolder' | 'templatesFolder' | 'promptsFolder'>): Promise<void> {
    const view = this.workspace();
    await this.ws.update(view.id, patch);
    if (view.active) {
      await this.settings.adoptNoteFolders();
    }
  }

  /** The deny list's added patterns (req-676), one per line; the parser reports a line that is not a pattern. */
  protected readonly denyText = computed(() => (this.workspace().deny ?? []).join('\n'));

  protected setDeny(text: string): void {
    void this.ws.update(this.workspace().id, { deny: text.split(/\r?\n/) });
  }

  /** A change on the card *Pia's access* (req-814), written into this workspace's definition. */
  protected async setPia(change: PiaChange): Promise<void> {
    this.piaNotice.set(null);
    await this.ws.update(this.workspace().id, { piaChange: change });
  }

  /**
   * *Add folder…* under one list of Pia's access: the folder picker, then the folder's rule with the state of
   * that list — `open` under *Released*, `none` under *Excluded*. A source's own root (req-820: a key without a
   * slash*) is the source's rule; a folder inside one is a rule on the single folder.
   */
  protected async addPiaFolder(state: PiaAccessState): Promise<void> {
    const key = await this.pickedKey(this.piaNotice);
    if (key !== null) {
      await this.setPia({ op: 'set', list: key.includes('/') ? 'folders' : 'sources', key, state });
    }
  }

  /** The folder he picks, as the workspace's lists name it; null, with the reason in `notice`, when they cannot. */
  private async pickedKey(notice: WritableSignal<string | null>): Promise<string | null> {
    notice.set(null);
    const picked = await this.ws.pickFolder(this.i18n.t('workspace.pia.add_title'));
    const key = picked === null ? null : piaRuleKeyFor(picked, this.workspace().sources);
    if (picked !== null && key === null) {
      notice.set(this.i18n.t('workspace.pia.outside'));
    }
    return key;
  }

  /** Why *Add folder…* on the folders with text from others placed nothing. */
  protected readonly foreignNotice = signal<string | null>(null);

  protected async setForeign(foreignChange: ForeignChange): Promise<void> {
    this.foreignNotice.set(null);
    await this.ws.update(this.workspace().id, { foreignChange });
  }

  protected async addForeignFolder(): Promise<void> {
    const key = await this.pickedKey(this.foreignNotice);
    if (key !== null) {
      await this.setForeign({ key, on: true });
    }
  }

  protected onLinkFallbackChange(vaultId: string, on: boolean): void {
    const without = this.fallbacks().filter((id) => id !== vaultId);
    this.settings.patchVault({ linkFallbackVaults: on ? [...without, vaultId] : without });
  }
}
