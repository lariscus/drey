/**
 * req-945 B1 (SDK 1.172): the parts of the base composer a conversation keeps itself (`ConversationComposer`):
 * its attach rows before the plugins', files
 * pasted or dropped onto the input handed to it, and its chips followed while it is on screen. Pia keeps none: for a
 * target without `composer` every function here does nothing.
 */
import type { ConversationComposer } from '../../../../shared/plugin-api/renderer';
import type { AttachSection } from './attach-menu';

/** The conversation's own attach rows, each run told where the menu stood; none without a composer of its own. `hold`: while a row's run lasts. */
export function sideSections(side: ConversationComposer | null, place: { readonly anchor: HTMLElement; readonly above: HTMLElement }, hold: () => () => void): readonly AttachSection[] {
  return (side?.attachSections?.() ?? []).map((section) => ({
    id: section.id,
    label: section.label,
    entries: section.entries.map((entry) => ({
      id: entry.id,
      icon: entry.icon,
      label: entry.label,
      ...(entry.detail === undefined ? {} : { detail: entry.detail }),
      ...(entry.shortcut === undefined ? {} : { shortcut: entry.shortcut }),
      run: () => {
        const release = hold();
        void Promise.resolve(entry.run(place)).then(release, release);
      },
    })),
  }));
}

/**
 * Files pasted or dropped onto the input go to the conversation that stages them (the Assistant's paste/drop
 * staging); true when it took them, so the editor does not also insert their content. Without one: false, as before.
 */
export function stageFromEvent(side: ConversationComposer | null, event: DragEvent | ClipboardEvent): boolean {
  if (side?.stage === undefined) {
    return false;
  }
  const files = 'dataTransfer' in event ? event.dataTransfer?.files : (event as ClipboardEvent).clipboardData?.files;
  if (files === undefined || files === null || files.length === 0) {
    return false;
  }
  side.stage(Array.from(files));
  return true;
}

/** Follows the chips of the conversation on screen: `follow` re-subscribes when another one is on screen. */
export class SideWatch {
  private watched: ConversationComposer | null = null;
  private off: (() => void) | null = null;

  constructor(private readonly changed: () => void) {}

  follow(side: ConversationComposer | null): void {
    if (side === this.watched) {
      return;
    }
    this.off?.();
    this.watched = side;
    this.off = side?.onChange?.(this.changed) ?? null;
  }

  destroy(): void {
    this.off?.();
    this.off = null;
    this.watched = null;
  }
}
