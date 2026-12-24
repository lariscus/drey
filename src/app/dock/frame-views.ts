import { FRAME_VIEWS_BEFORE } from './frame-migration';

const KEY = 'drey.views.framed';
const NOTES = 'notes';

/**
 * The views that stand on the frame: Notes, and every plugin view whose layout says so (`ViewPresetLayout.frame`).
 * A plugin registers its views a moment after the stored layout of the last view is read, so the list is kept from
 * one start to the next: that layout is read by the frame's rule before its plugin is there.
 */
export class FrameViews {
  private readonly ids: Set<string>;
  /** The panels each view on the frame opens, as it says this session: its plugin registers its views before its panels. */
  private readonly opened = new Map<string, readonly string[]>();

  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'>) {
    this.ids = new Set(this.read());
  }

  has(view: string): boolean {
    return view === NOTES || this.ids.has(view);
  }

  /** True for a panel that a view on the frame opens itself. */
  opens(panel: string): boolean {
    return [...this.opened.values()].some((panels) => panels.includes(panel));
  }

  /** What a view says of itself when it is registered: whether it stands on the frame, and which panels it opens. */
  declare(view: string, onFrame: boolean, opens: readonly string[] = []): void {
    this.opened.set(view, onFrame ? opens : []);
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
