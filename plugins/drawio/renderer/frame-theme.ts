/** Whether the app currently wears a dark theme (its main surface is dark). */
export function appIsDark(): boolean {
  const color = getComputedStyle(document.documentElement).getPropertyValue('--bg-main').trim();
  const probe = document.createElement('span');
  probe.style.color = color;
  document.body.append(probe);
  const rgb = getComputedStyle(probe).color.match(/\d+(\.\d+)?/g);
  probe.remove();
  if (rgb === null || rgb.length < 3) {
    return true;
  }
  const [r, g, b] = rgb.map(Number);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! < 128;
}

/**
 * Keeps the editor frame in the app's theme. draw.io takes it only when it loads, so `redraw` loads it anew. Not while
 * the frame has the focus, where a label may be typed that nothing has reported yet: the window getting the focus back
 * asks again. While `redraw` answers false it is asked again by `retry`. The returned `stop` ends the watch.
 */
export function followTheme(view: HTMLIFrameElement, redraw: (dark: boolean) => boolean): { readonly retry: () => void; readonly stop: () => void } {
  let drawn = appIsDark();
  const retry = (): void => {
    const dark = appIsDark();
    if (dark !== drawn && document.activeElement !== view && redraw(dark)) {
      drawn = dark;
    }
  };
  const observer = new MutationObserver(retry);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-palette'] });
  window.addEventListener('focus', retry);
  const stop = (): void => {
    observer.disconnect();
    window.removeEventListener('focus', retry);
  };
  return { retry, stop };
}
