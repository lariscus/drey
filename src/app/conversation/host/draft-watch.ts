/**
 * Tells the drafts what happens to the conversations (D-293): a turn runs in one, it is over, a chat without an id got
 * one, a new chat is on screen, the thread on screen changed. It reads the target controller only, and hears it before
 * the panel does, so the composer finds each word where it belongs.
 */
import { holderOf, isNewKey, openingOf } from './draft-key';
import type { DraftStore } from './drafts';
import { conversationKeyOn, homeOf } from './place';
import type { TargetController } from './targets';

export class DraftWatch {
  /** The conversations a turn may run in. */
  private readonly running = new Set<string>();
  /** The keys whose draft may be written, so one that becomes that is written once. */
  private readonly news = new Set<string>();
  private shown = '';
  private readonly off: () => void;

  constructor(
    private readonly targets: TargetController,
    private readonly drafts: DraftStore,
  ) {
    drafts.unlessSent((key) => this.mayStay(key));
    this.off = targets.subscribe(() => this.follow());
  }

  destroy(): void {
    this.off();
  }

  private mayStay(key: string): boolean {
    return this.targets.opened(openingOf(key))?.mayStay === true;
  }

  private follow(): void {
    const { targets, drafts } = this;
    const key = conversationKeyOn(targets);
    if (targets.chat().unclear && !isNewKey(key)) {
      drafts.keepInMemory(key);
    }
    if (targets.busyOn(holderOf(key))) {
      this.hold(key);
    }
    [key, ...this.running, ...drafts.newKeys()].forEach((one) => this.unclear(one));
    drafts.newKeys().forEach((one) => this.bringHome(one));
    for (const one of [...this.running].filter((held) => !targets.busyOn(holderOf(held)))) {
      this.running.delete(one);
      drafts.release(one);
    }
    if (this.mayStay(key) && !this.running.has(key)) {
      drafts.takeUnsent(key);
    }
    // Another chat on screen, or its thread grew without this window's turn (the phone's): what is known may be old.
    const shown = `${key}|${targets.thread()?.messages.length ?? 0}`;
    if (shown !== this.shown && !this.running.has(key)) {
      this.shown = shown;
      drafts.recheck(key);
    }
  }

  /** The opening `key` got its chat only after a turn nobody knows of: that chat's draft stays off the disk. */
  private unclear(key: string): void {
    const home = homeOf(this.targets, key);
    if (home !== key && this.targets.opened(openingOf(key))?.unclear === true) {
      this.drafts.keepInMemory(home);
    }
  }

  /** The words of an opening go to its chat once that is known; the turn that made it may still run. */
  private bringHome(key: string): void {
    const home = homeOf(this.targets, key);
    if (home !== key) {
      if (this.running.has(key)) {
        this.hold(home);
      }
      this.drafts.move(key, home);
    } else if (!this.mayStay(key)) {
      this.news.delete(key);
    } else if (!this.news.has(key)) {
      this.news.add(key);
      this.drafts.recheck(key);
    }
  }

  private hold(key: string): void {
    if (!this.running.has(key)) {
      this.running.add(key);
      this.drafts.hold(key);
    }
  }
}
