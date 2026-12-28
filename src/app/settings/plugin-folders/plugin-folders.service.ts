// i18n: catalog
import { Injectable, Injector, afterNextRender, inject, signal } from '@angular/core';
import type { PackageFinding, PackageReason } from '../../../../shared/agent-plugins';
import type { ToolApprovalMode } from '../../../../shared/app-config';
import type { AgentPluginAgreed, AgentPluginLook, AgentPluginView } from '../../../../shared/ipc/agent-plugins';
import type { MessageKey } from '../../../../shared/i18n';
import { visibleLine } from '../../../../shared/visible-text';
import { I18nService } from '../../i18n';

/** What stands in place of the Assistant's page. What he reads stays as it is until he answers. */
export type FolderPage =
  | { readonly kind: 'add'; readonly look: AgentPluginLook }
  | { readonly kind: 'changes'; readonly agreed: AgentPluginAgreed; readonly look: AgentPluginLook }
  | { readonly kind: 'skill'; readonly agreed: AgentPluginAgreed; readonly path: string };

export const PLUGIN_FOLDERS_SECTION = 'plugin-folders';

const REASONS: Readonly<Record<PackageReason, MessageKey>> = {
  missing: 'settings.folders.reason.missing',
  unreadable: 'settings.folders.reason.unreadable',
  form: 'settings.folders.reason.form',
  version: 'settings.folders.reason.version',
  transport: 'settings.folders.reason.transport',
  outside: 'settings.folders.reason.outside',
  'no-description': 'settings.folders.reason.no_description',
  'too-long': 'settings.folders.reason.too_long',
  'hidden-signs': 'settings.folders.reason.hidden_signs',
  renamed: 'settings.folders.reason.renamed',
  'unknown-field': 'settings.folders.reason.unknown_field',
  'not-run': 'settings.folders.reason.not_run',
};

/** The plugin folders he connected (ADR-0204), and which page of them Settings, Assistant shows. */
@Injectable({ providedIn: 'root' })
export class PluginFolders {
  private readonly i18n = inject(I18nService);
  private readonly injector = inject(Injector);

  readonly views = signal<readonly AgentPluginView[]>([]);
  readonly read = signal(false);
  readonly page = signal<FolderPage | null>(null);
  /** Why the last press came to nothing. */
  readonly fault = signal('');
  readonly unfolded = signal<ReadonlySet<string>>(new Set());

  constructor() {
    window.dreyApi?.onAgentPluginsChanged?.(() => void this.load());
  }

  async load(): Promise<void> {
    try {
      this.views.set((await window.dreyApi?.listAgentPlugins?.()) ?? []);
      this.read.set(true);
    } catch (error) {
      this.fail(error);
    }
  }

  /** What is in one: `1 skill, 2 servers`. */
  countOf({ agreed: { skills, servers } }: AgentPluginView): string {
    const counts = [
      ...(skills.length === 0 ? [] : [this.i18n.t('settings.folders.skills', { n: skills.length })]),
      ...(servers.length === 0 ? [] : [this.i18n.t('settings.folders.servers', { n: servers.length })]),
    ];
    return counts.length === 0 ? this.i18n.t('settings.folders.nothing') : new Intl.ListFormat(this.i18n.locale, { type: 'unit' }).format(counts);
  }

  reasonOf({ reason }: PackageFinding): string {
    return this.i18n.t(REASONS[reason]);
  }

  fold(name: string): void {
    this.unfolded.update((all) => new Set(all.has(name) ? [...all].filter((one) => one !== name) : [...all, name]));
  }

  open(page: FolderPage, from: EventTarget | null): void {
    this.fault.set('');
    this.page.set(page);
    this.scroll(from, () => 0);
  }

  back(from: EventTarget | null): void {
    this.fault.set('');
    this.page.set(null);
    this.scroll(from, (detail) => {
      const section = detail.querySelector(`[data-settings-section="${PLUGIN_FOLDERS_SECTION}"]`);
      return section === null ? 0 : section.getBoundingClientRect().top - detail.getBoundingClientRect().top + detail.scrollTop;
    });
  }

  async add(from: EventTarget | null): Promise<void> {
    await this.trying(async () => {
      const picked = await window.dreyApi?.pickAgentPlugin?.(this.i18n.t('settings.folders.pick'));
      if (picked?.kind === 'refused') {
        this.refuse(picked.finding);
      } else if (picked?.kind === 'look') {
        this.open({ kind: 'add', look: picked.look }, from);
      }
    });
  }

  /** His agreement to what the page shows. */
  async agree(page: Exclude<FolderPage, { kind: 'skill' }>, from: EventTarget | null): Promise<void> {
    await this.trying(async () => {
      const outcome = await window.dreyApi?.agreeToAgentPlugin?.(page.look.folder, page.look.seen);
      switch (outcome?.kind) {
        case 'done':
          await this.load();
          return this.back(from);
        case 'changed':
          this.open({ ...page, look: outcome.look }, from);
          return this.fault.set(this.i18n.t('settings.folders.changed_meanwhile'));
        case 'same-name':
          return this.fault.set(this.i18n.t('settings.folders.same_name', { name: visibleLine(page.look.content.title), folder: visibleLine(outcome.folder) }));
        case 'refused':
          return this.refuse(outcome.finding);
        case 'not-picked':
          return this.fault.set(this.i18n.t('settings.folders.pick_again'));
        default:
          return;
      }
    });
  }

  setEnabled(name: string, enabled: boolean): Promise<void> {
    return this.changing(() => window.dreyApi?.setAgentPluginEnabled?.(name, enabled));
  }

  setApproval(name: string, server: string, approval: ToolApprovalMode): Promise<void> {
    return this.changing(() => window.dreyApi?.setAgentPluginApproval?.(name, server, approval));
  }

  remove(name: string): Promise<void> {
    return this.changing(() => window.dreyApi?.removeAgentPlugin?.(name));
  }

  private async changing(work: () => Promise<void> | undefined): Promise<void> {
    await this.trying(async () => work());
    if (this.fault() !== '') {
      this.views.set([]); // drawn anew, so that the switch he pressed shows again what counts
    }
    await this.load();
  }

  private async trying(work: () => Promise<void> | undefined): Promise<void> {
    this.fault.set('');
    try {
      await work();
    } catch (error) {
      this.fail(error);
    }
  }

  private fail(error: unknown): void {
    this.fault.set(this.i18n.t('settings.folders.failed', { reason: error instanceof Error ? error.message : String(error) }));
  }

  private refuse(finding: PackageFinding): void {
    this.fault.set(this.i18n.t('settings.folders.refused', { at: visibleLine(finding.at), reason: this.reasonOf(finding) }));
  }

  /** The Settings page that holds `from` stands at `top` once the other page is drawn. */
  private scroll(from: EventTarget | null, top: (detail: Element) => number): void {
    const detail = from instanceof Element ? from.closest('.detail') : null;
    if (detail !== null) {
      afterNextRender(() => detail.scrollTo({ top: top(detail) }), { injector: this.injector });
    }
  }
}
