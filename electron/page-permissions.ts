import type { Session, WebContents } from 'electron';

/**
 * What a page in Drey's own windows may ask of Chromium (ADR-0182). Electron grants every request when nobody answers,
 * so this names what Drey uses and refuses the rest. The Browser panel's pages have a session and rules of their own.
 */

/** What Drey's own pages use: copying and pasting, the notice of the system, a video over the whole screen. */
const OWN: readonly string[] = ['clipboard-sanitized-write', 'clipboard-read', 'notifications', 'fullscreen'];
/** Chromium's own view of a PDF, which saves the file. */
const PDF_VIEW = 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai';
/** Drey's pages, and the files of a plugin and of a vault shown in frames. */
const OWN_SCHEMES: readonly string[] = ['app:', 'plugin:', 'drey-asset:'];

export interface PermissionAsk {
  readonly permission: string;
  /** The page or frame that asks. */
  readonly from: string;
  /** Whether that is the page of the main window itself. */
  readonly mainPage: boolean;
  /** Of `media`: what it wants to open. */
  readonly media: readonly string[];
  /** Of `openExternal`: the address for another program. */
  readonly address: string;
}

type Guarded = Pick<Session, 'setPermissionRequestHandler' | 'setPermissionCheckHandler'>;

export class PagePermissions {
  private listening = false;

  constructor(
    /** `app://app`, or the address of the dev server. */
    private readonly own: string,
    private readonly mainPage: () => WebContents | null,
  ) {}

  /** Somebody dictates now, or no longer. Only the main window's page is let at the microphone, and only then. */
  listen(on: boolean): void {
    this.listening = on;
  }

  allows({ permission, from, mainPage, media, address }: PermissionAsk): boolean {
    switch (permission) {
      case 'media':
        return this.listening && mainPage && this.isOwnPage(from) && media.length > 0 && media.every((kind) => kind === 'audio');
      case 'openExternal':
        return /^mailto:/i.test(address);
      case 'fileSystem':
        return isUnder(from, PDF_VIEW);
      default:
        return OWN.includes(permission) && (this.isOwnPage(from) || isUnder(from, PDF_VIEW) || OWN_SCHEMES.some((scheme) => from.startsWith(scheme)));
    }
  }

  guard(session: Guarded): void {
    session.setPermissionRequestHandler((contents, permission, answer, details) => {
      const { mediaTypes, externalURL } = details as { mediaTypes?: readonly string[]; externalURL?: string };
      answer(this.allows({ permission, from: details.requestingUrl, mainPage: details.isMainFrame && contents === this.mainPage(), media: mediaTypes ?? [], address: externalURL ?? '' }));
    });
    session.setPermissionCheckHandler((contents, permission, origin, details) =>
      this.allows({ permission, from: origin, mainPage: details.isMainFrame && contents !== null && contents === this.mainPage(), media: details.mediaType === undefined ? [] : [details.mediaType], address: '' }),
    );
  }

  /** Another page, or none, takes the place of the one that listened. */
  follow(contents: Pick<WebContents, 'on'>): void {
    const off = (): void => this.listen(false);
    contents.on('did-navigate', off);
    contents.on('render-process-gone', off);
    contents.on('destroyed', off);
  }

  private isOwnPage(from: string): boolean {
    return isUnder(from, this.own);
  }
}

/** For a window whose page needs nothing of the kind: that of Drey Service. */
export function refuseAll(session: Guarded): void {
  session.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  session.setPermissionCheckHandler(() => false);
}

const isUnder = (address: string, origin: string): boolean => address === origin || address.startsWith(`${origin}/`);
