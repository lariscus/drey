/** The result of `work`, unless it takes longer than `ms` or is stopped before. */
export function soon<T>(work: Promise<T>, ms: number | null, signal: AbortSignal): Promise<T | 'late' | 'stopped'> {
  return new Promise((resolve) => {
    const late = ms === null ? undefined : setTimeout(() => give('late'), ms);
    const stop = (): void => give('stopped');
    const give = (result: T | 'late' | 'stopped'): void => {
      clearTimeout(late);
      signal.removeEventListener('abort', stop);
      resolve(result);
    };
    signal.addEventListener('abort', stop, { once: true });
    if (signal.aborted) {
      stop();
    }
    void work.then(give);
  });
}
