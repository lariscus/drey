/** Windows' own function for a part of the screen, as `Win+Shift+S` opens it. It puts the picture on the clipboard. */
export const CLIPPING_ADDRESS = 'ms-screenclip:';

const LOOK_EVERY_MS = 250;
/** The focus must stay this long on the slip: it also passes by while the function comes up. */
const STAYS_MS = 400;
/** The picture may reach the clipboard a little after the function has closed. */
const LATE_PICTURE_MS = 3_000;
/** Without a sign of the function after this long, it did not come. */
const NO_SIGN_MS = 10_000;
const LONGEST_MS = 120_000;

export interface ClippingPorts {
  /** Starts the function; rejects when the system has none. */
  readonly open: () => Promise<void>;
  /** The picture on the clipboard now, as PNG; null when there is none. Rejects when it cannot be read just now. */
  readonly picture: () => Promise<Buffer | null>;
  /** Whether the slip has the keyboard focus. */
  readonly focused: () => boolean;
  readonly wait: (ms: number) => Promise<void>;
}

/**
 * Takes one clipping with the system's function. The clipboard is only read: the function replaces what was on it,
 * as it always does, and a cancelled clipping leaves it alone. The function reports neither its end nor a
 * cancellation, so this watches for a new picture and for the focus coming back to the slip.
 */
export class Clipping {
  private stopped = false;

  constructor(private readonly ports: ClippingPorts) {}

  /** The slip is wanted now: the watch ends without a picture. */
  stop(): void {
    this.stopped = true;
  }

  /** The new picture as PNG, or null when none came. `back` runs once the slip can be shown again, maybe before the picture is there. */
  async take(back: () => void): Promise<Buffer | null> {
    // Not started when this cannot be read: a picture that was there before would pass for the new one.
    const before = await this.ports.picture();
    await this.ports.open();
    let left = false;
    let focusedFor = 0;
    let shown = false;
    for (let passed = 0; passed < LONGEST_MS && !this.stopped; passed += LOOK_EVERY_MS) {
      const picture = await this.ports.picture().catch(() => null);
      if (picture !== null && (before === null || !picture.equals(before))) {
        return picture;
      }
      const focused = this.ports.focused();
      left ||= !focused;
      focusedFor = left && focused ? focusedFor + LOOK_EVERY_MS : 0;
      if (!shown && focusedFor > STAYS_MS) {
        shown = true;
        back();
      }
      if (focusedFor > LATE_PICTURE_MS || (!left && passed > NO_SIGN_MS)) {
        return null;
      }
      await this.ports.wait(LOOK_EVERY_MS);
    }
    return null;
  }
}
