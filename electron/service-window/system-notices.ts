/** The notifications of the service window process, through Electron. */
import { Notification } from 'electron';
import type { ServiceNotice } from '../../shared/plugin-api/service-view';
import type { NoticeBoard, ShownNotice } from './part-notices';

type Words = Pick<ServiceNotice, 'title' | 'body'>;

const ESCAPES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
/** As text of an XML file: what XML has no place for goes. */
const xml = (text: string): string => text.replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '').replace(/[&<>"']/g, (one) => ESCAPES[one]!);

/**
 * The notification as Windows reads it. Written here for `launch`: that is what Windows gives back at a click, also to a
 * later process, and Electron does not say what it would put there itself.
 */
export function toastXml(id: string, { title, body }: Words): string {
  const lines = [title, ...(body === undefined ? [] : [body])].map((line) => `<text>${xml(line)}</text>`).join('');
  return `<toast launch="type=click&amp;tag=${id}"><visual><binding template="ToastGeneric">${lines}</binding></visual><audio silent="true"/></toast>`;
}

/** The id in what Windows gives back; null for anything else. */
export const idOfLaunch = (launch: string): string | null => /(?:^|&)tag=([0-9a-f]{16})(?:&|$)/.exec(launch)?.[1] ?? null;

export class SystemNotices implements NoticeBoard {
  private ready: Promise<void> = Promise.resolve();
  private clicked: (id: string | null) => void = () => undefined;

  /** `register` tells the operating system who shows them. */
  constructor(
    private readonly register: () => Promise<void>,
    private readonly platform: NodeJS.Platform = process.platform,
  ) {}

  prepare(clicked: (id: string | null) => void): void {
    this.clicked = clicked;
    // Also after a failed registration: an earlier start may have made it.
    this.ready = this.register()
      .catch(() => undefined)
      .then(() => {
        if (this.platform === 'win32') {
          Notification.handleActivation(({ arguments: launch }) => clicked(idOfLaunch(launch)));
          // Meant to bring up the side of Electron that takes the clicks before the first new notification. No spec can show it: only an installed Drey does.
          Notification.isSupported();
        }
      })
      .catch(() => undefined);
  }

  show(id: string, words: Words): ShownNotice {
    let closed = false;
    let notification: Notification | null = null;
    void this.ready.then(() => {
      if (!closed && Notification.isSupported()) {
        notification = this.create(id, words);
        notification.on('click', () => this.clicked(id));
        notification.show();
      }
    }).catch(() => undefined);
    return {
      close: () => {
        closed = true;
        notification?.close();
      },
    };
  }

  private create(id: string, words: Words): Notification {
    return new Notification({ id, title: words.title, body: words.body ?? '', silent: true, ...(this.platform === 'win32' ? { toastXml: toastXml(id, words) } : {}) });
  }
}
