/**
 * Ends a program that takes more memory than it may. V8 holds only its own heap to a limit; what a file unpacks to lies
 * outside of it, in buffers, and while it is unpacked no timer runs. So each new buffer is asked for here: before a
 * large one is made, and again after every few megabytes of small ones. What is unpacked by Node itself runs beside the
 * program, and a timer sees that.
 */
const MEGABYTE = 1024 * 1024;
const LOOK_AFTER = 8 * MEGABYTE;
const LOOK_MS = 50;

const BUFFERS = ['Uint8Array', 'Uint8ClampedArray', 'Int8Array', 'Uint16Array', 'Int16Array', 'Uint32Array', 'Int32Array', 'Float32Array', 'Float64Array'] as const;

/** How many bytes a call of the constructor makes; a view on a buffer that is there makes none. */
function bytesOf(from: unknown, each: number): number {
  if (typeof from === 'number') {
    return from * each;
  }
  const length = from instanceof ArrayBuffer ? 0 : (from as { readonly length?: unknown } | null | undefined)?.length;
  return typeof length === 'number' ? length * each : 0;
}

export function watchMemory(megabytes: number, giveUp: () => never): void {
  const most = megabytes * MEGABYTE;
  let since = 0;
  const take = (bytes: number): void => {
    since += bytes;
    if (since >= LOOK_AFTER) {
      since = 0;
      // A new buffer counts for the system only once it is written to, so it is added.
      if (process.memoryUsage.rss() + bytes > most) {
        giveUp();
      }
    }
  };
  for (const name of BUFFERS) {
    const real = globalThis[name] as unknown as new (...args: unknown[]) => object;
    const each = (real as unknown as { readonly BYTES_PER_ELEMENT: number }).BYTES_PER_ELEMENT;
    const watched: typeof real = new Proxy(real, {
      construct: (target, args: unknown[], asked) => {
        take(bytesOf(args[0], each));
        return Reflect.construct(target, args, asked === watched ? target : asked) as object;
      },
    });
    Object.defineProperty(globalThis, name, { value: watched, writable: true, configurable: true });
  }
  setInterval(() => take(LOOK_AFTER), LOOK_MS);
}
