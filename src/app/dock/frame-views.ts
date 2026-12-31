import type { ViewLayoutDescription } from '../views';
import { FRAME_VIEWS_BEFORE } from './frame-migration';
import { FRAME_LAYOUT, frameLists, ownPanels, type RegionLists } from './preset-description';

const KEY = 'drey.views.framed';
const NOTES = 'notes';

/**
 * The views that stand on the frame: Notes, and every plugin view whose layout says so (`ViewPresetLayout.frame`).
 * A plugin registers its views a moment after the stored layout of the last view is read, so the list is kept from
 * one start to the next: that layout is read by the frame's rule before its plugin is there. What a view names is
 * known as it says it this session: its plugin registers its views before its panels.
 */
export class FrameViews {
  private readonly ids: Set<string>;
  private readonly declared = new Map<string, { readonly own: ReadonlySet<string>; readonly lists: RegionLists | undefined }>();
  private readonly notes = { own: ownPanels(FRAME_LAYOUT), lists: frameLists(FRAME_LAYOUT) };

  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'>) {
    this.ids = new Set(this.read());
  }

  has(view: string): boolean {
    return view === NOTES || this.ids.has(view);
  }

  /** The panels a view names for itself: they have an icon in its strips. A view of the user's own has those of Notes. */
  own(view: string): ReadonlySet<string> {
    return (this.declared.get(view) ?? this.notes).own;
  }

  /** The strips of a view on the frame, in their order. */
  lists(view: string): RegionLists | undefined {
    return this.declared.get(view)?.lists ?? this.notes.lists;
  }

  /** What a view says of itself when it is registered. */
  declare(view: string, layout: ViewLayoutDescription): void {
    const lists = frameLists(layout);
    const onFrame = lists !== undefined;
    this.declared.set(view, { own: ownPanels(layout), lists });
    if (this.ids.has(view) === onFrame) {
      return;
    }
    if (onFrame) {
      this.ids.add(view);
    } else {
      this.ids.delete(view);
    }
    try {
      this.storage.setItem(KEY, JSON.stringify([...this.ids]));
    } catch {
      // Not stored: the views say it again at the next start.
    }
  }

  private read(): readonly string[] {
    try {
      const stored: unknown = JSON.parse(this.storage.getItem(KEY) ?? 'null');
      return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : FRAME_VIEWS_BEFORE;
    } catch {
      return FRAME_VIEWS_BEFORE;
    }
  }
}
