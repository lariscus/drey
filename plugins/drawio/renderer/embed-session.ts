/**
 * One diagram tab's conversation with the draw.io editor frame (ADR-0064),
 * over draw.io's JSON embed protocol (`embed=1&proto=json`):
 *
 *   frame: {event:'init'}            -> host: {action:'load', xml, autosave:1}
 *   frame: {event:'autosave', xml}   -> host: store / export, then write
 *   frame: {event:'save', xml}       -> same, written at once
 *   host:  {action:'export', format:'xmlsvg' | 'xmlpng'}
 *   frame: {event:'export', data:'data:image/…;base64,…'}
 *
 * Pure: the frame, the file and the clock are ports, so the whole flow runs
 * in a unit test.
 *
 * Saving is automatic. A `.drawio` file is written from the XML the editor
 * reports. A picture diagram (`.drawio.svg` / `.drawio.png`) needs the
 * editor to render the picture, so every
 * change asks for an export at once (one in flight at a time) and the
 * debounce only delays the WRITE -- when the tab closes, the latest picture
 * is usually here already and is written without the frame. If the tab
 * closes while an export is still out, the last picture is written with
 * the newest diagram data put into it (`withDiagram`): the model is never
 * lost, the pixels catch up on the next edit.
 *
 * A write that fails keeps its content and is tried again until it is
 * through, also after the tab closed; only `abandon` drops it.
 */

