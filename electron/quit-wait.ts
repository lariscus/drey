/**
 * Holds the end of Drey until what must still happen is over. Electron waits for nobody at `will-quit`, so the first
 * one is held back, and Drey quits a second time once `before` is through. `before` has to end by itself.
 */
export class QuitWait {
  private state: 'open' | 'waiting' | 'over' = 'open';

  constructor(
    private readonly before: () => Promise<void>,
    private readonly quit: () => void,
  ) {}

  willQuit(event: { preventDefault(): void }): void {
    if (this.state === 'over') {
      return;
    }
    event.preventDefault();
    if (this.state === 'waiting') {
      return;
    }
    this.state = 'waiting';
    void this.before()
      .catch(() => undefined)
      .finally(() => {
        this.state = 'over';
        // Electron drops a quit asked for while it still tells of this one, and the promises settled then run inside that.
        setImmediate(this.quit);
      });
  }
}
