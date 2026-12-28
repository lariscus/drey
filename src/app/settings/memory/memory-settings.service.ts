// i18n: catalog
import { Injectable, Injector, afterNextRender, computed, inject, signal } from '@angular/core';
import type { MessageKey } from '../../../../shared/i18n';
import type { MemoryPageLine, MemoryPagePart, MemoryPageReply } from '../../../../shared/ipc/memory';
import { I18nService } from '../../i18n';

export const MEMORY_SECTION = 'memory';

const REFUSED: Readonly<Record<Extract<MemoryPageReply, { ok: false }>['why'], MessageKey>> = {
  gone: 'settings.memory.refused.gone',
  unreadable: 'settings.memory.refused.unreadable',
  full: 'settings.memory.refused.full',
  empty: 'settings.memory.refused.empty',
  long: 'settings.memory.refused.long',
};

/** What Pia remembers (ADR-0208), and whether its page stands in place of the Assistant's. */
@Injectable({ providedIn: 'root' })
export class MemorySettings {
  private readonly i18n = inject(I18nService);
  private readonly injector = inject(Injector);

  readonly parts = signal<readonly MemoryPagePart[]>([]);
  readonly page = signal(false);
  /** Why the last press came to nothing. */
  readonly fault = signal('');

  constructor() {
    window.dreyApi?.onMemoryChanged?.(() => void this.load());
  }

  async load(): Promise<void> {
    try {
      this.parts.set((await window.dreyApi?.listMemory?.()) ?? []);
    } catch (error) {
      this.fail(error);
    }
  }

  nameOf({ about, name }: MemoryPagePart): string {
    return about === 'owner' ? this.i18n.t('settings.memory.owner') : this.i18n.t('settings.memory.project', { name });
  }

  /** How much there is about him and, where a project is in front, about it. */
  readonly counts = computed(() => {
    const of = (about: MemoryPagePart['about']): MemoryPagePart | undefined => this.parts().find((part) => part.about === about);
    const owner = of('owner')?.lines.length ?? 0;
    const project = of('project');
    return project === undefined ? this.i18n.t('settings.memory.counts_owner', { owner }) : this.i18n.t('settings.memory.counts', { owner, project: project.lines.length, name: project.name });
  });

  open(from: EventTarget | null): void {
    this.fault.set('');
    this.page.set(true);
    this.scroll(from, null);
  }

  back(from: EventTarget | null): void {
    this.fault.set('');
    this.page.set(false);
    this.scroll(from, `[data-settings-section="${MEMORY_SECTION}"]`);
  }

  change(line: MemoryPageLine, words: { readonly title?: string; readonly text: string }): Promise<boolean> {
    return this.trying(() => window.dreyApi?.changeMemory?.(refOf(line), words));
  }

  remove(line: MemoryPageLine): Promise<boolean> {
    return this.trying(() => window.dreyApi?.deleteMemory?.(refOf(line)));
  }

  restore(line: MemoryPageLine): Promise<boolean> {
    return this.trying(() => window.dreyApi?.restoreMemory?.(refOf(line)));
  }

  private async trying(work: () => Promise<MemoryPageReply> | undefined): Promise<boolean> {
    this.fault.set('');
    let done = false;
    try {
      const reply = await work();
      done = reply?.ok === true;
      if (reply?.ok === false) {
        this.fault.set(this.i18n.t(REFUSED[reply.why]));
      }
    } catch (error) {
      this.fail(error);
    }
    await this.load();
    return done;
  }

  private fail(error: unknown): void {
    this.fault.set(this.i18n.t('settings.memory.failed', { reason: error instanceof Error ? error.message : String(error) }));
  }

  /** The Settings page that holds `from` stands at `target` once the other page is drawn; the first part means its top. */
  private scroll(from: EventTarget | null, target: string | null): void {
    const detail = from instanceof Element ? from.closest('.detail') : null;
    if (detail !== null) {
      afterNextRender(
        () => {
          const section = target === null ? null : detail.querySelector(target);
          detail.scrollTo({ top: section === null ? 0 : section.getBoundingClientRect().top - detail.getBoundingClientRect().top + detail.scrollTop });
        },
        { injector: this.injector },
      );
    }
  }
}

const refOf = ({ id, about, private: hidden }: MemoryPageLine) => ({ id, about, private: hidden });
