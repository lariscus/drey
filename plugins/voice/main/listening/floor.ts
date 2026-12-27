/** The window that listened or began a conversation last. Another one that does takes over, also between two of its sentences. */
export class Floor {
  private holder: number | null = null;

  /** `lost`: told the window that had it. */
  constructor(private readonly lost: (windowId: number) => void) {}

  take(windowId: number): void {
    const before = this.holder;
    this.holder = windowId;
    if (before !== null && before !== windowId) {
      this.lost(before);
    }
  }
}
