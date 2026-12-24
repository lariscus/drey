import { refuseTaken } from '../../../shared/taken-id';
import { warnInLog } from '../services/log.service';
import { Injectable } from '@angular/core';
import type { ComposerContext, SlashItem, SlashSection, SlashSource, Unsubscribe } from '../../../shared/plugin-api/renderer';

const DEFAULT_ORDER = 100;

/**
 * How long the `/` menu waits for its sources before it opens with those that answered. A source still working is
 * not dropped: when it answers, `onLate` hands over the whole list with it added.
 */
export const SLASH_FIRST_LIST_MS = 150;

/**
 * The sources of the composer's `/` menu (ADR-0133). Plugins register here
 * (`api.conversations.registerSlashSource`); the composer reads them per conversation. An id registers once: a later
 * registration of a taken id is refused and logged, the earlier one stays. A row's `run` does nothing once its source
 * is unregistered, so a menu still open when its plugin is switched off cannot call into it.
 */
@Injectable({ providedIn: 'root' })
export class ComposerRegistryService {
  private readonly sources = new Map<string, SlashSource>();

  /** The ids of the slash sources registered now (the plugin-disable guard reads it). */
  sourceIds(): readonly string[] {
    return [...this.sources.keys()];
  }

  registerSlashSource(source: SlashSource): Unsubscribe {
    if (this.sources.has(source.id)) {
      return refuseTaken(warnInLog, 'slash source', source.id); // i18n-ignore: a log line's noun
    }
    this.sources.set(source.id, source);
    return () => {
      if (this.sources.get(source.id) === source) {
        this.sources.delete(source.id);
      }
    };
  }

  /**
   * The `/` menu for `query`: the sources that list rows, by order (then registration). Resolves once every source
   * has answered or after {@link SLASH_FIRST_LIST_MS}, with those that answered; each source that answers later is
   * handed over through `onLate` with the whole list so far. A source that fails is logged and lists none.
   */
  slash(query: string, context: ComposerContext, onLate?: (sections: readonly SlashSection[]) => void): Promise<readonly SlashSection[]> {
    const ordered = [...this.sources.values()]
      .map((source, index) => ({ source, index }))
      .sort((a, b) => (a.source.order ?? DEFAULT_ORDER) - (b.source.order ?? DEFAULT_ORDER) || a.index - b.index)
      .map((entry) => entry.source);
    const answered: (SlashSection | undefined)[] = ordered.map(() => undefined);
    const listed = (): readonly SlashSection[] => answered.filter((section): section is SlashSection => section !== undefined && section.items.length > 0);
    let first = true;
    let open: () => void = () => undefined;
    const opened = new Promise<void>((resolve) => (open = resolve));
    let left = ordered.length;
    ordered.forEach((source, index) => {
      void this.itemsOf(source, query, context).then((items) => {
        answered[index] = { source: source.id, label: source.label, items };
        left -= 1;
        if (!first) {
          onLate?.(listed());
        } else if (left === 0) {
          open();
        }
      });
    });
    if (left === 0) {
      open();
    }
    const timer = setTimeout(() => open(), SLASH_FIRST_LIST_MS);
    return opened.then(() => {
      clearTimeout(timer);
      first = false;
      return listed();
    });
  }

  /** One source's rows, their `run` guarded; none when it fails. */
  private async itemsOf(source: SlashSource, query: string, context: ComposerContext): Promise<readonly SlashItem[]> {
    try {
      const items = await Promise.resolve().then(() => source.items(query, context));
      return items.map((item) => {
        const run = item.run;
        return run === undefined ? item : { ...item, run: () => (this.sources.get(source.id) === source ? run.call(item) : undefined) };
      });
    } catch (error) {
      console.warn(`slash source "${source.id}" failed: ${error instanceof Error ? error.message : String(error)}`);
      return [];
    }
  }
}
