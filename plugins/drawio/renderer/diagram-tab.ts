import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import {
  baseName,
  diagramFormatOf,
  diagramXmlOf,
  parseDocKey,
  pictureWithDiagram,
  type DiagramFormat,
  type DiagramRef,
} from './diagram-file.js';
import { EmbedSession, editorFrameOrigin, editorFrameUrl } from './embed-session.js';
import { appIsDark, followTheme } from './frame-theme.js';
import { hasWebPicture } from '../../../shared/drawing/web-pictures';

const WEBAPP_ROOT = 'plugin://drawio/webapp';

export function vaultOpts(ref: DiagramRef): { vaultId: string } | undefined {
  return ref.vaultId === null ? undefined : { vaultId: ref.vaultId };
}

/** What the tabs of one diagram settle among each other (`DiagramTabs`). */
export interface TabHost {
  /** Fills the tab once every tab opened before on this diagram is filled. */
  inTurn(fill: () => Promise<void>): Promise<void>;
  takeOver(): Promise<string | Uint8Array | null>;
  opened(session: EmbedSession): void;
  closed(session: EmbedSession, end: () => void): void;
  settled(session: EmbedSession): void;
}

/** One mounted diagram tab: the notice, the editor frame and the file behind them. */
export class DiagramTab {
  private readonly root = document.createElement('div');
  private readonly notice = document.createElement('div');
  private readonly ref: DiagramRef | null;
  private readonly format: DiagramFormat | null;
  private session: EmbedSession | null = null;
  private frame: HTMLIFrameElement | null = null;
  private closed = false;
  private told = false;
  private webPicturesTold = false;
  private stopListening: () => void = () => undefined;
  private stopWatching: () => void = () => undefined;
  private theme: ReturnType<typeof followTheme> | null = null;

  constructor(
    private readonly api: DreyPluginApi,
    el: HTMLElement,
    key: string,
    private readonly host: TabHost,
  ) {
    this.ref = parseDocKey(key);
    this.format = this.ref === null ? null : diagramFormatOf(this.ref.path);
    this.root.className = 'drawio-tab';
    this.notice.className = 'drawio-notice';
    this.root.append(this.notice);
    el.append(this.root);
  }

  async start(): Promise<void> {
    this.notice.replaceChildren(this.api.ui.state({ kind: 'loading', text: this.api.i18n.t('drawio.loading') }));
    const { ref, format } = this;
    if (ref === null || format === null) {
      this.fail(this.api.i18n.t('drawio.no_file'));
      return;
    }
    // The editor is a separate download (`npm run fetch:drawio`); a build
    // without it says so instead of showing an empty frame.
    const probe = await fetch(`${WEBAPP_ROOT}/index.html`, { method: 'HEAD' }).catch(() => null);
    if (this.closed) {
      return;
    }
    if (probe === null || !probe.ok) {
      this.fail(this.api.i18n.t('drawio.no_editor'));
      return;
    }
    await this.host.inTurn(() => this.fill(ref, format));
  }

  private async fill(ref: DiagramRef, format: DiagramFormat): Promise<void> {
    const content = await this.content(ref, format);
    if (content === null) {
      return;
    }
    const xml = diagramXmlOf(format, content.saved);
    if (xml === null) {
      this.fail(this.api.i18n.t('drawio.no_diagram'));
      return;
    }
    this.edit(ref, format, content.saved, xml);
    if (content.unsaved) {
      this.session?.adopt(content.saved);
    }
    if (this.closed) {
      // Closed while it waited for the earlier tab's write: the content it took is written as any closed tab's.
      this.told = true;
      this.close();
    }
  }

  close(): void {
    this.closed = true;
    this.stopListening();
    this.theme?.stop();
    if (this.session !== null) {
      // Pending content is written without the frame (see `EmbedSession`); the file is watched until it is.
      this.host.closed(this.session, this.stopWatching);
    }
    this.root.remove();
  }

  /** What the tab shows: content an earlier tab could not write, else the file. Null once the tab has said why not. */
  private async content(
    ref: DiagramRef,
    format: DiagramFormat,
  ): Promise<{ readonly saved: string | Uint8Array; readonly unsaved: boolean } | null> {
    const unsaved = await this.host.takeOver();
    if (unsaved !== null) {
      return { saved: unsaved, unsaved: true };
    }
    try {
      const saved = await this.read(ref, format);
      return this.closed ? null : { saved, unsaved: false };
    } catch (error) {
      const gone = await this.isGone(ref, error);
      if (this.closed) {
        return null;
      }
      if (gone) {
        this.fail(this.api.i18n.t('drawio.gone', { path: ref.path }));
      } else {
        this.unreadable(ref);
      }
      return null;
    }
  }

  private async read(ref: DiagramRef, format: DiagramFormat): Promise<string | Uint8Array> {
    return format === 'png'
      ? this.api.vault.readBinary(ref.path, vaultOpts(ref))
      : (await this.api.vault.readFile(ref.path, vaultOpts(ref))).content;
  }

