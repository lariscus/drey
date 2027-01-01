/** What the watch needs of a window's `WebContents`. */
export interface WatchedWindow {
  readonly id: number;
  once(event: 'destroyed', listener: () => void): unknown;
  /** The window shows another page or the same one anew; not for a link inside the page, nor for a frame. */
  on(event: 'did-navigate', listener: () => void): unknown;
  on(event: 'render-process-gone', listener: () => void): unknown;
}

/**
 * Tells when the page that started terminals is gone: the window closed, its page crashed, or it loaded anew (a
 * workspace switch reloads the same window, whose id stays). What becomes of its shells is `LeavingPage`'s to say.
 * `closed`: the window itself is gone.
 */
export class WindowWatch {
  private readonly watched = new Set<number>();

  constructor(private readonly left: (windowId: number, closed: boolean) => void) {}

  get ids(): readonly number[] {
    return [...this.watched];
  }

  add(window: WatchedWindow): void {
    const { id } = window;
    if (this.watched.has(id)) {
      return;
    }
    this.watched.add(id);
    window.once('destroyed', () => {
      this.watched.delete(id);
      this.left(id, true);
    });
    window.on('render-process-gone', () => this.left(id, false));
    window.on('did-navigate', () => this.left(id, false));
  }
}
