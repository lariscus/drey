/**
 * Mounts a plugin panel's header part (its title, SDK 1.54, or its controls) into `host` and returns the
 * cleanup. A panel that can stand as a tab (req-853) has a header in two places -- its dock frame and its
 * tab -- and a plugin may hand the same element to both (the Assistant appends one kept element): when the
 * other place took it in the meantime, `host` is left empty and its cleanup must not run, or it would
 * take the part out of the place that shows it now.
 */
export function mountHeaderPart(
  mount: (el: HTMLElement) => () => void,
  host: HTMLElement,
  onError: (error: unknown) => void,
): () => void {
  let dispose: (() => void) | undefined;
  try {
    dispose = mount(host) ?? undefined;
  } catch (error) {
    onError(error);
  }
  const filled = host.childNodes.length > 0;
  return () => {
    if (filled && host.childNodes.length === 0) {
      return;
    }
    try {
      dispose?.();
    } catch {
      // A failing plugin dispose must not break the shell teardown.
    }
  };
}
