/**
 * Loads the print page of the PDF export with a bound on its web pictures.
 * `loadFile` resolves only when every subresource arrived, so a hung remote
 * picture would hold the export for good: after the bound the load is
 * stopped, and what did not arrive is named in its place.
 */
import { PICTURE_SETTLE } from '../shared/pdf-html';

/** How long the page may load, and then how long a picture may take to decode. */
const LOAD_CAP_MS = 10_000;

/** What of the print window this needs. */
export interface PrintPage {
  loadFile(file: string): Promise<void>;
  readonly webContents: {
    stop(): void;
    executeJavaScript(code: string, userGesture?: boolean): Promise<unknown>;
  };
}

export async function loadForPrint(win: PrintPage, file: string, capMs = LOAD_CAP_MS): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let hung = false;
  const loading = win.loadFile(file);
  const cap = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      hung = true;
      resolve();
    }, capMs);
  });
  try {
    await Promise.race([loading, cap]);
  } finally {
    clearTimeout(timer);
  }
  if (hung) {
    void loading.catch(() => undefined); // stopping rejects it
    win.webContents.stop();
  }
  await win.webContents.executeJavaScript(`(${PICTURE_SETTLE})(${capMs})`, true);
}
