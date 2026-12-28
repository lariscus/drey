// i18n: catalog
import { Injectable, Injector, afterNextRender, computed, inject, signal } from '@angular/core';
import type { MessageKey } from '../../../../shared/i18n';
import type { MemoryPageLine, MemoryPagePart, MemorySettled, MemoryWaiting } from '../../../../shared/ipc/memory';
import { I18nService } from '../../i18n';

export const MEMORY_SECTION = 'memory';

const REFUSED: Readonly<Record<Exclude<Extract<MemorySettled, { ok: false }>['why'], 'other'>, MessageKey>> = {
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
  /** What waits for his word. */
  readonly waiting = signal<readonly MemoryWaiting[]>([]);
  /** The lines whose press is on its way. */
  readonly pressed = signal<readonly string[]>([]);
  readonly page = signal(false);
  /** Why the last press came to nothing. */
  readonly fault = signal('');

  constructor() {
    window.dreyApi?.onMemoryChanged?.(() => void this.load());
  }

  async load(): Promise<void> {
    const api = window.dreyApi;
    await Promise.all([this.read(() => api?.listMemory?.(), (parts) => this.parts.set(parts)), this.read(() => api?.waitingMemory?.(), (waiting) => this.waiting.set(waiting))]);
  }

  private async read<T>(list: () => Promise<readonly T[]> | undefined, show: (found: readonly T[]) => void): Promise<void> {
    try {
      show((await list()) ?? []);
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

  async settle(line: MemoryWaiting, keep: boolean): Promise<void> {
    const { kind, id, private: hidden, project } = line;
    const key = waitingKey(line);
    if (this.pressed().includes(key)) {
      return;
    }
    this.pressed.update((all) => [...all, key]);
    await this.trying(() => window.dreyApi?.settleMemory?.({ kind, id, private: hidden, project }, keep));
    this.pressed.update((all) => all.filter((one) => one !== key));
  }

  private async trying(work: () => Promise<MemorySettled> | undefined): Promise<boolean> {
    this.fault.set('');
    let done = false;
    try {
      const reply = await work();
      done = reply?.ok === true;
      if (reply?.ok === false) {
        this.fault.set(reply.why === 'other' ? this.i18n.t('settings.memory.failed', { reason: reply.reason }) : this.i18n.t(REFUSED[reply.why]));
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

const refOf = ({ id, about, private: hidden, project }: MemoryPageLine) => ({ id, about, private: hidden, project });
export const waitingKey = ({ kind, id, private: hidden, project }: MemoryWaiting): string => JSON.stringify([kind, project, hidden, id]);
