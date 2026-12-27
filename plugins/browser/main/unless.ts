/** `work`, or the reason of `signal` as soon as there is one. What `work` comes to after that is nobody's any more. */
export function unless<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  work.catch(() => undefined);
  return new Promise((resolve, reject) => {
    const cut = (): void => reject(signal.reason as Error);
    if (signal.aborted) {
      cut();
      return;
    }
    signal.addEventListener('abort', cut, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', cut));
  });
}
