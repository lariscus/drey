/**
 * The owner in a page inside this one. The browser tells Drey of no press there, but this page sees two things of it:
 * the focus goes into the frame, and for some seconds the browser counts this page as used, though nothing was pressed in it.
 */
/**
 * `focus`: into a frame, which a script of the page can do too. `press`: somebody pressed there. `counted`: only the
 * browser counts the page as used, which it also does when the program loads another page in its place.
 */
export type FrameUse = 'focus' | 'press' | 'counted';
interface Hearing {
  tell: ((how: FrameUse) => void) | null;
  isPressed(): boolean;
}
const world = globalThis as { dreyFrameUse?: Hearing };

/** The browser counts a press for five seconds. */
const COUNTS_MS = 5500;
const LOOK_MS = 250;
/** What makes it count in this page itself. Letters do too, also those the Assistant puts in, and they come without a key. */
const HERE = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'touchend', 'keydown', 'beforeinput'];

const isFrame = (target: Element | null): boolean => target !== null && Element.prototype.matches.call(target, 'iframe, frame, object, embed');
const focused = (): Element | null => Object.getOwnPropertyDescriptor(Document.prototype, 'activeElement')?.get?.call(document) as Element | null;

function hearing(): Hearing {
  if (Object.hasOwn(world, 'dreyFrameUse')) {
    return world.dreyFrameUse!;
  }
  /** The last press or letter in this page itself; before this script came there can have been one. */
  let pressedHere = Date.now();
  const heard: Hearing = { tell: null, isPressed: () => navigator.userActivation.isActive && Date.now() - pressedHere > COUNTS_MS };
  world.dreyFrameUse = heard;
  const say = (how: FrameUse): void => {
    heard.tell?.(how);
    heard.tell = null;
    pressedHere = Date.now();
  };
  HERE.forEach((type) => addEventListener(type, (event) => event.isTrusted && (pressedHere = Date.now()), { capture: true }));
  addEventListener('blur', (event) => event.isTrusted && event.target === window && isFrame(focused()) && say(heard.isPressed() ? 'press' : 'focus'), { capture: true });
  setInterval(() => heard.tell !== null && heard.isPressed() && say('counted'), LOOK_MS);
  return heard;
}

/** The next time he is in a frame; null where that is waited for already. The focus leaves a frame, else a second press there moves none. */
export function frameUse(): Promise<FrameUse> | null {
  const heard = hearing();
  const at = focused();
  if (heard.tell !== null) {
    return null;
  }
  if (isFrame(at)) {
    HTMLElement.prototype.blur.call(at);
  }
  return new Promise((resolve) => (heard.tell = resolve));
}
