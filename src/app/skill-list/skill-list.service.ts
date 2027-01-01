import { Injectable, computed, inject, signal } from '@angular/core';
import type { SkillPlace, SkillUsers, SkillView } from '../../../shared/ipc/skills';
import { I18nService } from '../i18n';
import { KeybindingService } from '../keybindings';
import { EditorService } from '../services/editor.service';
import { ToastService } from '../states';

/** The Assistant's command that opens a new chat with the beginning of a request for a skill. */
export const NEW_SKILL_COMMAND = 'assistant.newSkill';

/** One name for a skill among those of all vaults. */
export const skillKey = ({ vaultId, path }: SkillPlace): string => `${vaultId}/${path}`;

/** Every skill and prompt file in reach, as Settings lists them; read again when a file or what is kept about it changes. */
@Injectable({ providedIn: 'root' })
export class SkillListService {
  private readonly editor = inject(EditorService);
  private readonly toasts = inject(ToastService);
  private readonly i18n = inject(I18nService);
  private readonly keys = inject(KeybindingService);
  private readonly all = signal<readonly SkillView[] | null>(null);
  private serial = 0;

  readonly skills = computed(() => this.all() ?? []);
  readonly read = computed(() => this.all() !== null);
  /** Who has a skill besides Pia, by its folder in small letters; null: no plugin says so. */
  readonly users = signal<SkillUsers | null>(null);

  constructor() {
    // For as long as the window lives, as this service does; without a list on screen nothing is read.
    window.dreyApi?.onSkillsChanged?.(() => void this.again());
    window.dreyApi?.onVaultChanged?.(() => void this.again());
    // Another Drey on the same folder tells nobody here what it changed.
    window.addEventListener('focus', () => void this.again());
  }

  /** Reads them; a slower earlier read never overwrites a later one, and a failed one leaves the list as it is. */
  async load(): Promise<void> {
    const serial = ++this.serial;
    const [read, users] = await Promise.all([window.dreyApi?.listSkills?.().catch(() => null), window.dreyApi?.skillUsers?.().catch(() => null)]);
    if (serial === this.serial && read) {
      this.all.set(read);
      this.users.set(users ?? null);
    }
  }

  async setByItself(at: SkillPlace, byItself: boolean): Promise<void> {
    try {
      await window.dreyApi?.setSkillByItself({ vaultId: at.vaultId, path: at.path }, byItself);
    } catch (error) {
      this.toasts.show({ text: this.i18n.t('settings.skills.by_itself.failed', { reason: error instanceof Error ? error.message : String(error) }), kind: 'error' });
    }
    await this.load();
  }

  open(at: SkillPlace): void {
    void this.editor.openFile(at.path, at.vaultId);
  }

  canCreate(): boolean {
    this.keys.all();
    return this.keys.has(NEW_SKILL_COMMAND);
  }

  create(): void {
    this.keys.run(NEW_SKILL_COMMAND);
  }

  private again(): Promise<void> {
    return this.read() ? this.load() : Promise.resolve();
  }
}