export interface EmbedSessionPorts {
  /** Send one protocol message to the editor frame. */
  post(message: Record<string, unknown>): void;
  /**
   * Write the file (bytes for a PNG). With `base` only while the file holds that diagram; else it stays, and the
   * content goes into a file of its own. Rejections are reported through `onError`.
   */
  write(content: string | Uint8Array, base: string | null): Promise<void>;
  /** The diagram XML in a file's content. */
  diagramOf(content: string | Uint8Array): string;
  setTimer(run: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  onError(message: string): void;
  /** The file holds everything again. */
  onSaved(): void;
}

/** What a closed tab could not write, and the diagram its file held before. */
export interface Unsaved {
  readonly content: string | Uint8Array;
  readonly base: string;
}

export interface EmbedSessionOptions {
  /** `svg` / `png`: write the exported picture; `xml`: write the diagram XML. */
  readonly format: 'svg' | 'png' | 'xml';
  /** The diagram XML to load (`''` for a blank diagram). */
  readonly xml: string;
  /**
   * Picture formats: the file's content as loaded, and how to put new
   * diagram XML into a picture without re-rendering it (null = cannot).
   */
  readonly original?: string | Uint8Array;
  readonly withDiagram?: (picture: string | Uint8Array, xml: string) => string | Uint8Array | null;
  /** The diagram the file held when `xml` was drawn, where that is not `xml` itself: content of an earlier tab. */
  readonly base?: string;
  /** Quiet time after the last change before the file is written. */
  readonly debounceMs?: number;
  /** Time until a failed write is tried again. */
  readonly retryMs?: number;
}

export const AUTOSAVE_DEBOUNCE_MS = 1000;
export const RETRY_MS = 5000;
/** The longest wait for a picture in {@link EmbedSession.settle}. */
const SETTLE_MS = 8000;
const SETTLE_STEP_MS = 50;

const DATA_PREFIX = { svg: 'data:image/svg+xml;base64,', png: 'data:image/png;base64,' } as const;

/** The bytes of a base64 picture data URI as draw.io exports it, or null. */
export function decodePictureDataUri(data: unknown, format: 'svg' | 'png'): Uint8Array | null {
  const prefix = DATA_PREFIX[format];
  if (typeof data !== 'string' || !data.startsWith(prefix)) {
    return null;
  }
  try {
    return Uint8Array.from(atob(data.slice(prefix.length)), (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

/** The editor frame's URL below the bundled web app's root. */
export function editorFrameUrl(webappRoot: string, dark: boolean): string {
  const params = new URLSearchParams({
    embed: '1',
    proto: 'json',
    spin: '1',
    // No network: no cloud storage, no remote libraries, fonts or updates.
    offline: '1',
    stealth: '1',
    lang: 'en',
    libraries: '1',
    // Saving is automatic, so the frame shows neither Save nor Exit.
    noSaveBtn: '1',
    noExitBtn: '1',
    saveAndExit: '0',
    modified: '0',
    dark: dark ? '1' : '0',
  });
  return `${webappRoot}/index.html?${params.toString()}`;
}

/**
 * The origin of the editor's page, the only one its messages (the diagram among them) go to: the browser drops a
 * message when the frame shows a page of any other origin. `plugin:` is a standard scheme to Chromium, so its pages
 * have the origin `plugin://<id>`; cut out as text because `URL.origin` answers `null` for it outside Chromium.
 */
export function editorFrameOrigin(webappRoot: string): string {
  return webappRoot.split('/').slice(0, 3).join('/');
}

export class EmbedSession {
  private readonly debounceMs: number;
  private readonly retryMs: number;
  private loaded = false;
  /** The tab closed: the frame is gone, what waits is still written. */
  private stopped = false;
  /** The file is gone or taken over: nothing is written any more. */
  private abandoned = false;
  private writing = false;
  /** Content waiting to be written, null when the file is current. */
  private pending: string | Uint8Array | null = null;
  private timer: unknown = null;
  private exporting = false;
  private exportAgain = false;
  /** Whether the export in flight answers an explicit Save. */
  private immediate = false;
  /** The newest diagram XML the editor reported (picture formats). */
  private latestXml: string | null = null;
  /** The newest picture the editor rendered, else the file as loaded. */
  private lastPicture: string | Uint8Array | null;
  private writeChain: Promise<void> = Promise.resolve();
  private changes = 0;
  /** Whether the editor has reported an edit of the owner's. */
  private edited = false;
  /** A change of the file from before the editor had taken the diagram, and the `revision` it was read at. */
  /** The diagram the file is known to hold. */
  private base: string;
  /** Content of an earlier tab is on its way: the file may be another one since. */
  private carried = false;
  private early: { readonly xml: string; readonly read: number } | null = null;

  constructor(
    private readonly options: EmbedSessionOptions,
    private readonly ports: EmbedSessionPorts,
  ) {
    this.debounceMs = options.debounceMs ?? AUTOSAVE_DEBOUNCE_MS;
    this.retryMs = options.retryMs ?? RETRY_MS;
    this.lastPicture = options.original ?? null;
    this.base = options.base ?? options.xml;
  }

  /** Counts what the editor reported and what reached the file: a read of the file begun at another count is old. */
  get revision(): number {
    return this.changes;
  }

  /** True once the editor has taken the diagram. */
  get isLoaded(): boolean {
    return this.loaded;
  }

  /** One message from the editor frame (the raw `MessageEvent.data`). */
  handle(raw: unknown): void {
    if (this.stopped) {
      return;
    }
    const message = parseMessage(raw);
    if (message === null) {
      return;
    }
    switch (message['event']) {
      case 'init':
        this.ports.post({ action: 'load', xml: this.shownXml, autosave: 1 });
        break;
      case 'load':
        this.loaded = true;
        this.applyEarly();
        break;
      case 'autosave':
        this.changed(message['xml'], false);
        break;
      case 'save':
        this.changed(message['xml'], true);
        break;
      case 'export':
        this.exported(message['data']);
        break;
      default:
        break;
    }
  }

  /** The diagram XML the editor shows now: the newest it reported, else the one it was loaded with. */
  get shownXml(): string {
    return this.latestXml ?? this.options.xml;
  }

  /**
   * req-654: the file changed under the tab (Pia wrote it live, or a change of hers was rejected and the
   * previous version restored). With nothing of the owner's waiting to be written, the editor loads the
   * new diagram; with unsaved edits it keeps them. `read` is the `revision` at which the file was asked for: an
   * edit made and saved while the read ran is newer than what the read brings. While the editor still takes the
   * first diagram the new one is kept and follows it. Returns whether it reloaded now.
   */
  reload(xml: string, read = this.changes): boolean {
    if (!this.loaded) {
      this.early = { xml, read };
      return false;
    }
    if (read !== this.changes || this.stopped || this.pending !== null || this.writing || this.exporting) {
      return false;
    }
    this.base = xml;
    if (xml === this.shownXml) {
      return false;
    }
    this.latestXml = xml;
    this.ports.post({ action: 'load', xml, autosave: 1 });
    return true;
  }

  /**
   * The frame is about to be loaded anew (another theme): it takes the diagram shown now at its next `init`. False
   * while something is still on its way into the file, and once the diagram was edited here: the editor's undo
   * steps would go with the old frame.
   */
  restart(): boolean {
    if (!this.loaded || this.stopped || this.edited || this.pending !== null || this.writing || this.exporting) {
      return false;
    }
    this.loaded = false;
    return true;
  }

  private applyEarly(): void {
    const { early } = this;
    this.early = null;
    if (early !== null) {
      this.reload(early.xml, early.read);
    }
  }

  /**
   * Stops writing to the file (it was deleted or moved away): pending
   * content is dropped rather than recreating the old path.
   */
  abandon(): void {
    this.stopped = true;
    this.abandoned = true;
    this.pending = null;
    this.cancelTimer();
  }

  /** Content no file has yet, carried over from a session of this diagram that could not write it: written at once. */
  adopt(content: string | Uint8Array): void {
    this.carried = true;
    this.schedule(content, true);
  }

  /**
   * The content this closed session could not write, for the one that follows it; this one stops trying. A try under
   * way is waited for: it may still fail.
   */
  async takeUnsaved(): Promise<Unsaved | null> {
    this.cancelTimer();
    await this.writeChain;
    const { pending, base } = this;
    this.abandon();
    return pending === null ? null : { content: pending, base };
  }

  /** Writes what waits now, the tab stays open. Resolves whether the file holds everything. */
  async flushNow(): Promise<boolean> {
    if (!this.stopped && this.exporting && this.latestXml !== null) {
      // Not worth waiting for the frame: the last picture with the newest diagram in it.
      this.pending = this.pictureWithLatest() ?? this.pending;
    }
    await this.flush();
    return this.pending === null;
  }

  /**
   * Somebody else is about to change the file: waits for the picture that is being drawn, which would be written over
   * that change later, and writes what waits. Resolves whether the file holds everything.
   */
  async settle(): Promise<boolean> {
    for (let waited = 0; this.exporting && !this.stopped && waited < SETTLE_MS; waited += SETTLE_STEP_MS) {
      await new Promise<void>((resolve) => this.ports.setTimer(resolve, SETTLE_STEP_MS));
    }
    await this.flush();
    return this.pending === null && (this.stopped || !this.exporting);
  }

  /** The tab closes: write what waits. Resolves whether it is written; if not, the session goes on trying. */
  async dispose(): Promise<boolean> {
    const done = this.flushNow();
    this.stopped = true;
    return done;
  }

  private pictureWithLatest(): string | Uint8Array | null {
    return this.lastPicture === null || this.latestXml === null
      ? null
      : (this.options.withDiagram?.(this.lastPicture, this.latestXml) ?? null);
  }

  private changed(xml: unknown, immediately: boolean): void {
    // Nothing the editor says before it took the diagram is a user change.
    if (!this.loaded) {
      return;
    }
    this.changes += 1;
    this.edited = true;
    if (this.options.format === 'xml') {
      if (typeof xml === 'string' && xml !== '') {
        this.latestXml = xml;
        this.schedule(xml, immediately);
      }
      return;
    }
    if (typeof xml === 'string' && xml !== '') {
      this.latestXml = xml;
    }
    this.immediate = this.immediate || immediately;
    if (this.exporting) {
      this.exportAgain = true;
      return;
    }
    this.requestExport();
  }

  private requestExport(): void {
    this.exporting = true;
    this.exportAgain = false;
    this.ports.post({
      action: 'export',
      format: this.options.format === 'png' ? 'xmlpng' : 'xmlsvg',
    });
  }

  private exported(data: unknown): void {
    if (!this.exporting) {
      return;
    }
    this.exporting = false;
    const format = this.options.format === 'png' ? 'png' : 'svg';
    const bytes = decodePictureDataUri(data, format);
    if (bytes === null) {
      // The diagram is kept all the same; its picture follows with the next change.
      const kept = this.exportAgain ? null : this.pictureWithLatest();
      if (kept !== null) {
        this.schedule(kept, this.immediate);
      } else if (!this.exportAgain) {
        this.ports.onError('The editor returned no picture for this diagram.');
      }
    } else {
      const immediately = this.immediate && !this.exportAgain;
      this.lastPicture = format === 'png' ? bytes : new TextDecoder('utf-8').decode(bytes);
      this.schedule(format === 'png' ? bytes : new TextDecoder('utf-8').decode(bytes), immediately);
    }
    if (this.exportAgain) {
      this.requestExport();
    } else {
      this.immediate = false;
    }
  }

  private schedule(content: string | Uint8Array, immediately: boolean): void {
    this.pending = content;
    this.cancelTimer();
    if (immediately) {
      void this.flush();
      return;
    }
    this.flushIn(this.debounceMs);
  }

  private flushIn(ms: number): void {
    this.timer = this.ports.setTimer(() => {
      this.timer = null;
      void this.flush();
    }, ms);
  }

  /** One write at a time, in order: a slow write must not land after a newer one. */
  private flush(): Promise<void> {
    this.cancelTimer();
    this.writeChain = this.writeChain.then(() => this.writePending());
    return this.writeChain;
  }

  private async writePending(): Promise<void> {
    const content = this.pending;
    if (content === null) {
      return;
    }
    this.pending = null;
    this.writing = true;
    try {
      // Nobody sees what a closed tab writes over.
      await this.ports.write(content, this.stopped || this.carried ? this.base : null);
      this.base = this.ports.diagramOf(content);
      this.carried = false;
      this.changes += 1;
      if (this.pending === null) {
        this.ports.onSaved();
      }
      if (!this.stopped) {
        this.ports.post({ action: 'status', modified: false });
      }
    } catch (error: unknown) {
      if (this.abandoned) {
        return;
      }
      // Newer content replaces what failed; either is tried again.
      this.pending ??= content;
      if (this.timer === null) {
        this.flushIn(this.retryMs);
      }
      this.ports.onError(error instanceof Error ? error.message : String(error));
    } finally {
      this.writing = false;
    }
  }

  private cancelTimer(): void {
    if (this.timer !== null) {
      this.ports.clearTimer(this.timer);
      this.timer = null;
    }
  }
}

function parseMessage(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== 'string' || raw === '') {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
