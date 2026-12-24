// i18n: catalog
import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { DiffDialogService } from '../../diff-view';
import { I18nPipe } from '../../i18n';
import { WorkspaceService } from '../../workspace';
import { SettingsCard, SettingsRow } from '../settings-card/settings-card';
import { DefaultPromptsRegistry, type DefaultPromptEntry } from './default-prompts-registry.service';

/**
 * Settings → Assistant's *Default prompts* card (req-847): one row per prompt
 * whose shipped default the owner can add to or replace, then *Profiles you edited*, one row per persona
 * copy he edited. Each row names where its text comes from and opens its file; only where Drey's default
 * moved on since he replaced it does the quiet line with *Show difference* appear. No row, no card.
 */
@Component({
  selector: 'app-settings-default-prompts',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, NgTemplateOutlet, SettingsCard, SettingsRow],
  templateUrl: './settings-default-prompts.html',
  styleUrl: './settings-default-prompts.css',
})
export class SettingsDefaultPrompts {
  private readonly registry = inject(DefaultPromptsRegistry);
  private readonly diff = inject(DiffDialogService);
  private readonly workspace = inject(WorkspaceService);
  private readonly entries = signal<readonly DefaultPromptEntry[]>([]);
  private serial = 0;

  readonly prompts = computed(() => this.entries().filter((entry) => entry.row.kind === 'prompt'));
  readonly profiles = computed(() => this.entries().filter((entry) => entry.row.kind === 'profile'));
  readonly shown = computed(() => this.entries().length > 0);

  constructor() {
    effect(() => {
      this.registry.version();
      this.workspace.active()?.id;
      void this.load();
    });
  }

  /** Reads every source again; a slower earlier read never overwrites a later one. */
  async load(): Promise<void> {
    const serial = ++this.serial;
    const entries = await this.registry.rows();
    if (serial === this.serial) {
      this.entries.set(entries);
    }
  }

  open(entry: DefaultPromptEntry): void {
    entry.row.open();
  }

  showDifference(entry: DefaultPromptEntry): void {
    const request = entry.row.difference;
    if (request !== undefined) {
      void this.diff.show(request);
    }
  }
}