  /** Whether the file is really gone. A file another program holds, or a vault whose drive is away, is only unread. */
  private async isGone(ref: DiagramRef, error: unknown): Promise<boolean> {
    if (!/\bENOENT\b/.test(String(error))) {
      return false;
    }
    return this.api.vault.listFiles(vaultOpts(ref)).then(
      () => true,
      () => false,
    );
  }

  private fail(message: string): void {
    this.session?.abandon();
    this.frame?.remove();
    this.frame = null;
    this.notice.classList.remove('drawio-notice-bar');
    this.notice.textContent = message;
    this.notice.hidden = false;
  }

  private unreadable(ref: DiagramRef): void {
    this.notice.replaceChildren(
      this.api.ui.state({
        kind: 'failed',
        text: this.api.i18n.t('drawio.unreadable', { path: ref.path }),
        action: { label: this.api.i18n.t('drawio.retry'), run: () => void this.start() },
      }),
    );
  }

  private edit(ref: DiagramRef, format: DiagramFormat, original: string | Uint8Array, xml: string): void {
    const view = document.createElement('iframe');
    view.className = 'drawio-frame';
    view.title = 'Diagram editor';
    this.frame = view;
    const session = new EmbedSession(
      { format, xml, original, withDiagram: pictureWithDiagram },
      {
        post: (message) => view.contentWindow?.postMessage(JSON.stringify(message), editorFrameOrigin(WEBAPP_ROOT)),
        // Announced: pictures of this diagram in open notes follow the save.
        write: async (saved) => {
          const opts = { ...vaultOpts(ref), announce: true };
          await (typeof saved === 'string'
            ? this.api.vault.writeFile(ref.path, saved, opts)
            : this.api.vault.writeBinary(ref.path, saved, opts));
        },
        setTimer: (run, ms) => window.setTimeout(run, ms),
        clearTimer: (handle) => window.clearTimeout(handle as number),
        onError: (reason) => this.saveFailed(ref, reason),
        onSaved: () => this.saved(session),
      },
    );
    this.session = session;
    this.host.opened(session);
    const onMessage = (event: MessageEvent): void => {
      // Only this tab's own frame speaks to this session.
      if (event.source !== view.contentWindow) {
        return;
      }
      session.handle(event.data);
      this.tellWebPictures(session, format);
      if (session.isLoaded && !this.notice.classList.contains('drawio-notice-bar')) {
        this.notice.hidden = true;
      }
    };
    window.addEventListener('message', onMessage);
    this.stopListening = () => window.removeEventListener('message', onMessage);
    this.stopWatching = this.api.vault.onChanged(() => void this.fileChanged(ref, format, session));
    view.src = editorFrameUrl(WEBAPP_ROOT, appIsDark());
    this.theme?.stop();
    this.theme = followTheme(view, (dark) => {
      const free = session.restart();
      if (free) {
        view.src = editorFrameUrl(WEBAPP_ROOT, dark);
      }
      return free;
    });
    this.root.append(view);
  }

  /**
   * req-654: a file changed by the app's own write (Pia's live change, a restored previous version) is redrawn while
   * the tab has nothing unsaved. A file that went away (deleted, renamed, moved) is not recreated at its old path; one
   * that only cannot be read now changes nothing.
   */
  private async fileChanged(ref: DiagramRef, format: DiagramFormat, session: EmbedSession): Promise<void> {
    try {
      const asked = session.revision;
      const xml = diagramXmlOf(format, await this.read(ref, format));
      if (xml !== null && !this.closed) {
        session.reload(xml, asked);
      }
    } catch (error) {
      if (!(await this.isGone(ref, error))) {
        return;
      }
      if (this.closed) {
        session.abandon();
        this.stopWatching();
        this.host.settled(session);
      } else {
        this.fail(this.api.i18n.t('drawio.gone', { path: ref.path }));
      }
    }
  }

  /** One line, before the first save: a picture file is drawn anew here, without the pictures that lie on the web. */
  private tellWebPictures(session: EmbedSession, format: DiagramFormat): void {
    if (!this.webPicturesTold && format !== 'xml' && session.isLoaded && hasWebPicture(session.shownXml)) {
      this.webPicturesTold = true;
      this.api.ui.toast({ kind: 'error', text: this.api.i18n.t('drawio.web_pictures') });
    }
  }

  private saveFailed(ref: DiagramRef, reason: string): void {
    if (this.closed) {
      if (this.told) {
        return; // one word for a closed tab, not one per try
      }
      this.told = true;
      this.api.ui.toast({ kind: 'error', text: this.api.i18n.t('drawio.save_failed_closed', { name: baseName(ref.path) }) });
      return;
    }
    this.notice.textContent = this.api.i18n.t('drawio.save_failed', { reason });
    this.notice.setAttribute('role', 'alert');
    this.notice.hidden = false;
    this.notice.classList.add('drawio-notice-bar');
  }

  private saved(session: EmbedSession): void {
    // A theme switch that found content on its way into the file is taken up now.
    this.theme?.retry();
    if (this.closed) {
      this.stopWatching();
      this.host.settled(session);
      return;
    }
    if (this.notice.classList.contains('drawio-notice-bar')) {
      this.notice.classList.remove('drawio-notice-bar');
      this.notice.removeAttribute('role');
      this.notice.hidden = true;
    }
  }
}
